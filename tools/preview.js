'use strict';
// Render the real UI on synthetic data. Only PNG frames and their navigation
// graph reach the offline demo, never a transport or the vehicle SDK.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Canvas } = require('../kit/runtime/canvas');
const { controller } = require('../apps/active_grille/controller');
const { demoRead, scan, comparePositions } = require('../apps/active_grille/diagnostics');
const { draw, drawActions, actionBox } = require('../apps/active_grille/view');
const { languages } = require('../apps/active_grille/labels');
const { bar, current, navigate, testButtons, pagingButtons } = require('../apps/active_grille/navigation');
const home = require('../apps/active_grille/app.json').screens[0].buttonTexts;

function screenshot(cv,controls,actions=[]) {
    // The bottom strip illustrates native RHMI labels. Its styling belongs to iDrive.
    const out = new Canvas(1600,623);
    out.clear('#04070B');
    out.blit(cv,0,0);
    const opts = {literal:true,align:'center',font:'label'};
    // Keep four full slots. Scroll by one when focus passes the right edge.
    const focus = controls.find(c=>c.selected) ||
        controls.find(c=>c.id==='BTN_FAULTS') || controls.find(c=>c.action!=='none');
    const first = Math.max(0,controls.indexOf(focus)-3);
    const visible = controls.slice(first,first+4);
    const gap = 8, scrollable = controls.length>4;
    const margin = scrollable ? 96 : 24;
    const width = Math.floor((1600-2*margin+gap)/visible.length)-gap;
    drawActions(out,actions);
    let size = 39;
    while (size>1 && visible.some(c=>out.textWidth(c.text,size,opts)>width-32)) size--;
    for (const x of scrollable ? [48,1552] : []) {
        const dx = x<800 ? 8 : -8;
        out.polyline([[x+dx,549],[x-dx,565],[x+dx,581]],6,'#FF8950');
    }
    visible.forEach((item,i)=>{
        const x = margin+i*(width+gap);
        const stops = item===focus ?
            [[0,'#45221C'],[0.6,'#933D28'],[1,'#C44928']] :
            [[0,'#202B39'],[1,'#0C1119']];
        out.gradientRect(x,523,width,84,stops);
        if (item===focus) out.fillRect(x+12,603,width-24,3,'#FF8950');
        const color = item===focus ? '#FFFFFF' : item.selected ? '#88D4FF' :
            item.action==='none' ? '#8191A6' : '#F9FAFC';
        out.text(item.text,x+width/2,578,size,color,opts);
    });
    return out.png(8);
}

const activeFaults = [0x138207,0x138206,0x138803,0x138205,0x138219,0x21B048,0x138221];
const period = 12;

async function samples(dataDir) {
    let latest = false;
    const totals = Array.from({length:12},(_,i)=>15000+i*300);
    // Closed/open counter offsets in the 5427…5432 block. The order of
    // the two readings is reversed in the moving pair on each channel.
    function advance(increments, moving=false) {
        const pair = moving ? [3,2,9,8] : [0,1,6,7];
        increments.forEach((n,i)=>{ totals[pair[i]] += n; });
    }
    const mock = {
        read: async did => {
            if (did >= 0x5427 && did <= 0x5432) {
                const n = totals[did - 0x5427];
                return [0x62,0x54,did & 255,0,0,n >> 8,n & 255];
            }
            const response = await demoRead(did);
            if (did === 0x4AD3) return [0x7F,0x22,0x31];
            if (did === 0x4AD2 || did === 0x58D3 || did === 0x58D2) response.fill(0,3);
            if ([0x4ACC,0x4ACD,0x6413].includes(did)) return response.slice(0,3).concat([0x27,0x10]);
            if (did === 0x6414) return response.slice(0,3).concat([0x2D,0x28]);
            if (did === 0x4AD4) response[3] = 0xD3;
            if (did === 0x59F9) response[3] = 7;
            return response;
        },
        readFaults: async () => {
            const reply = [0x59,2,255];
            if (latest) for (const code of activeFaults) reply.push(code >> 16,(code >> 8) & 255,code & 255,1);
            return reply;
        },
    };
    const ctl = controller({dataDir}, () => mock, () => {});
    const m = ctl.model;
    m.demo = true;
    ctl.visibility(true);
    ctl.onCondition('VehicleCondition',7);
    ctl.onRpm({actualValueRPMEngineCrankshaft:0});
    for (const minute of [48,50,52,54,56,58]) {
        latest = minute === 58;
        if (latest) advance([106,0,0,106]);
        else advance([minute,106-minute,106-minute,minute]);
        ctl.onSpeed({speedVehicleCentreOfGravity:0});
        await ctl.run('both');
        assert.equal(m.state,'done');
        m.rows[0].time = m.result.time = new Date(2026,11,23,18,minute).getTime();
    }
    assert.equal(m.result.faults.length,activeFaults.length);
    assert(m.result.faults.every(f=>f.active));
    const homeModel = {...m,auto:'online',live:null,parked:true,moving:false};
    // The full sample starts the observation window. Even the first visible
    // frame uses two consecutive samples, never a previous journal entry.
    const frames = [];
    let previous = m.result;
    // Keep one continuous sample history when the vehicle starts moving.
    for (let second=0; second<2*period; second++) {
        const tick = second % period;
        const upperMoving = tick===3 || tick===9;
        const lowerMoving = tick===5 || tick===11;
        const upperOpen = tick>=3 && tick<9;
        const lowerOpen = tick<5 || tick>=11;
        const target = upperOpen ? 11560 : 10000;
        const position = upperMoving ? 10600 : target;
        const lowerTarget = lowerOpen ? 11560 : 10000;
        const words = {0x4ACC:target,0x4ACD:position,0x6413:target,0x6414:lowerTarget,
            0x58D2:upperOpen ? 160 : 0,0x58D3:upperMoving ? 80 : upperOpen ? 160 : 0};
        // During a transition both states occur between consecutive samples.
        advance([!upperOpen || upperMoving,upperOpen || upperMoving,
            !lowerOpen || lowerMoving,lowerOpen || lowerMoving],second>=period);
        const sample = await scan(async did=>{
            const reply = await mock.read(did);
            if (!reply || reply[0] !== 0x62) return reply;
            if (did in words) return reply.slice(0,3).concat([words[did] >> 8,words[did] & 255]);
            return reply;
        },null,'monitor');
        sample.time = m.result.time + (second+1)*1000;
        sample.observed = comparePositions(sample,previous);
        sample.faults = m.result.faults;
        frames.push(sample);
        previous = sample;
    }
    const test = await scan(mock.read,null,'test');
    return {homeModel,frames,test};
}

// Each tuple is one simulated sample, independent of the raw SP18 scale.
const motion = [
    // target steps, actual steps, target angle, actual angle
    [0,7200,0,53.7], [0,0,0,0], [4000,1600,30.1,12.5],
    [4000,4000,30.1,30.1], [10000,6200,75.3,46.2], [10000,10000,75.3,75.3],
];
function testFrame(snapshots,kind,tick,lang) {
    const model = {...snapshots.homeModel,lang};
    const last = tick === motion.length - 1;
    const time = i => model.result.time + (i+1)*1000;
    const records = motion.slice(0,tick+1).map(([targetSteps,steps,target,angle],i)=>({
        time:time(i),targetSteps,steps,target,angle
    }));
    const failed = kind==='upper' && last;
    if (failed) Object.assign(records[tick],{steps:9100,angle:68.3});
    const live = {
        kind,phase:failed ? 'failed' : last ? 'passed' : 'running',
        sample:snapshots.test,record:records[tick],time:time(tick),
        changes:records.filter((r,i)=>!i || r.targetSteps !== records[i-1].targetSteps).reverse(),
    };
    return {...model,live,selection:kind,state:live.phase==='running'?'busy':'done'};
}
async function render(dataDir) {
    const screens = {}, images = [], index = new Map();
    const snapshots = await samples(dataDir);
    for (const parked of [true,false]) {
        const drive = parked ? 'parked' : 'moving';
        const frames = parked ? snapshots.frames.slice(0,period) : snapshots.frames.slice(period);
        function frame(model,controls,tick) {
            const {lang,live} = model;
            const active = current(model);
            const cv = draw(new Canvas(1600,520),model);
            // Different routes can share a frame but have different Back targets.
            const png = cv.png(6).toString('base64');
            if (!index.has(png)) {
                index.set(png,images.length);
                images.push(png);
            }
            const dashboard = active==='summary' && !live;
            if (parked && dashboard && tick===0) {
                const suffix = lang==='ru' ? '' : '-'+lang;
                const png = screenshot(cv,controls);
                fs.writeFileSync('docs/summary'+suffix+'.png',png);
                if (lang==='ru') fs.writeFileSync('dist/faults.png',png);
            }
            if (parked && active==='counts' && lang==='ru') {
                fs.writeFileSync('docs/counts.png',screenshot(cv,controls));
            }
            if (parked && lang==='ru' && (active==='errors0' || active==='log')) {
                const name = active==='log' ? 'journal' : 'faults-list';
                fs.writeFileSync('dist/'+name+'.png',screenshot(cv,controls,pagingButtons(model)));
            }
            if (!parked && lang==='ru' && (dashboard || active==='drives') && tick===6) {
                const name = dashboard ? 'monitor' : 'monitor-details';
                fs.writeFileSync('dist/'+name+'.png',screenshot(cv,controls));
            }
            if (lang==='ru' && live && live.phase==='running' && tick===4 && live.kind==='upper') {
                fs.writeFileSync('dist/test.png',screenshot(cv,controls,testButtons(model)));
            }
            if (lang==='ru' && active==='confirm' && model.selection==='upper') {
                const name = model.startReady ? 'confirm' : 'locked';
                fs.writeFileSync('dist/'+name+'.png',screenshot(cv,controls,testButtons(model)));
            }
            return index.get(png);
        }
        function visit(model,tick=0) {
            const lang = model.lang, active = current(model);
            const live = model.live;
            const route = [drive,lang,active];
            if (active === 'confirm') route.push(model.selection);
            if (live) route.push(live.kind,live.phase,tick);
            const id = route.join('/');
            if (screens[id]) return id;
            const controls = bar(model,home);
            // Register the route before following any links. Both the menu
            // and page navigation contain cycles, including self-links.
            const screen = screens[id] = { controls:[] };
            const tests = testButtons(model);
            if (tests.length) {
                assert(parked && tests.length===2);
                screen.tests = tests.map(button=>{
                    let link = null;
                    if (button.action==='start') link = visit(testFrame(snapshots,model.selection,0,lang));
                    if (button.action==='stop') link = visit({...model,state:'done',live:{...live,phase:'stopped'}},tick);
                    return {...button,link};
                });
                if (active==='confirm') {
                    // The simulated engine is still running briefly after parking.
                    const locked = {...model,startReady:false,startBlock:'motorRunning'};
                    screen.locked = {image:frame(locked,controls,tick),tests:testButtons(locked)};
                }
            }
            if (!live && (active==='summary' || active==='drives')) {
                screen.frames = frames.map((sample,i)=>frame({...model,sample},controls,i));
            } else screen.image = frame(model,controls,tick);
            if (model.state==='busy') {
                assert(live && tick+1<motion.length);
                screen.next = visit(testFrame(snapshots,live.kind,tick+1,lang),tick+1);
            }
            screen.paging = pagingButtons(model).map(({action,id,text})=>{
                if (action==='none') return {id,text,link:null};
                const next = {...model};
                navigate({model:next},action,()=>{});
                return {id,text,link:visit(next)};
            });
            for (const {action,id,text,selected} of controls) {
                const control = {id,text,selected,link:null};
                screen.controls.push(control);
                if (action==='none') continue;
                let next = {...model};
                if (action==='stopAndBack') {
                    next = {...snapshots.homeModel,lang};
                } else {
                    navigate({model:next},action,()=>{});
                }
                control.link = visit(next);
            }
            return id;
        }
        for (const lang of languages) {
            const start = visit({...snapshots.homeModel,lang,parked,moving:!parked});
            assert.equal(start,drive+'/'+lang+'/summary');
        }
    }
    const start = 'parked/ru/summary';
    const {w,h,y,gap,right} = actionBox;
    const html = fs.readFileSync('tools/preview.html','utf8')
        .replace('/*ACTIONS*/',`--x:${(1600-right)/16}%;--y:${y/5.2}%;--w:${w/16}%;--h:${h/5.2}%;--gap:${gap/16}%`)
        .replace('/*DATA*/',()=>JSON.stringify({screens,images,start,period}));
    fs.writeFileSync('dist/Active-Grille-Demo.html',html);
    console.log(images.length+' rendered frames, '+Object.keys(screens).length+' navigation states');
}

fs.mkdirSync('docs',{recursive:true});
fs.mkdirSync('dist',{recursive:true});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'active-grille-demo-'));
render(tmp).finally(() => fs.rmSync(tmp, {recursive:true,force:true}));
