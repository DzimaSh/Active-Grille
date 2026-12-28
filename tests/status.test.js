'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: settle } = require('node:timers/promises');
const { INDEX, TOP, BOTTOM, SYSTEM, FAULTS, request, decode, supported } = require('../src/diagnostics/protocol');
const { initial, monitor, observation } = require('../src/diagnostics/monitor');
const { status } = require('../src/model/status');

test('only status identifiers and fault reads can reach the engine ECU', () => {
    for (const id of [INDEX, TOP, BOTTOM, SYSTEM, 0x5427, 0x5432, FAULTS]) {
        const msg = request(id);
        assert.equal(msg.targetAddress, 0x12);
        assert.equal(msg.serviceID, id === FAULTS ? 0x19 : 0x22);
        assert.equal(msg.udsData.readUInt16BE(), id === FAULTS ? 0x02FF : id);
    }
    for (const id of [0x5426, 0x5433, 0xF109, 0xF10A, 0x6014, '0x4AD2', null]) {
        assert.throws(() => request(id), /denied/);
    }
    assert.equal(decode(INDEX, Buffer.from('62f1500f25a2', 'hex')), '0F25A2');
    assert.ok(supported('0F25A2'));
    assert.ok(!supported('0F25A3'));
    assert.throws(() => decode(TOP, Buffer.from('624ad30d', 'hex')), /invalid/);
    assert.throws(() => decode(TOP, Buffer.from('624ad20000', 'hex')), /length/);
    assert.throws(() => decode(TOP, Buffer.from('7f2231', 'hex')), /negative 31/);
});

test('active grille faults are deduplicated and scoped, unknown and stored-only codes excluded', () => {
    const read = hex => decode(FAULTS, Buffer.from(hex, 'hex'));
    assert.deepEqual(read('5902ff1382060113820601138201011382050113820208ffffff01'),
        { upper: ['138201'], lower: ['138206'], system: ['138205'] });
    assert.deepEqual(read('590201'), { upper: [], lower: [], system: [] });
    assert.throws(() => read('5902fe'), /noMask/);
    assert.throws(() => read('5902ff13'), /noMask/);
});

test('limit switches beat estimates and a lower command is never confirmation', () => {
    const data = initial();
    data.status = 'connected';
    data.fields[TOP] = { at: 8000, value: decode(TOP, Buffer.from('624ad20d', 'hex')) };
    data.fields[BOTTOM] = { at: 8000, value: decode(BOTTOM, Buffer.from('624ad301', 'hex')) };
    data.fields[FAULTS] = { at: 8000, value: decode(FAULTS, Buffer.from('5902ff13820601', 'hex')) };
    data.counters = [{ end: 8100, position: 'closed' }, null];
    const model = status(data, 9000);
    assert.equal(model.upper.state, 'open');
    assert.equal(model.upper.hint, 'limit');
    assert.equal(model.lower.state, 'unknown');
    assert.equal(model.lower.hint, 'closeCommand');
    data.fields[TOP].value = 15;
    assert.equal(status(data, 9000).upper.state, 'conflict');
    data.fields[TOP].value = 0;
    assert.equal(status(data, 9000).upper.estimated, true);
    assert.equal(status(data, 16000).upper.state, 'unknown');
    assert.equal(status(data, 16000).total, 1);
    assert.equal(status(data, 60000).total, null);
});

test('partial, reset, saturated and slow counter samples cannot confirm a position', () => {
    const values = [2, 2, 2, 2, 2, 2];
    const prev = observation(null, values, 0, 900);
    const check = (v, end = 4000) => observation(prev, v, 3000, end);
    assert.equal(check(values).position, null);
    assert.equal(check([1, 3, 2, 2, 2, 2]).position, null);
    assert.equal(check([3, 3, 2, 2, 2, 2]).position, 'mixed');
    assert.equal(check([3, 2, 2, 2, 2, 2]).position, 'closed');
    assert.equal(check([2, 3, 2, 2, 2, 2]).position, 'open');
    assert.equal(check([3, 3]), null);
    assert.equal(check([2, 0xFFFFFFFF, 2, 2, 2, 2]), null);
    assert.equal(check(values, 6001), null);
    assert.equal(observation(prev, [3, 2, 2, 2, 2, 2], 5500, 6200).position, null);
});

test('50 ms replies + 85 ms gaps yield a lower estimate even after a fault read refusal', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let time = 0, snapshot, count = 0;
    const calls = [];
    const show = monitor(async id => {
        time += 135;
        calls.push(id);
        if (id === INDEX) return '0F25A2';
        if (id === TOP) return 13;
        if (id === FAULTS) throw new Error('refused');
        if (id === 0x542E) return count++;
        return 0;
    }, s => { snapshot = s; }, () => time);
    show(true);
    await settle();
    assert.deepEqual(calls.slice(0, 5), [INDEX, TOP, BOTTOM, SYSTEM, FAULTS]);
    assert.equal(status(snapshot, time).upper.state, 'open');
    assert.equal(status(snapshot, time).total, null);
    for (let i = 0; i < 2; i++) {
        time += 350;
        t.mock.timers.tick(350);
        await settle();
    }
    assert.equal(status(snapshot, time).lower.state, 'open');
    assert.equal(status(snapshot, time).lower.estimated, true);
    show(false);
});

test('an index timeout recovers, an unsupported index stops further reads', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let count = 0, snapshot;
    const show = monitor(async id => {
        assert.equal(id, INDEX);
        if (!count++) throw new Error('timeout');
        return '0F25A3';
    }, s => { snapshot = s; });
    show(true);
    await settle();
    assert.equal(status(snapshot, Date.now()).message, 'timeout');
    t.mock.timers.tick(4000);
    await settle();
    assert.equal(snapshot.status, 'unsupported');
    assert.equal(snapshot.index, '0F25A3');
    t.mock.timers.tick(60000);
    await settle();
    assert.equal(count, 2);
    show(false);
});

test('late replies are discarded and the profile is checked again after reopening', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let snapshot, release;
    const calls = [];
    const show = monitor(async id => {
        calls.push(id);
        if (id === INDEX) return calls.length === 1 ? '0F25A2' : 'ABCDEF';
        return new Promise(resolve => { release = resolve; });
    }, s => { snapshot = s; });
    show(true);
    await settle();
    show(false);
    show(true);
    release(13);
    await settle();
    t.mock.timers.tick(0);
    await settle();
    assert.deepEqual(calls, [INDEX, TOP, INDEX]);
    assert.equal(snapshot.fields[TOP], undefined);
    assert.equal(snapshot.status, 'unsupported');
    show(false);
});
