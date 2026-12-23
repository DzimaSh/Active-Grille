'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { setImmediate: settle } = require('node:timers/promises');
const test = require('node:test');
const { headUnit } = require('../kit/tools/hu-stub');

const ROOT = path.resolve(__dirname, '..');
const APP = 'active_grille';
const TASU = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';
const SPEED = 'de.bmw.infotainment.vehicle.Vehicle2';
const FIELDS = [
    0xF150, 0x4AD2, 0x4AD3, 0x4AD0, 0x4AD1,
    0x58D3, 0x58D2, 0x4ACD, 0x4ACC, 0x59F9,
    0x4AD4, 0x6413, 0x6414,
    0x5427, 0x5428, 0x5429, 0x542A, 0x542B, 0x542C,
    0x542D, 0x542E, 0x542F, 0x5430, 0x5431, 0x5432,
];

let stage, tmp;
test.before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grille-transport-'));
    stage = path.join(ROOT, 'dist', APP);
    // dist is ignored by git. A fresh checkout can run the same tests without
    // generating a release or touching the developer's output directory.
    if (!fs.existsSync(stage)) {
        for (const dir of ['kit', 'apps/' + APP]) {
            fs.cpSync(path.join(ROOT, dir), path.join(tmp, dir), { recursive: true });
        }
        execFileSync('python3', ['-B', 'kit/tools/build.py', '--preview-only'], { cwd: tmp });
        stage = path.join(tmp, 'dist', APP);
    }
});
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function request(serviceID, value) {
    return {
        sourceAddress: 0xF2, targetAddress: 0x12, serviceID, subroutineID: 0,
        udsDataLength: 2, udsData: Buffer.from([value >> 8, value & 255]), deadlockTime: 0,
    };
}

test('the packaged transport admits only the DME grille reads and one fault query', () => {
    const { allowed } = require(path.join(stage, 'source/javascript/link'));
    const permitted = new Set(FIELDS);
    for (let value = 0; value <= 0xFFFF; value++) {
        assert.equal(allowed(request(0x22, value)), permitted.has(value));
        assert.equal(allowed(request(0x19, value)), value === 0x02FF);
    }
    for (let service = 0; service <= 0xFF; service++) {
        for (const field of FIELDS) {
            assert.equal(allowed(request(service, field)), service === 0x22);
        }
        assert.equal(allowed(request(service, 0x02FF)), service === 0x19);
    }
    assert.equal(allowed(null), false);
    for (const base of [request(0x22, 0xF150), request(0x19, 0x02FF)]) {
        for (const override of [
            { sourceAddress: 0 }, { targetAddress: 0xDF }, { targetAddress: 0x13 },
            { subroutineID: 1 }, { udsDataLength: 3 }, { udsDataLength: '2' },
            { udsData: null }, { udsData: Array.from(base.udsData) },
            { udsData: base.udsData.subarray(0, 1) },
            { udsData: Buffer.concat([base.udsData, Buffer.from([0])]) },
        ]) assert.equal(allowed({ ...base, ...override }), false);
    }
});

test('packaged app scans both rows on a parked stub and paginates without further calls', async t => {
    const oldRenderer = process.env.MGU_RENDERER;
    process.env.MGU_RENDERER = 'software';
    t.after(() => {
        if (oldRenderer === undefined) delete process.env.MGU_RENDERER;
        else process.env.MGU_RENDERER = oldRenderer;
    });
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    const { demoRead } = require(path.join(stage, 'source/javascript/diagnostics'));
    const sent = [], labels = [], words = [], frames = [];
    const hu = headUnit(stage, {
        dataDir: tmp,
        image(name, cv) {
            assert.equal(name, 'MAIN_GFX');
            if (!frames.length) assert.equal(cv.png().readUInt32BE(16), 1600);
            frames.push(words.splice(0));
        },
    });
    hu.ui.isVisible = screen => screen === 'MAIN';
    hu.ui.text = async (id, value) => labels.push([id, value]);
    // Observe the text sent to the real software canvas without relying on PNG hashes.
    const canvas = hu.ctx.canvas;
    const observed = new WeakSet();
    hu.ctx.canvas = (...args) => {
        const cv = canvas(...args);
        // The display reuses the recorder. Wrap each instance only once.
        if (observed.has(cv)) return cv;
        observed.add(cv);
        const draw = cv.text.bind(cv);
        cv.text = (text, ...params) => {
            words.push(text);
            return draw(text, ...params);
        };
        return cv;
    };

    let updateSpeed, receive;
    const fakeProxy = {};
    function response(address, uds) {
        const header = Buffer.alloc(9);
        header[6] = address;
        receive({ errorCode: 0, udsResponse: Buffer.concat([header, Buffer.from(uds)]) });
    }
    hu.ctx.signals = {
        async watch(iface, instance, handlers) {
            if (iface === SPEED && instance === '1') updateSpeed = handlers.statusCarSpeed2;
        },
        async proxy(iface, instance) {
            assert.equal(iface, TASU);
            assert.equal(instance, INSTANCE);
            return fakeProxy;
        },
        async on(proxy, event, handler) {
            assert.equal(proxy, fakeProxy);
            assert.equal(event, 'sendTasuResponse');
            receive = handler;
        },
        async onAvailable(proxy, handler) { handler(true); },
        async call(proxy, method, msg) {
            sent.push(msg);
            assert.equal(proxy, fakeProxy);
            assert.equal(method, 'sendTasuRequest');
            const field = msg.udsData.readUInt16BE();
            if (msg.serviceID === 0x22) {
                response(0x13, [0x62, ...msg.udsData, 0]); // another ECU
                response(0x12, [0x62, 0, 0, 0]); // another read on this ECU
                response(0x12, await demoRead(field));
            } else {
                response(0x12, [0x59, 1, 0xFF, 0, 0, 0]); // different fault subfunction
                response(0x12, [0x59, 2, 0xFF, 0x13, 0x82, 6, 1]);
            }
            return { TasuErrorEnum: 'NO_ERROR' };
        },
    };
    // hu-stub intercepts the SDK module during startup. Keep that hook local.
    const loader = Module._load;
    try { hu.start(); } finally { Module._load = loader; }
    await settle();
    assert.deepEqual(hu.spec.screens[0].buttons[2], ['BTN_BOTH', 'Обе секции']);
    await hu.loopFn();
    assert.equal(frames.at(-1)[0], 'Жалюзи радиатора');
    updateSpeed({ speedVehicleCentreOfGravity: 64 });
    hu.handlers.BTN_BOTH();
    await settle();
    assert.deepEqual(sent, []);
    updateSpeed({ speedVehicleCentreOfGravity: 0 });
    hu.handlers.BTN_BOTH();
    await settle();
    for (let i = 0; i < FIELDS.length; i++) {
        t.mock.timers.tick(100);
        await settle();
        if (i === 1) await hu.loopFn();
    }
    await hu.loopFn();
    assert.deepEqual(sent, [...FIELDS.map(field => request(0x22, field)), request(0x19, 0x02FF)]);
    assert.deepEqual(labels.slice(-2), [['BTN_PAGE', 'Стоп'], ['BTN_PAGE', 'Ещё']]);
    assert.ok(frames.at(-1).includes('80°'));
    for (const [id, title, content] of [
        ['BTN_PAGE','Ошибки жалюзи','138206'],
        ['BTN_TOP','Приводы'],
        ['BTN_TOP','Счётчики','AKKS 1'],
        ['BTN_TOP','Данные DME','0F25A2'],
        ['BTN_TOP','Ошибки жалюзи','138206'],
        ['BTN_BOTTOM','Журнал','Дата и время'],
        ['BTN_BOTH','Язык','Беларуская'],
        ['BTN_BOTTOM','Жалюзі радыятара','Бягучы вугал'],
        ['BTN_PAGE','Памылкі жалюзі','138206'],
        ['BTN_BOTH','Мова','English'],
        ['BTN_BOTH','Radiator shutters','Current angle'],
        ['BTN_PAGE','Shutter faults','138206'],
        ['BTN_BOTTOM','History','Date and time'],
        ['BTN_PAGE','Radiator shutters','Target angle'],
    ]) {
        hu.handlers[id]();
        t.mock.timers.tick(250);
        await hu.loopFn();
        const frame = frames.at(-1);
        assert.equal(frame[0], title);
        if (title === 'Данные DME') assert.ok(frame[1].includes(content), 'missing SGBD index');
        else if (content) assert.ok(frame.includes(content), 'missing ' + content);
    }
    assert.equal(sent.length, 26);
});
