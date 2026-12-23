'use strict';
// Render real UI routes on synthetic data. The demo contains only images and links.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Canvas } = require('../kit/runtime/canvas');
const { controller, SCOPES } = require('../apps/active_grille/controller');
const { demoRead } = require('../apps/active_grille/diagnostics');
const { draw } = require('../apps/active_grille/view');
const { languages } = require('../apps/active_grille/labels');
const { bar, current, navigate } = require('../apps/active_grille/navigation');
const home = require('../apps/active_grille/app.json').screens[0].buttonTexts;

function screenshot(cv,labels,selected) {
    // The bottom strip illustrates native RHMI labels. Its styling belongs to iDrive.
    const out = new Canvas(1600,623);
    out.clear('#04070B');
    out.blit(cv,0,0);
    labels.forEach((s,i)=>{
        const x = 33 + i*385;
        const stops = i===selected ?
            [[0,'#45221C'],[0.6,'#933D28'],[1,'#C44928']] :
            [[0,'#202B39'],[1,'#0C1119']];
        out.gradientRect(x,523,378,84,stops);
        if (i===selected) out.fillRect(x+48,603,282,3,'#FF8950');
        out.text(s,x+189,576,36,'#F9FAFC',{literal:true,align:'center'});
    });
    return out.png(8);
}

async function samples(dataDir, mode) {
    let baseline = true;
    const mock = {
        read: async did => {
            const response = await demoRead(did);
            if (mode !== 'pkks') {
                if (did === 0x4AD3) return [0x7F,0x22,0x31];
                if (did === 0x4AD2 || did === 0x58D3 || did === 0x58D2) response.fill(0,3);
                if (did === 0x4ACC || did === 0x4ACD) return response.slice(0,3).concat([0x27,0x10]);
                if (mode === 'partial' && (did === 0x6413 || did === 0x6414)) return null;
            }
            if (did >= 0x5427 && did <= 0x5432) {
                const i = did - 0x5427;
                const change = [15,8,7,30,5,35,3,22,33,12,25,5][i];
                const n = 15000 + i*300 + (baseline ? 0 : change);
                return response.slice(0,3).concat([0,0,n >> 8,n & 255]);
            }
            return response;
        },
        readFaults: async () => baseline || mode !== 'pkks' ? [0x59, 2, 255] : [0x59, 2, 255, 0x13, 0x82, 4, 8],
    };
    const ctl = controller({dataDir}, () => mock, () => {});
    const m = ctl.model, snapshots = {};
    m.demo = true;
    ctl.visibility(true);
    snapshots.idle = Object.assign({},m);
    ctl.onSpeed({speedVehicleCentreOfGravity:0});
    await ctl.run('both');
    assert.equal(m.state,'done');
    m.rows[0].time = new Date(2026, 8, 12, 9, 15).getTime();
    baseline = false;
    for (const scope of ['both','upper','lower']) {
        ctl.onSpeed({speedVehicleCentreOfGravity:0});
        await ctl.run(scope);
        assert.equal(m.state,'done');
        m.result.time = new Date(2026, 8, 12, 18, 30).getTime();
        if (scope === 'both') m.rows[0].time = m.result.time;
        snapshots[scope] = Object.assign({},m);
    }
    return snapshots;
}
async function render(dataDir) {
    const screens = {}, images = [], index = new Map();
    for (const mode of ['partial','sp18','pkks']) {
        const dir = path.join(dataDir,mode);
        fs.mkdirSync(dir);
        const snapshots = await samples(dir,mode);
        function visit(model) {
            const scope = model.result ? model.result.scope : 'idle', lang = model.lang, active = current(model);
            const id = [mode,scope,lang,model.page,active].join('/');
            if (screens[id]) return id;
            const controls = bar(model,home);
            const labels = controls.map(item=>item.text);
            const key = [mode,lang,active,['language','help'].includes(active) ? '' : scope].join('/');
            if (!index.has(key)) {
                const cv = draw(new Canvas(1600,520),model);
                index.set(key,images.length);
                images.push(cv.png(6).toString('base64'));
                if (mode==='partial' && scope==='both' && (active==='summary' || (active==='counts' && lang==='ru'))) {
                    const suffix = lang==='ru' ? '' : '-'+lang;
                    fs.writeFileSync('docs/'+active+suffix+'.png',screenshot(cv,labels,active==='summary'?2:-1));
                }
            }
            const screen = screens[id] = { image:index.get(key), labels, lang, links:[] };
            for (const button of controls) {
                let next = Object.assign({},model);
                if (SCOPES.includes(button.action)) {
                    next = Object.assign({},snapshots[button.action],{lang});
                } else {
                    navigate({model:next},button.action,()=>true,()=>{});
                }
                screen.links.push(visit(next));
            }
            return id;
        }
        visit(Object.assign({},snapshots.idle,{lang:'ru'}));
        for (const lang of languages) assert.ok(screens[mode+'/both/'+lang+'/0/summary']);
    }
    const start = 'partial/both/ru/0/summary';
    const html = fs.readFileSync('tools/preview.html','utf8')
        .replace('/*DATA*/',()=>JSON.stringify({screens,images,start}));
    fs.writeFileSync('dist/Active-Grille-Demo.html',html);
    console.log(images.length+' rendered frames, '+Object.keys(screens).length+' navigation states');
}

fs.mkdirSync('docs',{recursive:true});
fs.mkdirSync('dist',{recursive:true});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'active-grille-demo-'));
render(tmp).finally(() => fs.rmSync(tmp, {recursive:true,force:true}));
