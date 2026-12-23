'use strict';
// Extra smoke check using an older desktop Node.js. No native car modules.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const Module = require('module');
process.env.MGU_RENDERER = 'software';
const {headUnit} = require('../kit/tools/hu-stub.js');
const root = path.resolve(__dirname, '../dist/active_grille');
const js = path.join(root,'source/javascript');
function parse(dir) {
    fs.readdirSync(dir).forEach(name => {
        const file = path.join(dir,name);
        if (fs.statSync(file).isDirectory()) parse(file);
        else if (name.endsWith('.js')) new vm.Script(Module.wrap(fs.readFileSync(file, 'utf8')), {filename:file});
    });
}
parse(js);
const {demoRead} = require(path.join(js,'diagnostics'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'grille-smoke-'));
const saved = path.join(tmp, 'grille-v1.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function exercise() {
    let count = 0, emit, frames = 0, speed;
    const hu = headUnit(root, { dataDir:tmp, image(name, cv) {
        assert.strictEqual(name,'MAIN_GFX');
        const png = cv.png();
        assert.strictEqual(png.readUInt32BE(16),1600);
        assert.strictEqual(png.readUInt32BE(20),520);
        frames++;
    }});
    hu.ui.isVisible = screen => screen === 'MAIN';
    hu.ctx.signals = {
        watch: async (name, id, handlers) => {
            if (handlers.statusCarSpeed2) speed = handlers.statusCarSpeed2;
        },
        proxy: async () => ({}),
        on: async (proxy, name, handler) => { emit = handler; },
        onAvailable: async (proxy, handler) => handler(true),
        call: async (proxy, name, message) => {
            assert.strictEqual(name,'sendTasuRequest');
            assert.strictEqual(message.targetAddress,0x12);
            const bytes = message.udsData.readUInt16BE(0);
            let result;
            if (message.serviceID === 0x22) result = await demoRead(bytes);
            else {
                assert.strictEqual(message.serviceID,0x19);
                assert.strictEqual(bytes,0x02FF);
                result = [0x59, 2, 255];
            }
            assert(result);
            const header = Buffer.alloc(9);
            header[6] = 0x12;
            count++;
            emit({errorCode:0,udsResponse:Buffer.concat([header,Buffer.from(result)])});
            return 'NO_ERROR';
        }
    };
    hu.start();
    await sleep(20);
    await hu.loopFn();
    assert.strictEqual(count,0);
    speed({speedVehicleCentreOfGravity:0});
    hu.handlers.BTN_BOTH();
    for(let i=0;i<60 && !fs.existsSync(saved);i++) {
        await sleep(100);
        speed({speedVehicleCentreOfGravity:0});
    }
    assert.strictEqual(count,26);
    assert.strictEqual(JSON.parse(fs.readFileSync(saved,'utf8'))[0].angle,80);
    const controls = ['BTN_PAGE','BTN_TOP','BTN_TOP','BTN_TOP','BTN_BOTTOM','BTN_PAGE'];
    for (const id of controls) {
        await sleep(150);
        await hu.loopFn();
        hu.handlers[id]();
    }
    assert.strictEqual(frames,7);
    assert.strictEqual(count,26);
    console.log(process.version+' / '+count+' simulated requests / '+frames+' frames / OK');
}
exercise().then(() => {
    fs.unlinkSync(saved);
    fs.rmdirSync(tmp);
}).catch(error=>{console.error(error);process.exitCode=1;});
