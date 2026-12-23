'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { scan, demoRead, comparePositions } = require('../apps/active_grille/diagnostics');
const { compare, openShare, openShareText } = require('../apps/active_grille/history');

const INDEX = [0x62, 0xF1, 0x50, 0x0F, 0x25, 0xA2];
const FAMILY = [
    '0F2422', '0F2424', '0F2426', '0F2427', '0F2428', '0F2429', '0F242A',
    '0F242C', '0F242E', '0F2460', '0F25A0', '0F25A2', '0F26B4', '0F26B8',
    '0F26BC', '0F26E0', '0F26E4', '0F26E8', '0F2930',
];
const DIDS = [
    0xF150, 0x5427, 0x5428, 0x5429, 0x542A, 0x542B, 0x542C,
    0x542D, 0x542E, 0x542F, 0x5430, 0x5431, 0x5432,
    0x4AD2, 0x4AD3, 0x4AD0, 0x4AD1,
    0x58D3, 0x58D2, 0x4ACD, 0x4ACC, 0x59F9,
    0x4AD4, 0x6413, 0x6414,
];

function fromBytes(data) {
    return scan(async did => {
        if (did === 0xF150) return INDEX;
        if (!(did in data)) return null;
        return [0x62, did >> 8, did & 255].concat(data[did]);
    });
}

test('all 19 DME8FF_R indexes allow the profile and retain their own identifier', async () => {
    assert.equal(new Set(FAMILY).size, 19);
    for (const index of FAMILY) {
        const calls = [];
        const result = await scan(did => {
            calls.push(did);
            return did === 0xF150 ? Buffer.from('62F150' + index, 'hex') : demoRead(did);
        });
        assert.deepEqual(calls, DIDS, index);
        assert.equal(result.supported, true);
        assert.equal(result.index, index);
        assert.equal(result.raw.F150, index);
        assert.equal(result.count, 24);
    }
});

test('foreign indexes, close neighbours and malformed index frames stop the scan', async () => {
    const invalid = [
        null, undefined, [], '62F1500F25A2', [0x7F, 0x22, 0x31],
        [0x62, 0xF1, 0x50, 0x0F, 0x25, 0xA3],
        [0x62, 0xF1, 0x51, 0x0F, 0x25, 0xA2],
        [0x22, 0xF1, 0x50, 0x0F, 0x25, 0xA2],
        INDEX.slice(0, -1), INDEX.concat(0),
        ...['0F2423', '0F242B', '0F25A1', '0F26B5', '0F26E1', '0F2931', '1025A2', 'FFFFFF']
            .map(index => Buffer.from('62F150' + index, 'hex')),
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

test('a refresh reads each field once in series', async () => {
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
    assert.equal(result.count, 24);
    assert.equal(result.max, 24);
    assert.deepEqual(result.missing, {});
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
        0x4AD4: [0x62, 0x4A, 0xD4, 0xA, 0xB],
        0x6413: [0x62, 0x64, 0x13, 1],
        0x6414: [0x7F, 0x19, 0x31],
        0x5427: [0x62, 0x54, 0x27, 0, 1],
        0x5432: new Uint8Array([0x62, 0x54, 0x32, 0, 0, 0, 2]),
    };
    const result = await scan(async did => replies[did]);
    assert.equal(result.count, 1);
    assert.deepEqual(result.raw, { F150: '0F25A2', '5432': '00000002' });
    assert.equal(Object.keys(result.missing).length, result.max - result.count);
    assert.deepEqual(result.missing['4AD3'], { reason: 'negative', code: '31' });
    assert.deepEqual(result.missing['4AD2'], { reason: 'invalid' });
    assert.deepEqual(result.missing['4AD4'], { reason: 'length', received: 2, expected: 1 });
    assert.deepEqual(result.missing['6413'], { reason: 'length', received: 1, expected: 2 });
    assert.deepEqual(result.missing['6414'], { reason: 'invalid' });
    assert.deepEqual(result.missing['5427'], { reason: 'length', received: 2, expected: 4 });
    assert.deepEqual(result.missing['5428'], { reason: 'noReply' });
    assert.equal(result.version, null);
    assert.equal(result.lin, null);
    assert.equal(result.pkks, null);
    assert.equal(result.steps, null);
    assert.equal(result.targetSteps, null);
    assert.deepEqual(result.outputs, [null, null]);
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
        assert.equal(result.lin, Boolean(status & 1));
        assert.equal(result.upper.state, state);
        assert.deepEqual(result.upper.issues, []);
    }
});

test('PKKS flags require that variant. A request never proves a position', async () => {
    for (const [status, command] of [
        [0, null], [6, null], [0x80, null], [0x86, null],
        [0x01, 'requestClose'], [0x81, 'requestOpen'],
    ]) {
        const result = await fromBytes({ 0x4AD3: status });
        assert.deepEqual(result.lower, { state: 'unknown', issues: [] });
        assert.equal(result.command, command);
        assert.equal(result.pkks, command !== null);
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
    assert.equal(result.steps, 0x0102);
    assert.equal(result.targetSteps, 0x0304);
    assert.equal(result.upper.state, 'unknown');
    assert.equal(result.lower.state, 'unknown');
    assert.deepEqual(result.issues, []);
    const missing = await fromBytes({ 0x58D3: [255, 255] });
    assert.equal(missing.angle, null);
    assert.equal(missing.target, null);
    assert.equal(missing.raw['58D3'], 'FFFF');
});

test('actuator revisions and independent unsigned SP18 outputs do not set end stops', async () => {
    const result = await fromBytes({ 0x4AD4: 0xB7, 0x6413: [0x80, 1], 0x6414: [0, 0] });
    assert.deepEqual(result.version, { hardware: 'B', software: '7' });
    assert.deepEqual(result.outputs, [32769, 0]);
    assert.equal(result.upper.state, 'unknown');
    assert.equal(result.lower.state, 'unknown');
    assert.equal(result.steps, null);
    assert.equal(result.targetSteps, null);
    assert.equal(result.command, null);
    const lower = await fromBytes({ 0x4AD4: 0x0F, 0x6414: [0x12, 0x34] });
    assert.deepEqual(lower.version, { hardware: '0', software: 'F' });
    assert.deepEqual(lower.outputs, [null, 0x1234]);
});

test('equal step readings survive zero angles, no AKKS-LIN flag and a missing PKKS reply', async () => {
    const result = await scan(async did => {
        if (did === 0x4AD3) return null;
        const reply = await demoRead(did);
        if ([0x4AD2, 0x58D2, 0x58D3, 0x59F9].includes(did)) reply.fill(0, 3);
        return reply;
    });
    assert.equal(result.count, 23);
    assert.equal(result.max, 24);
    assert.deepEqual(result.missing, { '4AD3': { reason: 'noReply' } });
    assert.equal(result.lin, false);
    assert.equal(result.pkks, null);
    assert.equal(result.command, null);
    assert.equal(result.angle, 0);
    assert.equal(result.target, 0);
    assert.equal(result.steps, 320);
    assert.equal(result.targetSteps, 320);
    assert.deepEqual(result.upper, { state: 'unknown', issues: [] });
    assert.deepEqual(result.lower, { state: 'unknown', issues: [] });
    assert.deepEqual(result.issues, []);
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

test('short cycles read all speed bands, both angles and command fields once', async () => {
    const calls = [];
    const sample = await scan(did => { calls.push(did); return demoRead(did); }, null, 'monitor');
    assert.deepEqual(calls, DIDS.filter(id => ![0x4AD1, 0x59F9, 0x4AD4].includes(id)));
    assert.equal(calls.length, 22);
    assert.deepEqual(sample.counters, (await scan(demoRead)).counters);
    assert.deepEqual(sample.observed, [null, null]);
    assert.deepEqual([sample.angle, sample.target], [80, 80]);
    assert.deepEqual(sample.outputs, [320, 160]);
    assert.equal(sample.steps, 320);
    assert.equal(sample.targetSteps, 320);
});

test('each of the twelve counters independently identifies its own shutter and direction', async () => {
    const previous = { ...await scan(demoRead), time:1000 };
    for (let offset = 0; offset < 12; offset++) {
        const sample = await scan(async did => {
            const reply = await demoRead(did);
            if (did === 0x5427 + offset) reply[6]++;
            return reply;
        }, null, 'monitor');
        sample.time = 2000;
        const expected = [null, null];
        expected[Math.floor(offset / 6)] = [1, 2, 4].includes(offset % 6) ? 'open' : 'closed';
        assert.deepEqual(comparePositions(sample, previous), expected);
        assert.equal(sample.upper.state, 'open');
        assert.equal(sample.lower.state, 'unknown');
    }
});

test('speed transitions can span several counters but mixed directions never name a position', async () => {
    const previous = { ...await scan(demoRead), time:1000 };
    const next = { ...await scan(demoRead), time:2000 };
    next.counters[0].closed = next.counters[0].closed.map(n => n + 1);
    next.counters[1].open[2]++;
    assert.deepEqual(comparePositions(next, previous), ['closed', 'open']);
    next.counters[0].open[1]++;
    next.counters[1].closed[0]++;
    assert.deepEqual(comparePositions(next, previous), ['mixed', 'mixed']);
});

test('missing, corrupt or saturated fields invalidate only their own channel across both samples', async () => {
    for (const bad of [null, [0x7F,0x22,0x31], [0x62,0x54,0x2C,1], [0x62,0x54,0x2C,255,255,255,255]]) {
        for (const invalidPass of [1, 2]) {
            const samples = [];
            for (const pass of [1, 2]) {
                const sample = await scan(async did => {
                    if (did === 0x542C && pass === invalidPass) return bad;
                    const reply = await demoRead(did);
                    if (pass === 2 && [0x5428, 0x5432].includes(did)) reply[6]++;
                    return reply;
                }, null, pass === 1 ? 'both' : 'monitor');
                samples.push({ ...sample, time:1000 * pass });
            }
            assert.deepEqual(comparePositions(samples[1], samples[0]), [null, 'closed']);
        }
    }
});

test('reject stale, reversed or foreign comparisons, reset and no growth', () => {
    const pair = (open, closed) => ({open:[open, 10, 10], closed:[closed, 10, 10]});
    const prev = { index:'0F25A2', supported:true, time:1000, counters:[pair(0, 0), pair(2, 1)] };
    const now = { ...prev, time:7000, counters:[pair(1, 0), pair(2, 2)] };
    assert.deepEqual(comparePositions(now, prev), ['open', 'closed']);
    assert.deepEqual(comparePositions({ ...now, time:1000 }, prev), ['open', 'closed']);
    for (const other of [null, { ...prev, time:999 }, { ...prev, time:7001 }, { ...prev, time:NaN },
        { ...prev, index:'0F2422' }, { ...prev, supported:undefined }, { ...prev, counters:null }]) {
        assert.deepEqual(comparePositions(now, other), [null, null]);
    }
    now.counters = [pair(0, 0), pair(1, 2)];
    now.counters[1].open[2] += 5; // A larger increase cannot hide the reset in the parked band.
    assert.deepEqual(comparePositions(now, prev), [null, null]);
});

test('neither a command nor an end stop fills an unknown observation', async () => {
    const first = { ...await scan(demoRead), time:1000 };
    const second = { ...await scan(demoRead), time:2000, outputs:[0,11560], targetSteps:0, command:'requestClose' };
    assert.deepEqual(comparePositions(second, first), [null,null]);
});

test('open percentages use only new samples for each channel, regardless of lifetime totals', async () => {
    function sample(increments) {
        const data = {};
        increments.forEach((inc, i) => {
            const bytes = Buffer.alloc(4);
            bytes.writeUInt32BE(500000 + i * 10000 + inc);
            data[0x5427 + i] = Array.from(bytes);
        });
        return fromBytes(data);
    }
    const first = await sample(Array(12).fill(0));
    const second = await sample([106, 0, 0, 0, 0, 0, 0, 106, 0, 0, 0, 0]);
    const changes = compare(second, first);
    assert.deepEqual(changes, [{ open: 0, closed: 106 }, { open: 106, closed: 0 }]);
    assert.deepEqual(changes.map(d => openShareText(d, 'ru')), ['0%', '100%']);
    const mixed = await sample([1, 2, 4, 8, 16, 32, 4, 2, 1, 4, 2, 1]);
    assert.deepEqual(compare(mixed, first).map(d => openShareText(d, 'ru')), ['34,9%', '35,7%']);
});

test('rounding to tenths never hides mixed samples behind exact 0% or 100% labels', () => {
    const low = { open: 1, closed: 3000 }, high = { open: 3000, closed: 1 };
    for (const lang of ['ru', 'be', 'en']) {
        assert.equal(openShareText(low, lang), lang === 'en' ? '<0.1%' : '<0,1%');
        assert.equal(openShareText(high, lang), lang === 'en' ? '>99.9%' : '>99,9%');
        assert.equal(openShareText({ open: 999, closed: 1 }, lang), lang === 'en' ? '99.9%' : '99,9%');
    }
    for (const change of [null, {}, { open: 0, closed: 0 }, { open: 3, closed: null },
        { open: -1, closed: 2 }, { open: '1', closed: 2 }, { open: 1, closed: 0.1 }]) {
        assert.equal(openShare(change), null);
        assert.equal(openShareText(change, 'ru'), '—');
    }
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
            if (calls.length === 2) throw new Error('disconnected');
            return INDEX;
        }, () => cancel && calls.length === 2), { message: cancel ? 'cancelled' : 'disconnected' });
        assert.deepEqual(calls, DIDS.slice(0, 2));
    }
});
