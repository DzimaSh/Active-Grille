'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { decode } = require('../apps/active_grille/faults');

function frame(mask, ...records) {
    const bytes = [0x59, 0x02, mask];
    for (const [id, status] of records) {
        bytes.push(id >> 16, (id >> 8) & 255, id & 255, status);
    }
    return bytes;
}

test('invalid headers, lengths and non-bytes reject the entire response', () => {
    const good = frame(0xFF, [0x138204, 1]);
    for (const bad of [
        null, undefined, '5902FF', {}, [], [0x59, 0x02], [0x7F, 0x19, 0x31],
        [0x59, 0x01, 0xFF], [0x59, 0x02, 256], good.slice(0, -1), good.concat(0),
        good.concat(-1, 0, 0, 1), good.concat(0, 0.1, 0, 1),
        good.concat(0, 0, '0', 1), good.concat(0, 0, 0, NaN),
    ]) assert.equal(decode(bad), null);
    assert.deepEqual(decode(frame(0xFF)), []);
});

test('only grille records are retained, even among neighboring exhaust DTCs', () => {
    const data = Buffer.from(frame(0xFF, [0x138101, 1], [0x138204, 0xAF],
        [0x138A01, 1], [0x21B044, 0x28], [0xCD8D24, 4], [0xFFFFFF, 1]));
    const copy = Buffer.from(data);
    assert.deepEqual(decode(data), [
        { code: '138204', section: 'lower', active: true, label: 'Отклонение положения', status: 'активна' },
        { code: '21B044', section: 'upper', active: false, label: 'Обледенение', status: 'сохранена' },
        { code: 'CD8D24', section: 'system', active: false, label: 'Нет связи по LIN', status: 'ожидает подтверждения' },
    ]);
    assert.deepEqual(data, copy);
});

test('only supported flags count, readiness and an indicator request are insufficient', () => {
    for (const flags of [0, 0x10, 0x40, 0x50, 0x80, 0xD0]) {
        assert.deepEqual(decode(frame(0xFF, [0x138204, flags])), []);
        assert.deepEqual(decode(frame(flags, [0x138204, 0xFF])), []);
    }
    for (const [mask, status] of [
        [1, 'активна'], [2, 'была в этом цикле'], [4, 'ожидает подтверждения'],
        [8, 'сохранена'], [0x20, 'была после сброса'], [0xFE, 'была в этом цикле'],
    ]) {
        const [record] = decode(new Uint8Array(frame(mask, [0x138207, 0xFF])));
        assert.equal(record.active, mask === 1);
        assert.equal(record.status, status);
    }
    assert.deepEqual(decode(frame(0x08, [0x138207, 1])), []);
});

test('duplicate records never hide an active status or carry into another scan', () => {
    const codes = decode(frame(0xFF, [0x21B042, 0x08], [0x21B042, 1], [0x21B042, 4]));
    assert.equal(codes.length, 1);
    assert.equal(codes[0].active, true);
    assert.equal(codes[0].section, 'lower');
    assert.deepEqual(decode(frame(0xFF)), []);
});

test('the 113 explicitly documented codes are covered, without filling gaps', () => {
    const ids = [
        0x138301, 0x138302, 0x138401, 0x138402, 0x138501, 0x138601, 0x138701,
        0x138802, 0x138803, 0x138901, 0x138902, 0x138904, 0x138B01, 0x138B02, 0x138B04,
        0x32B400, 0x32B700, 0x32B800, 0xCD8D10, 0xCD8D24, 0xCD9013, 0xCD9014, 0xCD9203, 0xCD9204,
    ];
    for (let id = 0x138201; id <= 0x13822E; id++) ids.push(id);
    for (let id = 0x21B02A; id <= 0x21B057; id++) {
        if (![0x21B031, 0x21B037, 0x21B039].includes(id)) ids.push(id);
    }
    const unrelated = [0x138200, 0x13822F, 0x138801, 0x138903, 0x138B03,
        0x21B031, 0x21B037, 0x21B039, 0x32B500, 0xCD9205];
    const codes = decode(frame(0xFF, ...ids.concat(unrelated).map(id => [id, 1])));
    assert.equal(codes.length, 113);
    assert.deepEqual(codes.map(record => parseInt(record.code, 16)), ids);
    const sections = { upper: 0, lower: 0, system: 0 };
    for (const record of codes) {
        sections[record.section]++;
        assert.match(record.label, /[А-Яа-я]/);
        assert.match(record.code, /^[0-9A-F]{6}$/);
    }
    assert.deepEqual(sections, { upper: 36, lower: 44, system: 33 });
});
