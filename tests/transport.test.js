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
const CONDITION = 'de.bmw.infrastructure.VehicleCondition';
const CDS = 'de.bmw.infotainment.vehicle.CDS';
const BUTTONS = ['BTN_STATUS', 'BTN_FAULTS', 'BTN_TEST', 'BTN_DRIVES', 'BTN_COUNTS', 'BTN_LOG', 'BTN_RAW',
    'BTN_BACK','BTN_UPPER','BTN_LOWER'];
const START = ['BTN_START_UPPER', 'BTN_START_LOWER'];
const HOME = ['Состояние', 'Ошибки', 'Тест', 'Показатели', 'Счётчики', 'Журнал', 'Данные DME'];
const TEST = ['Назад','Верхние','Нижние'];
const FIELDS = [
    0xF150, 0x5427, 0x5428, 0x5429, 0x542A, 0x542B, 0x542C, 0x542D, 0x542E, 0x542F, 0x5430, 0x5431, 0x5432,
    0x4AD2, 0x4AD3, 0x4AD0, 0x4AD1, 0x58D3, 0x58D2, 0x4ACD, 0x4ACC, 0x59F9, 0x4AD4, 0x6413, 0x6414,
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

function routine(action, id) {
    return {
        ...request(0x31, id), udsDataLength: 3,
        udsData: Buffer.from([action, id >> 8, id & 255]),
    };
}

test('the packaged transport admits only the grille reads, RPM, faults and two fixed routines', () => {
    const { allowed } = require(path.join(stage, 'source/javascript/link'));
    const permitted = new Set([...FIELDS, 0x4807]);
    for (let value = 0; value <= 0xFFFF; value++) {
        assert.equal(allowed(request(0x22, value)), permitted.has(value));
        assert.equal(allowed(request(0x19, value)), value === 0x02FF);
        for (const action of [1, 2, 3]) {
            assert.equal(allowed(routine(action, value)), value === 0xF109 || value === 0xF10A);
        }
    }
    for (let service = 0; service <= 0xFF; service++) {
        for (const field of permitted) {
            assert.equal(allowed(request(service, field)), service === 0x22);
        }
        assert.equal(allowed(request(service, 0x02FF)), service === 0x19);
        assert.equal(allowed({ ...routine(1, 0xF109), serviceID: service }), service === 0x31);
    }
    for (let action = 0; action <= 0xFF; action++) {
        for (const id of [0xF109, 0xF10A]) assert.equal(allowed(routine(action, id)), [1, 2, 3].includes(action));
    }
    assert.equal(allowed(null), false);
    for (const base of [request(0x22, 0xF150), request(0x19, 0x02FF), routine(1, 0xF109)]) {
        for (const override of [
            { sourceAddress: 0 }, { targetAddress: 0xDF }, { targetAddress: 0x13 },
            { subroutineID: 1 }, { udsDataLength: base.udsDataLength + 1 },
            { udsDataLength: String(base.udsDataLength) },
            { udsData: null }, { udsData: Array.from(base.udsData) },
            { udsData: base.udsData.subarray(0, -1) },
            { udsData: Buffer.concat([base.udsData, Buffer.from([0])]) },
            { udsDataLength: base.udsDataLength + 1, udsData: Buffer.concat([base.udsData, Buffer.from([0])]) },
        ]) assert.equal(allowed({ ...base, ...override }), false);
    }
});

async function emulator(t, options = {}) {
    const oldRenderer = process.env.MGU_RENDERER;
    process.env.MGU_RENDERER = 'software';
    t.after(() => {
        if (oldRenderer === undefined) delete process.env.MGU_RENDERER;
        else process.env.MGU_RENDERER = oldRenderer;
    });
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    const { demoRead } = require(path.join(stage, 'source/javascript/diagnostics'));
    const sent = [], labels = {}, enabled = {}, words = [], frames = [], heights = [];
    const dataDir = fs.mkdtempSync(path.join(tmp, 'unit-'));
    const hu = headUnit(stage, {
        dataDir,
        image(name, cv) {
            assert.equal(name, 'MAIN_GFX');
            if (!frames.length || options.faults) {
                const png = cv.png();
                assert.equal(png.readUInt32BE(16),1600);
                heights.push(png.readUInt32BE(20));
            }
            frames.push(words.splice(0));
        },
    });
    let visible = true;
    hu.ui.isVisible = screen => visible && screen === 'MAIN';
    hu.ui.onVisible = fn => hu.on('visibility', fn);
    hu.ctx.onPanic = fn => hu.on('panic', fn);
    const shown = {}, checked = {}, writes = [], firstColumn = {};
    hu.ui.text = async (id, value, index, column) => {
        if (START.includes(id) || id === 'BTN_STOP') {
            assert.equal(index,0);
            assert.ok(['Text1stCol','Text2ndCol'].includes(column));
        }
        if (column === 'Text1stCol') firstColumn[id] = value;
        else labels[id] = value;
        writes.push(id);
    };
    hu.ui.visible = async (id, value) => { shown[id] = value; };
    hu.ui.checked = async (id,value) => { checked[id] = value; };
    hu.ui.enabled = async (id, value) => { enabled[id] = value; };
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

    let receive;
    const watches = new Map();
    const fakeProxy = {};
    function response(address, uds) {
        const header = Buffer.alloc(9);
        header[6] = address;
        receive({ errorCode: 0, udsResponse: Buffer.concat([header, Buffer.from(uds)]) });
    }
    hu.ctx.signals = {
        async watch(iface, instance, handlers, log, opts) {
            // Diag subscribes separately to VehicleCondition without polling.
            if (instance === '1' && opts?.pollMs) {
                watches.set(iface, {...handlers, onUnavailable:opts.onUnavailable});
            }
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
        async call(proxy, method, msg, timeout, beforeSend) {
            // Stale replies from another client, even with matching IDs.
            if (msg.serviceID === 0x22 && msg.udsData.readUInt16BE() === 0x4807) {
                response(0x12,[0x62,0x48,7,0,0]);
            }
            if (msg.serviceID === 0x31 && msg.udsData[0] === 1) {
                response(0x12,[0x71,...msg.udsData]);
            }
            if (options.beforeSend) options.beforeSend(msg);
            beforeSend();
            sent.push(msg);
            assert.equal(proxy, fakeProxy);
            assert.equal(method, 'sendTasuRequest');
            const field = msg.udsData.readUInt16BE();
            if (msg.serviceID === 0x22) {
                response(0x13, [0x62, ...msg.udsData, 0]); // another ECU
                response(0x12, [0x62, 0, 0, 0]); // another read on this ECU
                if (options.holdFirst && sent.length === 1) return { TasuErrorEnum: 'NO_ERROR' };
                if (field === options.unavailable) response(0x12, [0x7F, 0x22, 0x31]);
                else if (field === 0x4807) response(0x12, [0x62, 0x48, 0x07, 0, options.rpm || 0]);
                else response(0x12, await demoRead(field));
            } else if (msg.serviceID === 0x19) {
                response(0x12, [0x59, 1, 0xFF, 0, 0, 0]); // different fault subfunction
                response(0x12, options.faults || (options.clean ? [0x59, 2, 0xFF] : [0x59, 2, 0xFF, 0x13, 0x82, 6, 1]));
            } else if (msg.serviceID === 0x31) {
                const [action, hi, lo] = msg.udsData;
                if (action === 1) {
                    response(0x13, [0x71, 1, hi, lo]); // another ECU
                    response(0x12, [0x71, 2, hi, lo]); // stop instead of start
                    response(0x12, [0x71, 1, hi, lo === 9 ? 10 : 9]); // other shutter
                    if (!options.holdStart) response(0x12, [0x71, 1, hi, lo]);
                }
                if (action === 3) response(0x12, [0x71, 3, hi, lo, 5, 0, 1, 0, 2, 0, 150, 0, 92, 0, 0, 0, 0, 0]);
                if (action === 2) response(0x12, [0x71, 2, hi, lo]);
            }
            return { TasuErrorEnum: 'NO_ERROR' };
        },
    };
    // hu-stub intercepts the SDK module during startup. Keep that hook local.
    const loader = Module._load;
    delete require.cache[require.resolve(path.join(stage, 'source/javascript/app'))];
    try { hu.start(); } finally { Module._load = loader; }
    await settle();
    await hu.loopFn();
    const bar = () => BUTTONS.filter(id=>shown[id]).map(id => labels[id]);
    function checkPanel(shutter = null, phase = 'confirm', ready = true) {
        const selected = shutter !== null, busy = phase === 'busy';
        assert.equal(shown.MAIN_GFX, !selected);
        assert.equal(shown.BTN_STOP, selected);
        assert.equal(enabled.BTN_STOP, busy);
        const details = phase === 'confirm' ? ['TEST_PARK','TEST_CLEAR'] : ['TEST_VALUES','TEST_RECENT'];
        const expected = selected ? ['TEST_PHASE', ...details, START[shutter], 'BTN_STOP'] : [];
        for (const [,id] of rows) {
            if (!id.startsWith('TEST_') && !START.includes(id) && id !== 'BTN_STOP') continue;
            assert.equal(shown[id],expected.includes(id),id + ' visibility');
        }
        for (const id of expected) assert.ok(labels[id],id);
        for (const [i,id] of START.entries()) {
            assert.equal(enabled[id],i === shutter && ready && !busy,id + ' enabled');
        }
        if (selected) {
            assert.equal(labels[START[shutter]],'Запуск');
            assert.equal(labels.BTN_STOP,'Стоп');
            for (const id of [START[shutter],'BTN_STOP']) assert.ok(firstColumn[id].includes(TEST[shutter+1]));
            assert.ok(labels.TEST_PHASE.includes(TEST[shutter+1]));
        }
    }
    assert.deepEqual(hu.spec.screens[0].buttons.map(b=>b[0]),BUTTONS);
    const rows = hu.spec.screens[0].contentRows;
    const warning = rows.findIndex(row=>row[1]==='TEST_CLEAR');
    assert.ok(warning>=0);
    for (const id of [...START,'BTN_STOP']) {
        assert.ok(rows.findIndex(row=>row[0]==='twocol' && row[1]===id)>warning);
    }
    assert.deepEqual(bar(), HOME);
    assert.equal(checked.BTN_STATUS,true);
    checkPanel();
    assert.equal(hu.handlers.BTN_START, undefined);
    assert.equal(enabled.BTN_FAULTS, false);
    assert.equal(frames.at(-1)[0], 'Жалюзи радиатора');
    assert.deepEqual(sent, [request(0x22,0xF150)]);
    assert.equal(enabled.BTN_TEST, false);
    async function tick(ms = 100) {
        t.mock.timers.tick(ms);
        await settle();
    }
    async function press(i) {
        hu.handlers[typeof i === 'string' ? i : BUTTONS[i]]();
        await tick(250);
        await hu.loopFn();
    }
    function condition(state) {
        const watch = watches.get(CONDITION);
        if (state === null) return watch.onUnavailable();
        watch.VehicleCondition({statusConditionVehicle:state});
        watch.vehicleConditionNoCrc({statusConditionVehicle:state});
    }
    function engineSpeed(rpm) {
        const watch = watches.get(CDS);
        if (rpm === null) return watch.onUnavailable();
        watch.statusEngineSpeed2({actualValueRPMEngineCrankshaft:rpm});
    }
    function speed(value) {
        watches.get(SPEED).statusCarSpeed2({speedVehicleCentreOfGravity:value});
        condition(7);
        engineSpeed(0);
    }
    const show = value => { visible = value; hu.emit('visibility', 'MAIN', value); };
    const focus = value => { hu.focused = value; hu.emit('focus', 'MAIN', value); };
    const panic = value => hu.emit('panic', value);
    const history = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'grille-v1.json'), 'utf8'));
    async function advance(steps) {
        for (let i = 0; i < steps; i++) await tick();
    }
    return { hu, frames, heights, sent, enabled, checked, shown, labels, writes, dataDir, bar, checkPanel,
        speed, condition, engineSpeed, response, tick, advance, press, show, focus, panic, history };
}

function passive(sent) {
    assert.ok(sent.every(m => m.serviceID === 0x22 || m.serviceID === 0x19), 'unexpected actuator request');
}

async function startWatching(unit) {
    for (let i = 0; i < 50 && unit.sent.length < 26; i++) await unit.tick();
    await unit.hu.loopFn();
    assert.deepEqual(unit.sent, [...FIELDS.map(field => request(0x22, field)), request(0x19, 0x02FF)]);
    assert.equal(unit.enabled.BTN_FAULTS, true);
}

test('launch and driving both allow passive observation with stable selectable pages', async t => {
    const unit = await emulator(t);
    const { frames, sent, speed, advance, bar, press, writes, checked, enabled } = unit;
    await advance(5);
    speed(64);
    await startWatching(unit);
    assert.deepEqual(bar(), HOME);
    assert.ok(!frames.at(-1).includes('80°'));
    assert.ok(frames.at(-1).some(s => s.includes('В движении')));
    const first = writes.length;
    for (const [button, title, content] of [
        [2,'Жалюзи радиатора'], [1,'Ошибки жалюзи','138206'], [0,'Жалюзи радиатора'],
        [3,'Показатели','80°'], [4,'Счётчики'], [6,'Данные DME','0F25A2'],
        [5,'Журнал','Дата и время'], [0,'Жалюзи радиатора'],
    ]) {
        speed(64);
        await press(button);
        const frame = frames.at(-1);
        assert.equal(frame[0], title);
        assert.equal(enabled.BTN_TEST,false);
        assert.deepEqual(bar(),HOME);
        assert.deepEqual(writes.slice(first).filter(id=>BUTTONS.includes(id)),[]);
        assert.deepEqual(BUTTONS.filter(id=>checked[id]),[BUTTONS[button === 2 ? 0 : button]]);
        if (content) assert.ok(frame.some(line => line.includes(content)), 'missing ' + content);
    }
    const stable = writes.length;
    await advance(26);
    await unit.hu.loopFn();
    assert.equal(writes.length,stable);
    passive(sent);
    assert.equal(unit.history().length, 1);
});

test('the unchanged fault label becomes enabled even when memory is clean', async t => {
    const unit = await emulator(t, { clean: true });
    await startWatching(unit);
    assert.deepEqual(unit.bar(), HOME);
    await unit.press(1);
    assert.equal(unit.frames.at(-1)[0], 'Ошибки жалюзи');
    passive(unit.sent);
});

test('native paging keeps Faults selected and is hidden when returning to Status', async t => {
    const faults = [0x59, 2, 0xFF];
    for (const id of [0x138211, 0x138212, 0x138213, 0x138214, 0x13821F, 0x138701]) {
        faults.push(id>>16,(id>>8)&255,id&255,4);
    }
    const unit = await emulator(t,{faults});
    const {shown, enabled, checked, press, bar, writes, frames, heights} = unit;
    await startWatching(unit);
    const initial = writes.length;
    await press('BTN_FAULTS');
    assert.deepEqual(bar(),HOME);
    assert.equal(shown.MAIN_GFX,true);
    assert.equal(heights.at(-1),310);
    assert.equal(checked.BTN_FAULTS,true);
    assert.equal(shown.BTN_PREVIOUS,true);
    assert.equal(shown.BTN_NEXT,true);
    assert.equal(enabled.BTN_PREVIOUS,false);
    assert.equal(enabled.BTN_NEXT,true);
    assert.ok(frames.at(-1).includes('138211'));
    await press('BTN_NEXT');
    assert.deepEqual(bar(),HOME);
    assert.equal(heights.at(-1),310);
    assert.equal(checked.BTN_FAULTS,true);
    assert.equal(enabled.BTN_PREVIOUS,true);
    assert.equal(enabled.BTN_NEXT,false);
    assert.ok(frames.at(-1).includes('138701'));
    await press('BTN_PREVIOUS');
    assert.ok(frames.at(-1).includes('138211'));
    await press('BTN_STATUS');
    assert.equal(heights.at(-1),520);
    assert.equal(shown.BTN_NEXT,false);
    assert.equal(shown.BTN_PREVIOUS,false);
    await press('BTN_NEXT');
    assert.equal(frames.at(-1)[0],'Жалюзи радиатора');
    assert.equal(checked.BTN_STATUS,true);
    assert.deepEqual(writes.slice(initial).filter(id=>BUTTONS.includes(id)),[]);
    passive(unit.sent);
});

test('polling continues past 30 seconds, skips denied fields in short cycles and logs one snapshot', async t => {
    const unit = await emulator(t, { unavailable: 0x4AD3 });
    const { sent, speed, advance, history } = unit;
    await startWatching(unit);
    const first = history();
    for (let i = 0; i < 20; i++) {
        speed(0);
        await advance(20);
    }
    passive(sent);
    const fields = sent.slice(26).filter(m => m.serviceID === 0x22).map(m => m.udsData.readUInt16BE());
    const quick = FIELDS.filter(id => ![0x4AD3,0x4AD1,0x59F9,0x4AD4].includes(id));
    assert.deepEqual(fields.slice(0, quick.length),quick);
    for (const id of [0x6413, 0x6414, 0x5427, 0x5428, 0x542D, 0x542E]) {
        assert.ok(fields.filter(did => did === id).length > 2);
    }
    assert.equal(fields.filter(did => did === 0x4AD3).length, 1, 'only a full scan retries the refused field');
    assert.equal(sent.filter(m => m.serviceID === 0x19).length, 2);
    assert.equal(first.length, 1);
    assert.deepEqual(history(), first);
});

test('automatic polling pauses on unsafe conditions and resumes without another button press', async t => {
    const unit = await emulator(t);
    const { show, focus, panic, speed, advance, sent } = unit;
    await startWatching(unit);
    for (const [control, off, on] of [[show,false,true], [focus,false,true], [panic,true,false]]) {
        control(off);
        const paused = sent.length;
        await advance(10);
        assert.equal(sent.length, paused);
        control(on);
        speed(0);
        await advance(15);
        assert.ok(sent.length > paused);
    }
    await advance(60);
    const stale = sent.length;
    await advance(15);
    assert.ok(sent.length > stale);
    await unit.hu.loopFn();
    assert.equal(unit.enabled.BTN_TEST, false);
    speed(0);
    await advance(15);
    assert.ok(sent.length > stale);
    passive(sent);
});

test('a pending automatic request drains before another cycle starts after a pause', async t => {
    const { sent, speed, advance, response, focus } = await emulator(t, { holdFirst: true });
    speed(0);
    await advance(3);
    assert.deepEqual(sent, [request(0x22, 0xF150)]);
    focus(false);
    focus(true);
    await advance(4);
    assert.equal(sent.length, 1);
    response(0x12, [0x62, 0xF1, 0x50, 0x0F, 0x25, 0xA2]);
    await advance(15);
    assert.deepEqual(sent[1], request(0x22, 0xF150));
    passive(sent);
});

async function selectTest(unit, shutter, firstPhase = 'busy') {
    unit.speed(0);
    await unit.tick(150);
    await unit.hu.loopFn();
    await unit.press(2);
    const pausedAt = unit.sent.length;
    passive(unit.sent);
    assert.deepEqual(unit.bar(), TEST);
    unit.checkPanel();
    for (const id of START) unit.hu.handlers[id]();
    const frames = unit.frames.length;
    unit.hu.handlers[shutter ? 'BTN_LOWER' : 'BTN_UPPER']();
    unit.hu.handlers[START[shutter]](); // confirmation has not been painted
    await unit.tick(250);
    await unit.hu.loopFn();
    assert.equal(unit.frames.length,frames);
    unit.checkPanel(shutter);
    assert.deepEqual(unit.bar(),TEST);
    unit.hu.handlers[START[1-shutter]]();
    await unit.advance(4);
    assert.equal(unit.sent.length, pausedAt, 'test selection must pause polling and await confirmation');
    await unit.press(START[shutter]);
    assert.deepEqual(unit.bar(),TEST);
    unit.checkPanel(shutter,firstPhase);
    return pausedAt;
}

test('a confirmed test waits until the outstanding passive request has drained', async t => {
    const unit = await emulator(t, { holdFirst: true });
    await selectTest(unit, 1);
    assert.deepEqual(unit.sent, [request(0x22, 0xF150)]);
    unit.response(0x12, [0x62, 0xF1, 0x50, 0x0F, 0x25, 0xA2]);
    await unit.advance(8);
    assert.deepEqual(unit.sent[1], request(0x22, 0xF150));
    assert.deepEqual(unit.sent[5], routine(1, 0xF10A));
});

test('moving between selection and confirmation blocks the test', async t => {
    const { sent, speed, press, advance, hu } = await emulator(t);
    speed(0);
    await advance(2);
    await hu.loopFn();
    await press(2);
    await press('BTN_LOWER');
    speed(64);
    const paused = sent.length;
    await press(START[1]);
    await advance(10);
    assert.ok(sent.length > paused);
    passive(sent);
});

test('Start stays visible but requires diagnostic ignition and zero engine speed', async t => {
    const unit = await emulator(t);
    unit.speed(0);
    await unit.tick(150);
    await unit.hu.loopFn();
    await unit.press('BTN_TEST');
    await unit.press('BTN_UPPER');
    unit.checkPanel(0);
    const pausedAt = unit.sent.length;
    await unit.press('BTN_STOP');
    unit.checkPanel(0);
    assert.equal(unit.sent.length,pausedAt);
    for (const [signal,value] of [
        [unit.condition,5], [unit.condition,10], [unit.engineSpeed,850],
        [unit.condition,null], [unit.engineSpeed,null],
    ]) {
        signal(value);
        // A late click from the enabled frame must not pass the live guard.
        await unit.press('BTN_START_UPPER');
        unit.checkPanel(0,'confirm',false);
        await unit.press('BTN_START_UPPER');
        assert.equal(unit.sent.length,pausedAt);
        unit.speed(0);
        await unit.tick(150);
        await unit.hu.loopFn();
        unit.checkPanel(0);
        assert.equal(unit.sent.length,pausedAt,'restoring valid signals must not start a test');
    }
    await unit.press('BTN_START_UPPER');
    await unit.advance(8);
    assert.deepEqual(unit.sent.filter(m=>m.serviceID===0x31 && m.udsData[0]===1),[routine(1,0xF109)]);
    await unit.press('BTN_STOP');
    await unit.advance(5);
});

test('cancelling confirmation hides the native action and resumes only passive polling', async t => {
    const { sent, speed, press, advance, hu, checkPanel, bar, frames } = await emulator(t);
    speed(0);
    await advance(2);
    await hu.loopFn();
    await press(2);
    await press('BTN_UPPER');
    checkPanel(0);
    const paused = sent.length;
    await advance(10);
    assert.equal(sent.length, paused);
    await press('BTN_BACK');
    checkPanel();
    assert.deepEqual(bar(),HOME);
    assert.equal(frames.at(-1)[0],'Жалюзи радиатора');
    hu.handlers.BTN_START_UPPER();
    await advance(15);
    assert.ok(sent.length > paused);
    assert(!sent.some(m=>m.udsData.readUInt16BE()===0x4807));
    passive(sent);
});

for (const [guard, options, did] of [
    ['engine running', { rpm: 100 }, 0x4807],
    ['unknown engine speed', { unavailable: 0x4807 }, 0x4807],
    ['unavailable SP18 output', { unavailable: 0x6413 }, 0x6413],
    ['unidentified DME', { unavailable: 0xF150 }, 0xF150],
]) {
    test('packaged app blocks a confirmed check with ' + guard, async t => {
        const unit = await emulator(t, options);
        // An unknown profile ends the attempt on the first reply, before the next frame.
        const pausedAt = await selectTest(unit, 0, did === 0xF150 ? 'ended' : 'busy');
        for (let i = 0; i < 20; i++) await unit.tick();
        assert.ok(unit.sent.slice(pausedAt).some(m => m.udsData.readUInt16BE() === did));
        passive(unit.sent);
    });
}

for (const [shutter, id] of [[0, 0xF109], [1, 0xF10A]]) {
    test('only the confirmed shutter runs, ignores foreign replies and stops once: ' + id.toString(16), async t => {
        const unit = await emulator(t, { holdStart: true });
        const { sent, bar, press, response, tick, speed, hu, dataDir } = unit;
        const commands = () => sent.filter(m => m.serviceID === 0x31);
        const pausedAt = await selectTest(unit, shutter);
        unit.checkPanel(shutter,'busy');
        const frames = unit.frames.length;
        for (let i = 0; i < 15 && !commands().length; i++) await tick();
        assert.deepEqual(commands(), [routine(1, id)]);
        const preflight = sent.slice(pausedAt, -1);
        assert.deepEqual(preflight[0], request(0x22, 0xF150));
        assert.deepEqual(preflight.at(-1), request(0x22, 0x4807));
        assert.deepEqual(preflight.slice(1, -1).map(m => m.udsData.readUInt16BE()).sort(), [0x6413, 0x6414]);
        // The stub has emitted wrong-ECU, wrong-action and wrong-shutter replies only.
        for (let i = 0; i < 7; i++) await tick();
        assert.equal(sent.length, pausedAt + preflight.length + 1);
        response(0x12, [0x71, 1, id >> 8, id & 255]);
        await settle();
        for (let i = 0; i < 20 && commands().length < 2; i++) await tick();
        assert.deepEqual(commands(), [routine(1, id), routine(3, id)]);
        await hu.loopFn();
        assert.deepEqual(bar(), TEST);
        unit.checkPanel(shutter,'busy');
        assert.equal(unit.frames.length,frames);
        assert.ok(unit.labels.TEST_PHASE.includes(TEST[shutter+1]));
        assert.match(unit.labels.TEST_VALUES,/75,3°.*46,2°/);
        assert.match(unit.labels.TEST_RECENT,/75,3°/);
        assert.equal(unit.writes.filter(id=>id==='BTN_STOP').length,2);
        if (shutter === 0) {
            speed(0);
            await press('BTN_STOP');
        } else speed(64);
        for (let i = 0; i < 20; i++) await tick();
        assert.deepEqual(commands(), [routine(1, id), routine(3, id), routine(2, id)]);
        passive(sent.slice(sent.findIndex(m=>m.serviceID===0x31 && m.udsData[0]===2)+1));
        await hu.loopFn();
        assert.deepEqual(bar(), TEST);
        unit.checkPanel(shutter,'ended',shutter === 0);
        assert.equal(unit.frames.length,frames);
        await press('BTN_BACK');
        assert.deepEqual(bar(), HOME);
        assert.ok(unit.frames.length > frames);
        assert.equal(fs.existsSync(path.join(dataDir, 'grille-v1.json')), false);
    });
}

test('Stop before the first busy frame cancels a start even inside the native queue', async t => {
    let dispatches = 0;
    const unit = await emulator(t, {beforeSend(msg) {
        if (msg.serviceID === 0x31 && msg.udsData[0] === 1) {
            dispatches++;
            unit.hu.handlers.BTN_STOP();
        }
    }});
    await selectTest(unit,0);
    for (let i=0;i<12;i++) await unit.tick();
    assert.equal(dispatches,1);
    passive(unit.sent);
});

test('ignition off in the native queue blocks Start after a valid DME RPM check', async t => {
    let dispatches = 0;
    const unit = await emulator(t, {beforeSend(msg) {
        if (msg.serviceID === 0x31 && msg.udsData[0] === 1) {
            dispatches++;
            unit.condition(5);
        }
    }});
    await selectTest(unit,0);
    await unit.advance(12);
    assert.equal(dispatches,1);
    assert.ok(unit.sent.some(m=>m.serviceID===0x22 && m.udsData.readUInt16BE()===0x4807));
    passive(unit.sent);
});

test('a stale zero RPM reading cannot authorize a delayed start', async t => {
    let queued = false;
    const unit = await emulator(t, {beforeSend(msg) {
        if (msg.serviceID === 0x31 && msg.udsData[0] === 1) {
            queued = true;
            t.mock.timers.tick(2000);
        }
    }});
    await selectTest(unit,0);
    for (let i=0;i<12;i++) await unit.tick();
    assert(queued);
    passive(unit.sent);
});

test('a popup covering the screen ends the running test', async t => {
    const unit = await emulator(t);
    await selectTest(unit,1);
    for (let i=0;i<10;i++) await unit.tick();
    unit.hu.focused = false;
    unit.hu.emit('focus','MAIN',false);
    for (let i=0;i<10;i++) await unit.tick();
    assert.deepEqual(unit.sent.at(-1),routine(2,0xF10A));
});

test('the native queue rechecks permission before calling a proxy',async () => {
    const signals = require('../kit/runtime/signals');
    let permitted = true, count = 0;
    const pending = signals.call({callMethod(){ count++; }}, 'test', {}, 10, () => {
        if (!permitted) throw new Error('cancelled');
    });
    permitted = false;
    await assert.rejects(pending,/cancelled/);
    assert.equal(count,0);
});

test('switching shutters rejects the old button and a premature click on the new native confirmation', async t => {
    const unit = await emulator(t);
    unit.speed(0);
    await unit.tick(150);
    await unit.hu.loopFn();
    await unit.press(2);
    await unit.press('BTN_UPPER');
    assert.equal(unit.checked.BTN_UPPER, true);
    unit.checkPanel(0);
    const pausedAt = unit.sent.length;
    unit.hu.handlers.BTN_LOWER();
    unit.hu.handlers.BTN_START_UPPER();
    unit.hu.handlers.BTN_START_LOWER();
    await unit.advance(5);
    assert.equal(unit.sent.length, pausedAt);
    await unit.hu.loopFn();
    assert.equal(unit.checked.BTN_UPPER,false);
    assert.equal(unit.checked.BTN_LOWER,true);
    unit.checkPanel(1);
    await unit.press('BTN_START_UPPER');
    assert.equal(unit.sent.length,pausedAt);
    await unit.press('BTN_START_LOWER');
    unit.checkPanel(1,'busy');
    unit.hu.handlers.BTN_START_LOWER();
    await unit.advance(8);
    assert.deepEqual(unit.sent.filter(m=>m.serviceID===0x31 && m.udsData[0]===1),[routine(1,0xF10A)]);
    await unit.press('BTN_STOP');
    await unit.advance(5);
    assert.deepEqual(unit.sent.filter(m=>m.serviceID===0x31).at(-1),routine(2,0xF10A));
});

test('motion in the native queue blocks Start and resumes only passive reads', async t => {
    let dispatches = 0;
    const unit = await emulator(t, {beforeSend(msg) {
        if (msg.serviceID === 0x31 && msg.udsData[0] === 1) {
            dispatches++;
            unit.speed(64);
        }
    }});
    await selectTest(unit,0);
    await unit.advance(40);
    assert.equal(dispatches,1);
    passive(unit.sent);
    assert(unit.sent.some(m=>m.serviceID === 0x19));
    await unit.hu.loopFn();
    unit.checkPanel(0,'ended',false);
    assert.equal(unit.enabled.BTN_UPPER,false);
});
