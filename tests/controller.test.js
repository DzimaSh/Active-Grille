'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setImmediate: settle } = require('node:timers/promises');
const { controller, pages } = require('../apps/active_grille/controller');
const { navigate } = require('../apps/active_grille/navigation');
const { demoRead } = require('../apps/active_grille/diagnostics');
const { history, compare, delta, openShare } = require('../apps/active_grille/history');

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
function fixture(t, { dir = directory(t), parked = true, read = demoRead, readFaults = () => empty, changed = () => {} } = {}) {
    const calls = [];
    let permit;
    const ctl = controller({ dataDir: dir }, allowed => {
        permit = allowed;
        return {
            read(did) { calls.push(did); return read(did); },
            readFaults() { calls.push('faults'); return readFaults(); },
        };
    }, changed);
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
    await ctl.run('both');
    assert.equal(model.state, 'done');
});

test('only an explicit numeric zero in a fresh speed signal permits the legacy manual scan', async t => {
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
    assert.equal(calls.length, 26);
    assert.equal(model.progress, calls.length);
    assert.equal(model.total, calls.length);
    assert.equal(calls.at(-1), 'faults');
    assert.equal(model.rows.length, 1);
});

test('a section alone is never permission to start a test or a partial scan', async t => {
    const { ctl, model, calls } = fixture(t);
    await ctl.run('upper');
    await ctl.run('lower');
    assert.equal(model.state, 'idle');
    assert.deepEqual(calls, []);
    assert.deepEqual(model.rows, []);
});

test('one refresh retains both sections, shared faults and lower output after a PKKS rejection', async t => {
    const { ctl, model } = fixture(t, {
        read: did => did === 0x4AD3 ? [0x7F, 0x22, 0x31] : demoRead(did),
        readFaults: () => faults,
    });
    await ctl.run('both');
    assert.equal(model.state, 'done');
    assert.equal(model.result.max, 24);
    assert.equal(model.result.count, 23);
    assert.deepEqual(model.result.missing, { '4AD3': { reason: 'negative', code: '31' } });
    assert.deepEqual(model.result.outputs, [320, 160]);
    assert.deepEqual(model.result.faults.map(f => f.section), ['upper','lower','system']);
    assert.equal(model.result.command, null);
    assert.equal(model.result.steps, 320);
    assert.equal(model.result.upper.state, 'open');
    assert.equal(model.result.lower.state, 'unknown');
});

test('faults only, clean memory, unreadable memory and no data remain distinct', async t => {
    for (const response of [faults, empty, null]) {
        const { ctl, model } = fixture(t, { read: indexOnly, readFaults: () => response });
        await ctl.run('both');
        assert.deepEqual(model.rows, []);
        if (response === null) {
            assert.equal(model.state, 'error');
            assert.equal(model.result.faults, null);
            assert.equal(model.result.count, 0);
            assert.equal(Object.keys(model.result.missing).length, 24);
            assert.deepEqual(model.result.memoryIssue, { reason: 'noReply' });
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
    assert.equal(model.progress, 26);
    assert.equal(model.total, 26);
    assert.deepEqual(model.result.observed, [null, null]);
    assert.equal(model.result.max, 24);
    assert.equal(model.result.faults, null);
    const [saved] = history(dir).list();
    assert.equal(saved.angle, null);
    assert.equal(saved.faults, null);
    assert.deepEqual(saved.counters[0].closed, [null, null, null]);
    assert.deepEqual(compare(saved, saved), [{ open: null, closed: null }, { open: null, closed: null }]);
});

test('automatic polling compares adjacent readings without writing over history', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    let cycle = 0;
    const { ctl, model, dir, calls } = fixture(t, {
        async read(did) {
            if (did === 0xF150) cycle++;
            if (cycle === 4 && did === 0x5427) return null;
            const reply = await demoRead(did);
            if (did === 0x5427 || did === 0x542E) reply[6] += cycle;
            return reply;
        },
    });
    ctl.start();
    await settle();
    const saved = history(dir).list();
    assert.equal(saved.length, 1);
    assert(!Object.hasOwn(saved[0], 'observed'));
    assert.equal(calls.length, 26);
    assert.deepEqual(model.sample.observed,[null,null]);
    for (const expected of [['closed','open'],['closed','open'],[null,'open'],[null,'open'],['closed','open']]) {
        t.mock.timers.tick(250);
        await settle();
        assert.deepEqual(model.sample.observed,expected);
    }
    assert.equal(calls.length,26+5*22);
    ctl.onSpeed(speed(1));
    assert.deepEqual(model.sample.observed,['closed','open']);
    t.mock.timers.tick(250);
    await settle();
    assert.deepEqual(model.sample.observed,['closed','open']);
    ctl.visibility(false,true);
    assert.equal(model.sample,null);
    ctl.visibility(true);
    await settle();
    assert.deepEqual(model.sample.observed,[null,null]);
    assert.deepEqual(history(dir).list(),saved);
    assert.deepEqual(model.rows,saved);
    ctl.shutdown();
});

test('polling continues across movement and stale speed, including the next full scan', async t => {
    t.mock.timers.enable({ apis:['Date','setTimeout'], now:10000 });
    let cycle = 0, renders = 0;
    const { ctl, model, calls } = fixture(t, {
        parked:false,
        changed() { renders++; },
        async read(did) {
            if (did === 0xF150) cycle++;
            const reply = await demoRead(did);
            if (did === 0x542B || did === 0x5432) reply[6] += cycle;
            return reply;
        },
    });
    ctl.start();
    await settle();
    assert.equal(model.auto, 'online');
    assert.deepEqual([model.parked,model.moving],[false,false]);
    const before = renders;
    ctl.onSpeed(speed(35));
    assert.equal(renders,before+1);
    for (let second=1; second<=30; second++) {
        t.mock.timers.tick(1000);
        await settle();
        assert.deepEqual([model.parked,model.moving],[false,second < 6]);
        assert.equal(model.auto,'online');
        assert.deepEqual(model.sample.observed,['open','closed']);
    }
    assert.equal(model.sample,model.result);
    assert.equal(calls.length,2*26+29*22);
    assert.equal(model.rows.length,1);
    assert(!calls.includes(0x4807));
    ctl.shutdown();
});

test('a change in speed cannot interrupt or duplicate an in-flight automatic read', async t => {
    t.mock.timers.enable({ apis:['Date','setTimeout'], now:10000 });
    let release;
    const { ctl, model, permit, calls } = fixture(t, {
        read: did => did === 0xF150 ? new Promise(resolve => { release = resolve; }) : demoRead(did),
    });
    ctl.start();
    for (const packet of [speed(1),speed(0),null,speed('0'),speed(65535)]) {
        ctl.onSpeed(packet);
        assert.equal(permit(),true);
        for (const op of [1,2,3]) assert.equal(permit('lower',op),false);
        assert.deepEqual(calls,[0xF150]);
    }
    release(await demoRead(0xF150));
    await settle();
    assert.equal(model.auto,'online');
    assert.equal(calls.length,26);
    ctl.shutdown();
});

test('movement or loss of fresh zero disarms both test screens and restores passive reads', async t => {
    t.mock.timers.enable({ apis:['Date','setTimeout'], now:10000 });
    const { ctl, model, calls } = fixture(t);
    const go = action => navigate(ctl,action,()=>{});
    ctl.start();
    await settle();
    for (const action of ['test','confirm']) {
        for (const event of [()=>ctl.onSpeed(speed(1)), ()=>ctl.onSpeed(null), ()=>t.mock.timers.tick(6000)]) {
            ctl.onSpeed(speed(0));
            assert.equal(model.parked,true);
            go('test');
            if (action === 'confirm') go('lower');
            assert.equal(model.overlay,action);
            const before = calls.length;
            event();
            await settle();
            assert.equal(model.parked,false);
            assert.equal(model.overlay,null);
            assert.equal(model.selection,null);
            assert.equal(model.auto,'online');
            assert.equal(calls.length,before+26);
            assert.deepEqual(model.sample.observed,[null,null]);
            go('test');
            go('lower');
            go('start');
            assert.equal(model.overlay,null);
            assert.equal(model.live,null);
        }
    }
    assert(!calls.includes(0x4807));
    assert.equal(model.rows.length,1);
    ctl.shutdown();
});

test('a lost connection hides both positions and retries once after the backoff', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    let offline = false;
    const { ctl, model, calls } = fixture(t, { read: did => offline ? null : demoRead(did) });
    ctl.start();
    await settle();
    assert.equal(model.auto, 'online');
    offline = true;
    t.mock.timers.tick(250);
    await settle();
    assert.equal(model.auto, 'offline');
    assert.equal(model.sample, null);
    assert.equal(model.result, null);
    offline = false;
    t.mock.timers.tick(4999);
    ctl.onSpeed(speed(0));
    await settle();
    assert.equal(calls.length, 27);
    t.mock.timers.tick(1);
    await settle();
    assert.equal(calls.length, 53);
    assert.equal(model.auto, 'online');
    assert.equal(model.rows.length, 1);
    ctl.shutdown();
});

test('an unsupported index stops automatic reads until the app is reopened', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    let foreign = true;
    const { ctl, model, calls } = fixture(t, {
        read: did => foreign ? [0x62, 0xF1, 0x50, 0, 0, 1] : demoRead(did),
    });
    ctl.start();
    await settle();
    foreign = false;
    for (let i = 0; i < 3; i++) {
        t.mock.timers.tick(5000);
        ctl.onSpeed(speed(0));
        await settle();
    }
    assert.equal(model.auto, 'profileError');
    assert.deepEqual(calls, [0xF150]);
    ctl.visibility(false);
    ctl.visibility(true);
    await settle();
    assert.equal(model.auto, 'online');
    ctl.shutdown();
});

test('a shorter refreshed fault list brings a removed page back to the first fault', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    let codes = [...faults, 0x13, 0x82, 1, 1, 0x13, 0x82, 2, 1, 0x13, 0x82, 3, 1];
    const { ctl, model } = fixture(t, { readFaults: () => codes });
    ctl.start();
    await settle();
    model.page = pages(model).indexOf('errors5');
    codes = faults;
    for (let i = 0; i < 30; i++) {
        assert.equal(pages(model)[model.page], 'errors5');
        ctl.onSpeed(speed(0));
        t.mock.timers.tick(1000);
        await settle();
    }
    assert.equal(pages(model)[model.page], 'errors0');
    assert.equal(model.result.faults.length, 3);
    assert.equal(model.rows[0].faults, 6);
    ctl.shutdown();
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
    assert.deepEqual(Object.keys(model.rows[0]).sort(), ['angle', 'counters', 'faults', 'index', 'time']);
    assert.equal(model.rows[0].index, '0F25A2');
    assert.equal(model.rows[0].faults, 3);
    await restored.ctl.run('both');
    assert.deepEqual(restored.model.result.baseline, model.rows[0]);
    assert.deepEqual(restored.model.result.faults, []);
    assert.equal(restored.model.rows[0].faults, 0);
});

test('legacy history belongs only to 0F25A2 and a change of index breaks comparison', async t => {
    const dir = directory(t);
    const legacy = {
        time: 10000, angle: 12, faults: 0,
        counters: [0, 1].map(() => ({ open: [1, 1, 1], closed: [1, 1, 1] })),
    };
    fs.writeFileSync(path.join(dir, 'grille-v1.json'), JSON.stringify([legacy]));
    const book = history(dir);
    assert.deepEqual(book.previous('0F25A2'), legacy);
    assert.equal(book.previous('0F26B4'), null);
    const original = fixture(t, { dir });
    await original.ctl.run('both');
    const { result } = original.model;
    assert.deepEqual(result.baseline, legacy);
    assert.equal(compare(result, legacy)[0].open, result.counters[0].open.reduce((a, b) => a + b) - 3);

    const other = fixture(t, {
        dir, read: did => did === 0xF150 ? Buffer.from('62F1500F26B4', 'hex') : demoRead(did),
    });
    await other.ctl.run('both');
    assert.equal(other.model.result.baseline, null);
    const [newest, previous] = history(dir).list();
    assert.equal(newest.index, '0F26B4');
    assert.equal(previous.index, '0F25A2');
    const incomparable = [{ open: null, closed: null }, { open: null, closed: null }];
    assert.deepEqual(compare(newest, previous), incomparable);
    assert.deepEqual(compare(newest, legacy), incomparable);
    await other.ctl.run('both');
    assert.deepEqual(other.model.result.baseline, newest);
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
    fs.writeFileSync(file, JSON.stringify([
        null, { ...entry, counters: [] }, entry, { ...entry, faults: -1 },
        { ...entry, index: null }, { ...entry, index: '01' }, { ...entry, index: '0F25XZ' },
    ]));
    assert.deepEqual(history(dir).list(), [entry]);
});

test('a write failure leaves the result visible and the previous baseline intact', async t => {
    const { ctl, model, dir } = fixture(t);
    await ctl.run('both');
    const rows = history(dir).list();
    fs.mkdirSync(path.join(dir, 'grille-v1.json.tmp'));
    await ctl.run('both');
    assert.equal(model.state, 'done');
    assert.equal(model.result.count, 24);
    assert.match(model.message, /истори/);
    assert.deepEqual(model.rows, rows);
    assert.deepEqual(history(dir).list(), rows);
});

test('open share divides the open delta by both deltas and skips incomplete or empty intervals', () => {
    assert.equal(openShare({ open: 1, closed: 2 }), 33.3);
    assert.equal(openShare({ open: 2, closed: 1 }), 66.7);
    assert.equal(openShare({ open: 0, closed: 7 }), 0);
    assert.equal(openShare({ open: 7, closed: 0 }), 100);
    assert.equal(openShare({ open: 0, closed: 0 }), null);
    assert.equal(openShare({ open: null, closed: 7 }), null);
    assert.equal(openShare({ open: 7, closed: null }), null);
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
    assert.deepEqual(pages(model), ['summary', 'drives', 'counts', 'errors0', 'errors5', 'raw', 'log']);
    await ctl.run('both');
    const sequence = ['summary', 'drives', 'counts', 'errors0', 'errors5', 'raw', 'log', 'older'];
    assert.deepEqual(pages(model), sequence);
    for (const page of sequence) {
        assert.equal(pages(model)[model.page], page);
        ctl.next();
    }
    assert.equal(model.page, 0);
    ctl.next();
    await ctl.run('both');
    assert.equal(model.page, 0);
    assert.deepEqual(pages(model), sequence);
});
