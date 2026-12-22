'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { scan, demoRead } = require('../apps/active_grille/diagnostics');

const INDEX = [0x62, 0xF1, 0x50, 0x0F, 0x25, 0xA2];
const DIDS = [
    0xF150, 0x4AD2, 0x4AD3, 0x4AD0, 0x4AD1,
    0x58D3, 0x58D2, 0x4ACD, 0x4ACC, 0x59F9,
    0x5427, 0x5428, 0x5429, 0x542A, 0x542B, 0x542C,
    0x542D, 0x542E, 0x542F, 0x5430, 0x5431, 0x5432,
];

function fromBytes(data) {
    return scan(async did => {
        if (did === 0xF150) return INDEX;
        if (!(did in data)) return null;
        return [0x62, did >> 8, did & 255].concat(data[did]);
    });
}

test('only the exact diagnostic index permits further reads', async () => {
    const invalid = [
        null, undefined, [], '62F1500F25A2', [0x7F, 0x22, 0x31],
        [0x62, 0xF1, 0x50, 0x0F, 0x25, 0xA3],
        [0x62, 0xF1, 0x51, 0x0F, 0x25, 0xA2],
        [0x22, 0xF1, 0x50, 0x0F, 0x25, 0xA2],
        INDEX.slice(0, -1), INDEX.concat(0),
    ];
    for (const reply of invalid) {
        const calls = [];
        const result = await scan(async did => {
            calls.push(did);
            return reply;
        });
        assert.deepEqual(calls, [0xF150]);
        assert.equal(result.supported, false);
        assert.equal(result.index, null);
        assert.equal(result.count, 0);
        assert.equal(result.angle, null);
        assert.equal(result.upper.state, 'unknown');
        assert.equal(result.lower.state, 'unknown');
    }
});

test('preview reads exactly the diagnostic allowlist, once each, in series', async () => {
    const calls = [];
    let active = false;
    const result = await scan(async did => {
        assert.equal(active, false);
        active = true;
        calls.push(did);
        const frame = Buffer.from(await demoRead(did));
        active = false;
        return frame;
    });
    assert.deepEqual(calls, DIDS);
    assert.equal(result.supported, true);
    assert.equal(result.index, '0F25A2');
    assert.equal(result.count, 21);
    assert.equal(result.upper.state, 'open');
    assert.equal(result.lower.state, 'unknown');
    assert.equal(result.raw.F150, result.index);
    assert.equal(result.raw['4AD2'], '0D');
    assert.equal(await demoRead(0xFFFF), null);
});

test('missing, negative, malformed and misaddressed replies cannot produce data', async () => {
    const replies = {
        0xF150: INDEX,
        0x4AD2: [0x62, 0x4A, 0xD3, 13],
        0x4AD3: [0x7F, 0x22, 0x31],
        0x4AD0: [0x62, 0x4A, 0xD0, 1, 2],
        0x4AD1: [0x62, 0x4A, 0xD1, 0],
        0x4ACC: [0x62, 0x4A, 0xCC, 0, '1'],
        0x4ACD: [0x62, 0x4A, 0xCD, -1, 0],
        0x58D3: [0x62, 0x58, 0xD3, 0, 256],
        0x58D2: [0x62, 0x58, 0xD2, 0, 1.1],
        0x5427: [0x62, 0x54, 0x27, 0, 1],
        0x5432: new Uint8Array([0x62, 0x54, 0x32, 0, 0, 0, 2]),
    };
    const result = await scan(async did => replies[did]);
    assert.equal(result.count, 1);
    assert.deepEqual(result.raw, { F150: '0F25A2', '5432': '00000002' });
    assert.equal(result.target, null);
    assert.equal(result.angle, null);
    assert.equal(result.upper.state, 'unknown');
    assert.equal(result.lower.state, 'unknown');
    assert.deepEqual(result.counters[1].closed, [null, null, 2]);
});

test('top flags require AKKS-LIN and distinguish ambiguous states', async () => {
    const examples = [
        [0, 'unknown'], [0x0C, 'unknown'], [0x09, 'unknown'],
        [0x0B, 'closed'], [0x0D, 'open'], [0x0F, 'conflict'],
    ];
    for (const [status, state] of examples) {
        const result = await fromBytes({ 0x4AD2: status });
        assert.equal(result.upper.state, state);
        assert.deepEqual(result.upper.issues, []);
    }
});

test('PKKS flags require that variant. A request never proves a position', async () => {
    for (const status of [0, 6, 0x80, 0x81, 0x86]) {
        const result = await fromBytes({ 0x4AD3: status });
        assert.deepEqual(result.lower, { state: 'unknown', issues: [] });
    }
    const result = await fromBytes({ 0x4AD3: 0x87, 0x4AD2: 1, 0x4AD0: 7 });
    assert.equal(result.lower.state, 'unknown');
    assert.deepEqual(result.lower.issues, ['Электрическая ошибка PKKS', 'Блокировка PKKS']);
    assert.deepEqual(result.upper.issues, ['Питание привода вне нормы', 'Блокировка', 'Обледенение']);
    assert.deepEqual(result.issues, ['Ошибка системы жалюзи']);
});

test('one target/actual pair in half degrees, no inferred end stops from other fields', async () => {
    const result = await fromBytes({
        0x58D2: [0, 179], 0x58D3: [0, 0],
        0x4ACD: [0x01, 0x02], 0x4ACC: [0x03, 0x04],
        0x4AD1: [0x03, 0xFF], 0x59F9: 1,
    });
    assert.equal(result.target, 89.5);
    assert.equal(result.angle, 0);
    assert.equal(result.upper.state, 'unknown');
    assert.equal(result.lower.state, 'unknown');
    assert.deepEqual(result.issues, []);
    const missing = await fromBytes({ 0x58D3: [255, 255] });
    assert.equal(missing.angle, null);
    assert.equal(missing.target, null);
    assert.equal(missing.raw['58D3'], 'FFFF');
});

test('counters use unsigned big-endian values and the nonuniform open/closed ordering', async () => {
    const data = {};
    for (let i = 0; i < 12; i++) data[0x5427 + i] = [0, 0, 0, i];
    data[0x542D] = [0x80, 0x01, 0x02, 0x03];
    const result = await fromBytes(data);
    assert.deepEqual(result.counters, [
        { open: [1, 2, 4], closed: [0, 3, 5] },
        { open: [7, 8, 10], closed: [0x80010203, 9, 11] },
    ]);
    assert.equal(result.count, 12);
});

test('a positive index alone does not imply any live data', async () => {
    const result = await fromBytes({});
    assert.equal(result.supported, true);
    assert.equal(result.count, 0);
    assert.deepEqual(result.raw, { F150: '0F25A2' });
    assert.deepEqual(result.counters[0], { open: [null, null, null], closed: [null, null, null] });
});

test('cancellation before or during any read stops immediately, even at the last DID', async () => {
    for (let limit = 0; limit <= DIDS.length; limit++) {
        const calls = [];
        await assert.rejects(scan(async did => {
            calls.push(did);
            return demoRead(did);
        }, () => calls.length >= limit), { message: 'cancelled' });
        assert.deepEqual(calls, DIDS.slice(0, limit));
    }
});

test('link errors stop polling, with cancellation taking priority', async () => {
    for (const cancel of [true, false]) {
        const calls = [];
        await assert.rejects(scan(async did => {
            calls.push(did);
            if (did === 0x4AD2) throw new Error('disconnected');
            return INDEX;
        }, () => cancel && calls.length === 2), { message: cancel ? 'cancelled' : 'disconnected' });
        assert.deepEqual(calls, DIDS.slice(0, 2));
    }
});
