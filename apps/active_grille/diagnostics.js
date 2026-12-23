'use strict';
const { compare } = require('./history');

// G_MOTOR, address 12 only. See docs/technical.md for the assignment table.
// Never match a prefix: adjacent indexes can belong to a different SGBD.
const INDEXES = [
    '0F2422', '0F2424', '0F2426', '0F2427', '0F2428', '0F2429', '0F242A',
    '0F242C', '0F242E', '0F2460', '0F25A0', '0F25A2', '0F26B4', '0F26B8',
    '0F26BC', '0F26E0', '0F26E4', '0F26E8', '0F2930',
];

// DME8FF_R SG_FUNKTIONEN: DID and payload bytes. Keep all six counters
// per shutter together and in the same order across both polling cycles.
const PROFILE = [
    ...Array.from({ length: 12 }, (_, i) => [0x5427 + i, 4]),
    [0x4AD2, 1], [0x4AD3, 1], [0x4AD0, 1], [0x4AD1, 2],
    [0x58D3, 2], [0x58D2, 2], [0x4ACD, 2], [0x4ACC, 2],
    [0x59F9, 1], [0x4AD4, 1], [0x6413, 2], [0x6414, 2],
];
const MAX_READS = 1 + PROFILE.length; // F150 and each field once

function fields(mode) {
    if (mode === 'monitor') return PROFILE.filter(p => [0x4AD1,0x59F9,0x4AD4].indexOf(p[0]) < 0);
    if (mode === 'test') return PROFILE.filter(p => p[0] === 0x6413 || p[0] === 0x6414);
    return PROFILE;
}
function key(did) { return did.toString(16).toUpperCase(); }
function byte(n) { return ('0' + key(n)).slice(-2); }

function rejection(reply, service) {
    if (reply == null) return { reason: 'noReply' };
    if (!Array.isArray(reply) && !(reply instanceof Uint8Array)) return { reason: 'invalid' };
    if (reply.length === 3 && reply[0] === 0x7F && reply[1] === service &&
        Number.isInteger(reply[2]) && reply[2] >= 0 && reply[2] <= 255) {
        return { reason: 'negative', code: byte(reply[2]) };
    }
    return { reason: 'invalid' };
}

function parse(reply, did, size) {
    if ((!Array.isArray(reply) && !(reply instanceof Uint8Array)) || reply[0] !== 0x62 ||
        reply[1] !== (did >> 8) || reply[2] !== (did & 255)) {
        return rejection(reply, 0x22);
    }
    if (reply.length !== size + 3) {
        return { reason: 'length', received: reply.length - 3, expected: size };
    }
    let hex = '';
    for (let i = 3; i < reply.length; i++) {
        const n = reply[i];
        if (!Number.isInteger(n) || n < 0 || n > 255) return { reason: 'invalid' };
        hex += byte(n);
    }
    return { hex };
}

function counters(values, base) {
    const at = offset => values[base + offset] === undefined ? null : values[base + offset];
    return { open: [at(1), at(2), at(4)], closed: [at(0), at(3), at(5)] };
}

// Only adjacent samples from this session are passed here. Journal entries
// do not carry the live profile check and must never establish a position.
function comparePositions(now, prev) {
    if (!now || !prev || !now.supported || !prev.supported || now.index !== prev.index ||
        !Array.isArray(now.counters) || !Array.isArray(prev.counters) ||
        INDEXES.indexOf(now.index) < 0 || !Number.isFinite(now.time) || !Number.isFinite(prev.time) ||
        now.time < prev.time || now.time - prev.time > 6000) return [null, null];
    // Both directions must be complete and monotonic in every speed band.
    // A speed transition can increase more than one counter in a direction.
    return compare(now, prev).map(({ open, closed }) => {
        if (open === null || closed === null) return null;
        if (open > 0) return closed > 0 ? 'mixed' : 'open';
        return closed > 0 ? 'closed' : null;
    });
}

function degrees(value) {
    return value !== undefined && value * 0.5 <= 360 ? value * 0.5 : null;
}

function interpret(values, raw, missing, max) {
    const upper = { state: 'unknown', issues: [] };
    const lower = { state: 'unknown', issues: [] };
    const issues = [];
    const top = values[0x4AD2], bottom = values[0x4AD3];
    const lin = top === undefined ? null : Boolean(top & 1);
    const pkks = bottom === undefined ? null : Boolean(bottom & 1);
    if (lin) {
        upper.state = ['unknown', 'closed', 'open', 'conflict'][(top >> 1) & 3];
        if (!(top & 8)) upper.issues.push('Питание привода вне нормы');
    }
    const general = values[0x4AD0];
    if (general & 1) issues.push('Ошибка системы жалюзи');
    if (general & 2) upper.issues.push('Блокировка');
    if (general & 4) upper.issues.push('Обледенение');
    if (pkks) {
        if (bottom & 2) lower.issues.push('Электрическая ошибка PKKS');
        if (bottom & 4) lower.issues.push('Блокировка PKKS');
    }
    const supported = INDEXES.indexOf(raw.F150) >= 0;
    const value = did => values[did] === undefined ? null : values[did];
    return {
        supported, index: supported ? raw.F150 : null,
        count: Object.keys(values).length, max,
        angle: degrees(values[0x58D3]), target: degrees(values[0x58D2]),
        steps: value(0x4ACD), targetSteps: value(0x4ACC),
        lin, pkks,
        version: raw['4AD4'] ? { hardware: raw['4AD4'][0], software: raw['4AD4'][1] } : null,
        // RadSht_stDiagBntAirVlv bit 7 and ASG_AKKS_1/2 are outputs only.
        // Never feed these, the step count or the general code 59F9 into end stops.
        command: pkks ? (bottom & 128 ? 'requestOpen' : 'requestClose') : null,
        outputs: [value(0x6413), value(0x6414)],
        upper, lower, issues, observed:[null, null],
        counters: [counters(values, 0x5427), counters(values, 0x542D)],
        raw, missing,
    };
}

// One cycle supplies one sample. The controller owns the previous sample
// and discards it whenever monitoring is interrupted.
async function scan(read, isCancelled, mode = 'both', expectedIndex = null) {
    const values = {}, raw = {}, missing = {};
    const plan = fields(mode);
    function checkCancelled() {
        if (isCancelled && isCancelled()) throw new Error('cancelled');
    }
    async function readField(did, size) {
        checkCancelled();
        try {
            return parse(await read(did), did, size);
        } finally {
            checkCancelled();
        }
    }
    for (const [did, size] of [[0xF150, 3]].concat(plan)) {
        const parsed = await readField(did, size);
        if (parsed.reason) missing[key(did)] = parsed;
        else raw[key(did)] = parsed.hex;
        if (did === 0xF150) {
            if (INDEXES.indexOf(parsed.hex) < 0 || (expectedIndex && parsed.hex !== expectedIndex)) break;
        } else if (parsed.hex) {
            values[did] = parseInt(parsed.hex, 16);
        }
    }
    return interpret(values, raw, missing, plan.length);
}

// Synthetic sample used only by the preview and tests.
async function demoRead(did) {
    const sample = {
        0xF150: [0x0F, 0x25, 0xA2],
        0x4AD2: [0x0D], 0x4AD3: [0x81], 0x4AD0: [0], 0x4AD1: [0, 0],
        0x58D3: [0, 160], 0x58D2: [0, 160],
        0x4ACD: [1, 64], 0x4ACC: [1, 64], 0x59F9: [1],
        0x4AD4: [0xA3], 0x6413: [1, 64], 0x6414: [0, 160],
    };
    if (Number.isInteger(did) && did >= 0x5427 && did <= 0x5432) {
        return [0x62, 0x54, did & 0xFF, 0, 0, 1, 20 + did - 0x5427];
    }
    if (!Number.isInteger(did) || !sample[did]) return null;
    return [0x62, did >> 8, did & 0xFF].concat(sample[did]);
}

module.exports = { fields, scan, demoRead, rejection, parse, comparePositions, MAX_READS };
