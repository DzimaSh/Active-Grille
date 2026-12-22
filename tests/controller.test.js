'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { controller, pages, BUTTONS, SCOPES } = require('../apps/active_grille/controller');
const { demoRead } = require('../apps/active_grille/diagnostics');
const { history, compare, delta } = require('../apps/active_grille/history');

const speed = value => ({ speedVehicleCentreOfGravity: value });
const empty = [0x59, 2, 0xFF];
const faults = [...empty, 0x13, 0x82, 7, 1, 0x13, 0x82, 6, 1, 0x13, 0x82, 5, 8];
const indexOnly = did => did === 0xF150 ? demoRead(did) : null;

function directory(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'active-grille-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

// Only the transport is synthetic. Exercise the actual decoder and disk history.
function fixture(t, { dir = directory(t), parked = true, read = demoRead, readFaults = () => empty } = {}) {
    const calls = [];
    let permit;
    const ctl = controller({ dataDir: dir }, allowed => {
        permit = allowed;
        return {
            read(did) { calls.push(did); return read(did); },
            readFaults() { calls.push('faults'); return readFaults(); },
        };
    }, () => {});
    ctl.visibility(true);
    if (parked) ctl.onSpeed(speed(0));
    return { ctl, model: ctl.model, dir, calls, permit };
}

test('hidden screen, unrecognised scope and panic prevent all requests', async t => {
    const { ctl, calls, model } = fixture(t);
    ctl.visibility(false);
    await ctl.run('both');
    ctl.visibility(true);
    await ctl.run('unknown');
    assert.equal(model.state, 'idle');
    ctl.panic(true);
    await ctl.run('both');
    assert.equal(model.state, 'error');
    assert.deepEqual(calls, []);
    ctl.panic(false);
    await ctl.run('upper');
    assert.equal(model.state, 'done');
});

test('only an explicit numeric zero in a fresh speed signal permits a scan', async t => {
    let now = 10000;
    t.mock.method(Date, 'now', () => now);
    const { ctl, calls, model } = fixture(t, { parked: false });
    await ctl.run('both');
    assert.equal(model.state, 'error');
    const invalid = [null, '0', false, NaN, Infinity, -1, 0.1, 65535];
    for (const packet of [undefined, null, {}, 0, ...invalid.map(speed)]) {
        ctl.onSpeed(packet);
        await ctl.run('both');
        assert.equal(model.state, 'error', String(packet));
    }
    ctl.onSpeed(speed(0));
    for (now of [9999, 16000]) {
        await ctl.run('both');
        assert.equal(model.state, 'error');
    }
    assert.deepEqual(calls, []);
    now = 15999;
    await ctl.run('both');
    assert.equal(model.state, 'done');
});

test('a disconnect clears the displayed sample but retains history and allows a fresh scan', async t => {
    let disconnected = false;
    const { ctl, model, dir } = fixture(t, {
        read(did) {
            if (disconnected && did === 0x4AD3) throw new Error('offline');
            return demoRead(did);
        },
    });
    await ctl.run('both');
    const baseline = history(dir).list();
    ctl.next();
    disconnected = true;
    await ctl.run('both');
    assert.equal(model.state, 'error');
    assert.equal(model.page, 0);
    assert.equal(model.result, null);
    assert.deepEqual(model.rows, baseline);
    assert.deepEqual(history(dir).list(), baseline);
    disconnected = false;
    await ctl.run('both');
    assert.equal(model.state, 'done');
    assert.deepEqual(model.result.baseline, baseline[0]);
});

test('missing, incompatible or disconnected DME stops at the index without fault polling', async t => {
    for (const [read, message] of [
        [() => null, /Нет ответа/],
        [() => [0x62, 0xF1, 0x50, 0, 0, 1], /не поддерживается/],
        [() => { throw new Error('offline'); }, /прочитать DME/],
    ]) {
        const { ctl, calls, model } = fixture(t, { read });
        await ctl.run('both');
        assert.equal(model.state, 'error');
        assert.match(model.message, message);
        assert.equal(model.result, null);
        assert.deepEqual(calls, [0xF150]);
        assert.deepEqual(model.rows, []);
    }
});

for (const [reason, interrupt] of [
    ['leaving the screen', ctl => { ctl.visibility(false); ctl.visibility(true); }],
    ['panic', ctl => { ctl.panic(true); ctl.panic(false); }],
    ['stop button', ctl => ctl.next()],
    ['movement', ctl => { ctl.onSpeed(speed(1)); ctl.onSpeed(speed(0)); }],
    ['signal loss', ctl => ctl.onSpeed(null)],
]) {
    test(reason + ' invalidates an in-flight reply even if the condition clears', async t => {
        let release;
        const blocked = new Promise(resolve => { release = resolve; });
        const { ctl, calls, model, dir, permit } = fixture(t, { read: () => blocked });
        const pending = ctl.run('both');
        assert.equal(permit(), true);
        interrupt(ctl);
        assert.equal(permit(), false);
        assert.equal(model.state, 'error');
        const message = model.message;
        release(await demoRead(0xF150));
        await pending;
        assert.equal(model.message, message);
        assert.equal(model.page, 0);
        assert.equal(model.result, null);
        assert.deepEqual(calls, [0xF150]);
        assert.deepEqual(history(dir).list(), []);
    });
}

test('late fault reply after cancellation cannot commit a complete set of values', async t => {
    const { ctl, model, calls } = fixture(t, {
        readFaults() { ctl.next(); return faults; },
    });
    await ctl.run('both');
    assert.equal(calls.at(-1), 'faults');
    assert.equal(model.state, 'error');
    assert.equal(model.result, null);
    assert.deepEqual(model.rows, []);
});

test('an expired speed sample and the overall deadline independently stop a scan', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    for (const timeout of [false, true]) {
        const { ctl, model, calls } = fixture(t, {
            read(did) {
                if (timeout) {
                    for (let i = 0; i < 6; i++) {
                        t.mock.timers.tick(5000);
                        ctl.onSpeed(speed(0));
                    }
                } else {
                    t.mock.timers.tick(6000);
                }
                return demoRead(did);
            },
        });
        await ctl.run('both');
        assert.equal(model.state, 'error');
        assert.match(model.message, timeout ? /время/ : /скорости/);
        assert.deepEqual(calls, [0xF150]);
        assert.deepEqual(model.rows, []);
    }
});

test('concurrent presses cannot change scope or start a second scan', async t => {
    const { ctl, model, calls, permit } = fixture(t);
    assert.equal(permit(), false);
    const pending = ctl.run('both');
    assert.equal(model.state, 'busy');
    await Promise.all([pending, ctl.run('upper'), ctl.run('lower'), ctl.run('both')]);
    assert.equal(permit(), false);
    assert.equal(model.result.scope, 'both');
    assert.equal(calls.length, 23);
    assert.equal(calls.at(-1), 'faults');
    assert.equal(model.rows.length, 1);
});

test('single-section shortcuts limit reads and preserve shared faults without saving', async t => {
    assert.deepEqual(BUTTONS, ['BTN_TOP', 'BTN_BOTTOM', 'BTN_BOTH']);
    assert.deepEqual(SCOPES, ['upper', 'lower', 'both']);
    for (const [scope, other, did] of [['upper', 'lower', 0x4AD2], ['lower', 'upper', 0x4AD3]]) {
        const { ctl, calls, model } = fixture(t, { readFaults: () => faults });
        await ctl.run(scope);
        assert.deepEqual(calls, [0xF150, did, 0x4AD0, 'faults']);
        assert.equal(model.total, 4);
        assert.equal(model.result.count, 2);
        assert.equal(model.result.max, 2);
        assert.deepEqual(model.result[other], { state: 'unknown', issues: [] });
        assert.deepEqual(model.result.faults.map(f => f.section), [scope, 'system']);
        assert.deepEqual(model.rows, []);
        assert.deepEqual(pages(model), ['summary', 'errors0', 'raw', 'log']);
    }
});

test('faults only, clean memory, unreadable memory and no data remain distinct', async t => {
    for (const response of [faults, empty, null]) {
        const { ctl, model } = fixture(t, { read: indexOnly, readFaults: () => response });
        await ctl.run('both');
        assert.deepEqual(model.rows, []);
        if (response === null) {
            assert.equal(model.state, 'error');
            assert.equal(model.result, null);
        } else {
            assert.equal(model.result.faults.length, response === empty ? 0 : 3);
            assert.equal(model.result.count, 0);
            assert.equal(model.result.upper.state, 'unknown');
            assert.equal(model.result.lower.state, 'unknown');
        }
    }
});

test('partial samples preserve unknown fields and cannot create false counter deltas', async t => {
    const { ctl, model, dir } = fixture(t, {
        read: did => did === 0x5428 ? demoRead(did) : indexOnly(did),
        readFaults: () => [0x59, 2],
    });
    await ctl.run('both');
    assert.equal(model.result.count, 1);
    assert.equal(model.result.max, 21);
    assert.equal(model.result.faults, null);
    const [saved] = history(dir).list();
    assert.equal(saved.angle, null);
    assert.equal(saved.faults, null);
    assert.deepEqual(saved.counters[0].closed, [null, null, null]);
    assert.deepEqual(compare(saved, saved), [{ open: null, closed: null }, { open: null, closed: null }]);
});

test('history survives restarts, keeps only eight summaries and compares with the preceding scan', async t => {
    let now = 10000;
    t.mock.method(Date, 'now', () => now);
    const { ctl, model, dir } = fixture(t, { readFaults: () => faults });
    for (let i = 0; i < 10; i++) {
        now++;
        await ctl.run('both');
        assert.equal(model.result.baseline?.time ?? null, i ? now - 1 : null);
    }
    const restored = fixture(t, { dir });
    assert.deepEqual(restored.model.rows, model.rows);
    assert.deepEqual(model.rows.map(r => r.time), Array.from({ length: 8 }, (_, i) => now - i));
    assert.deepEqual(Object.keys(model.rows[0]).sort(), ['angle', 'counters', 'faults', 'time']);
    assert.equal(model.rows[0].faults, 3);
    await restored.ctl.run('both');
    assert.deepEqual(restored.model.result.baseline, model.rows[0]);
    assert.deepEqual(restored.model.result.faults, []);
    assert.equal(restored.model.rows[0].faults, 0);
});

test('corrupt, oversized and invalid history is ignored without losing valid entries', async t => {
    const { ctl, model, dir } = fixture(t);
    await ctl.run('both');
    const file = path.join(dir, 'grille-v1.json');
    const [entry] = model.rows;
    for (const bad of ['{', '{}', JSON.stringify([entry]) + ' '.repeat(32000)]) {
        fs.writeFileSync(file, bad);
        assert.deepEqual(history(dir).list(), []);
    }
    fs.writeFileSync(file, JSON.stringify([null, { ...entry, counters: [] }, entry, { ...entry, faults: -1 }]));
    assert.deepEqual(history(dir).list(), [entry]);
});

test('a write failure leaves the result visible and the previous baseline intact', async t => {
    const { ctl, model, dir } = fixture(t);
    await ctl.run('both');
    const rows = history(dir).list();
    fs.mkdirSync(path.join(dir, 'grille-v1.json.tmp'));
    await ctl.run('both');
    assert.equal(model.state, 'done');
    assert.equal(model.result.count, 21);
    assert.match(model.message, /истори/);
    assert.deepEqual(model.rows, rows);
    assert.deepEqual(history(dir).list(), rows);
});

test('counter deltas reject missing, reset or saturated samples per channel and direction', () => {
    const base = [1, 2, 3];
    assert.equal(delta([2, 5, 3], base), 4);
    assert.equal(delta(base, base), 0);
    for (const bad of [null, [], [1, 2], [1, 2, 3, 4], [1, null, 3], [1, 2.5, 3], [1, -1, 3], [1, 2, 0xFFFFFFFF]]) {
        assert.equal(delta(bad, base), null);
        assert.equal(delta(base, bad), null);
    }
    const prev = { counters: [{ open: base, closed: base }, { open: base, closed: base }] };
    const now = { counters: [{ open: [0, 9, 9], closed: base }, { open: [2, 2, 3], closed: null }] };
    assert.deepEqual(compare(now, prev), [{ open: null, closed: 0 }, { open: 1, closed: null }]);
    assert.deepEqual(compare(now, null), [{ open: null, closed: null }, { open: null, closed: null }]);
});

test('navigation wraps, paginates faults in fives, and returns to summary on a new scan', async t => {
    const six = [...faults, 0x13, 0x82, 1, 1, 0x13, 0x82, 2, 1, 0x13, 0x82, 3, 1];
    const { ctl, model } = fixture(t, { readFaults: () => six });
    assert.deepEqual(pages(model), ['summary', 'log']);
    for (let i = 0; i < 4; i++) await ctl.run('both');
    assert.deepEqual(pages(model), ['summary', 'counts', 'errors0', 'errors5', 'raw', 'log']);
    await ctl.run('both');
    const sequence = ['summary', 'counts', 'errors0', 'errors5', 'raw', 'log', 'older'];
    assert.deepEqual(pages(model), sequence);
    for (const page of sequence) {
        assert.equal(pages(model)[model.page], page);
        ctl.next();
    }
    assert.equal(model.page, 0);
    ctl.next();
    await ctl.run('lower');
    assert.equal(model.page, 0);
    assert.deepEqual(pages(model), ['summary', 'errors0', 'raw', 'log', 'older']);
});
