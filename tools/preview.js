'use strict';
// Capture the same screens and four-button routes used by the head unit. The HTML
// contains only the finished frames and their navigation map, with no car modules.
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
            [[0,'#2D1822'],[0.6,'#7B192A'],[1,'#C31E35']] :
            [[0,'#161E29'],[1,'#0C1119']];
        out.gradientRect(x,523,378,84,stops);
        if (i===selected) out.fillRect(x+48,603,282,3,'#FF786E');
        out.text(s,x+189,576,32,'#F9FAFC',{literal:true,align:'center'});
    });
    return out.png(8);
}

async function samples(dataDir) {
    let baseline = true;
    const mock = {
        read: async did => {
            const response = await demoRead(did);
            if (baseline && did >= 0x5427 && did <= 0x5432) response[6] -= did%3===0 ? 2 : 1;
            return response;
        },
        readFaults: async () => baseline ? [0x59, 2, 255] : [0x59, 2, 255, 0x13, 0x82, 4, 8],
    };
    const ctl = controller({dataDir}, () => mock, () => {});
    const m = ctl.model, snapshots = {};
    m.demo = true;
    ctl.visibility(true);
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
    const snapshots = await samples(dataDir);
    const screens = {}, images = [], index = new Map();
    function visit(model) {
        const scope = model.result.scope, lang = model.lang, active = current(model);
        const id = [scope,lang,model.page,active].join('/');
        if (screens[id]) return id;
        const controls = bar(model,home);
        const labels = controls.map(item=>item.text);
        const key = [lang,active,['language','log'].includes(active) ? '' : scope].join('/');
        if (!index.has(key)) {
            const cv = draw(new Canvas(1600,520),model);
            index.set(key,images.length);
            images.push(cv.png(6).toString('base64'));
            if (scope==='both' && (active==='summary' || (active==='counts' && lang==='ru'))) {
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
    const start = visit(Object.assign({},snapshots.both,{lang:'ru'}));
    for (const lang of languages) assert.ok(screens['both/'+lang+'/0/summary']);
    const html = fs.readFileSync('tools/preview.html','utf8')
        .replace('/*DATA*/',()=>JSON.stringify({screens,images,start}));
    fs.writeFileSync('dist/Active-Grille-Demo.html',html);
    console.log(images.length+' rendered frames, '+Object.keys(screens).length+' navigation states');
}

fs.mkdirSync('docs',{recursive:true});
fs.mkdirSync('dist',{recursive:true});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'active-grille-demo-'));
render(tmp).finally(() => fs.rmSync(tmp, {recursive:true,force:true}));
