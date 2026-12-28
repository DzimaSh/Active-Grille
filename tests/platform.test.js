'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setImmediate: settle } = require('node:timers/promises');
const { start } = require('../src/platform/host');
const { tasu } = require('../src/platform/tasu');
const { TOP } = require('../src/diagnostics/protocol');

function transport(call) {
    let receive;
    const signals = {
        proxy: async () => ({}),
        on: async (p, event, fn) => { receive = fn; },
        onAvailable: async (p, fn) => fn(true),
        call: async (p, method, msg, timeout, dispatch) => {
            const reply = (ecu, hex) => receive({ udsResponse: Buffer.concat([
                Buffer.from([0, 0, 0, 0, 0, 0, ecu, 0, 0]), Buffer.from(hex, 'hex'),
            ]) });
            return call(reply, dispatch);
        },
    };
    return tasu(signals, console, () => true);
}

test('TASU filters early, foreign, pending and mismatched frames', async () => {
    const link = transport((reply, dispatch) => {
        reply(18, '624ad201');
        dispatch();
        reply(19, '624ad201');
        reply(18, '624ad301');
        reply(18, '7f2278');
        reply(18, '624ad20d');
        return { TasuErrorEnum: 'NO_ERROR' };
    });
    assert.equal(await link.read(TOP, () => true), 13);
    link.close();
});

test('native queue rechecks permission before dispatch', async () => {
    let valid = true, sent = false;
    const link = transport((reply, dispatch) => {
        valid = false;
        dispatch();
        sent = true;
    });
    await assert.rejects(link.read(TOP, () => valid), /cancelled/);
    assert.equal(sent, false);
    link.close();
});

test('a silent ECU cannot keep a request open indefinitely', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const link = transport((reply, dispatch) => { dispatch(); return 'REQUEST_PENDING'; });
    const read = link.read(TOP, () => true);
    await settle();
    await assert.rejects(link.read(TOP, () => true), /busy/);
    t.mock.timers.tick(2400);
    await assert.rejects(read, /timeout/);
    link.close();
});

test('entry, popup, BACK and reopening drive the host lifecycle', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const app = new EventEmitter(), main = new EventEmitter(), calls = [];
    main.getId = () => 1;
    const rhmi = app.rhmiApplication = new EventEmitter();
    rhmi.getByName = name => name === 'MAIN' ? main : {};
    rhmi.mapEntryState = () => {};
    rhmi.openEntryState = async () => {};
    app.start = app.initialized = async () => {};
    app.registerActive = app.registerHmiVisible = app.unregisterHmiVisible = () => {};
    await start(app, 'entry', () => ({ show: v => calls.push(v), close: () => calls.push('close') }),
        console, () => calls.push('exit'));
    app.emit('entryPointExecute', 'entry');
    await settle();
    main.emit('focus', { focus: false });
    main.emit('focus', { focus: true });
    rhmi.emit('applicationStackChanged', {});
    rhmi.emit('applicationStackChanged', { ROOT_APP: [1] });
    rhmi.emit('applicationStackChanged', { ROOT_APP: [], OTHER: [2] });
    rhmi.emit('applicationStackChanged', { ROOT_APP: [], MAIN: [1] });
    app.emit('shutdown');
    main.emit('visible', { visible: true });
    t.mock.timers.tick(200);
    assert.deepEqual(calls, [true, false, true, false, true, false, true, 'close', 'exit']);
});
