'use strict';
// A locally generated, offline walkthrough using the real drawing and state code.
// Its data directory is disposable and its transport can only produce a fixture.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Canvas } = require('../kit/runtime/canvas');
const { controller, pages, SCOPES } = require('../apps/active_grille/controller');
const { demoRead } = require('../apps/active_grille/diagnostics');
const { draw } = require('../apps/active_grille/view');
const spec = require('../apps/active_grille/app.json');
const buttons = spec.screens[0].buttons.map(b=>b[1]);

function preview(cv, selected) {
    const out = new Canvas(1600,632);
    out.clear('#07111F');
    out.blit(cv,0,0);
    buttons.forEach((s,i)=>{
        const x = 40 + i*383;
        out.roundRect(x,528,371,78,11,i===selected?'#0763AC':'#17314E');
        out.strokeRoundRect(x,528,371,78,11,2,i===selected?'#5FD1FF':'#36577A');
        out.text(s,x+185,578,32,'#F3F8FF',{literal:true,align:'center'});
    });
    return out.png(9);
}
async function render(dataDir) {
    const frames = {};
    let baseline = true;
    const mock = {
        read: async did => {
            const response = await demoRead(did);
            if (baseline && did >= 0x5427 && did <= 0x5432) response[6] -= (did % 3 === 0 ? 2 : 1);
            return response;
        },
        readFaults: async () => baseline ? [0x59, 2, 255] : [0x59, 2, 255, 0x13, 0x82, 4, 8],
    };
    const ctl = controller({dataDir}, () => mock, () => {});
    const m = ctl.model;
    m.demo = true;
    ctl.visibility(true);
    ctl.onSpeed({speedVehicleCentreOfGravity:0});
    await ctl.run('both');
    assert.equal(m.state, 'done');
    m.rows[0].time = new Date(2026, 8, 12, 9, 15).getTime();
    baseline = false;
    for (const scope of SCOPES) {
        ctl.onSpeed({speedVehicleCentreOfGravity:0});
        await ctl.run(scope);
        assert.equal(m.state, 'done');
        m.result.time = new Date(2026, 8, 12, 18, 30).getTime();
        if (scope === 'both') m.rows[0].time = m.result.time;
        const names = pages(m);
        frames[scope] = names.map(name => {
            const cv = draw(new Canvas(1600,520),m);
            if (scope === 'both' && ['summary','counts'].includes(name)) {
                fs.writeFileSync('docs/'+name+'.png', preview(cv,2));
            }
            ctl.next();
            return cv.png(9).toString('base64');
        });
        assert.equal(m.page, 0);
    }
    const html = fs.readFileSync('tools/preview.html','utf8')
        .replace('/*FRAMES*/', JSON.stringify(frames))
        .replace('<!--CONTROLS-->',buttons.map((s,i)=>
            '<button data-page="'+(SCOPES[i] || 'next')+'">'+s+'</button>').join(''));
    fs.writeFileSync('dist/Active-Grille-Demo.html',html);
}
fs.mkdirSync('docs',{recursive:true});
fs.mkdirSync('dist',{recursive:true});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'active-grille-demo-'));
render(tmp).finally(() => fs.rmSync(tmp, {recursive:true,force:true}));
