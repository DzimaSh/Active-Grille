'use strict';

// Only the data identifiers used by the status page, on the engine ECU.
const INDEX = 0xF150, TOP = 0x4AD2, BOTTOM = 0x4AD3, SYSTEM = 0x4AD0;
const FAULTS = 'faults';
const profiles = new Set([
    '0F2422', '0F2424', '0F2426', '0F2427', '0F2428', '0F2429', '0F242A',
    '0F242C', '0F242E', '0F2460', '0F25A0', '0F25A2', '0F26B4', '0F26B8',
    '0F26BC', '0F26E0', '0F26E4', '0F26E8', '0F2930',
]);
const codes = require('./codes.json');
const section = new Map();
Object.keys(codes).forEach(key => codes[key].forEach(code => section.set(code, key)));

function size(id) {
    if (id === INDEX) return 3;
    if ([TOP, BOTTOM, SYSTEM].includes(id)) return 1;
    if (Number.isInteger(id) && id >= 0x5427 && id <= 0x5432) return 4;
    throw new Error('denied');
}

function request(id) {
    if (id !== FAULTS) size(id);
    return {
        sourceAddress: 0xF2, targetAddress: 0x12, serviceID: id === FAULTS ? 0x19 : 0x22,
        subroutineID: 0, deadlockTime: 0, udsDataLength: 2,
        udsData: id === FAULTS ? Buffer.from([2, 255]) : Buffer.from([id >> 8, id & 255]),
    };
}

function matches(id, bytes) {
    const service = id === FAULTS ? 0x19 : 0x22;
    if (bytes[0] === 0x7F) return bytes[1] === service;
    if (bytes[0] !== service + 0x40) return false;
    return id === FAULTS ? bytes[1] === 2 : bytes[1] === (id >> 8) && bytes[2] === (id & 255);
}

function decode(id, bytes) {
    if (!Buffer.isBuffer(bytes) || !matches(id, bytes) || bytes.length < 3) throw new Error('invalid');
    if (bytes[0] === 0x7F) throw new Error('negative ' + bytes.slice(2, 3).toString('hex').toUpperCase());
    if (id !== FAULTS) {
        if (bytes.length !== size(id) + 3) throw new Error('length');
        if (id === INDEX) return bytes.slice(3).toString('hex').toUpperCase();
        return bytes.readUIntBE(3, size(id));
    }
    if ((bytes.length - 3) % 4 || !(bytes[2] & 1)) throw new Error('noMask');
    const active = { upper: [], lower: [], system: [] };
    for (let i = 3; i < bytes.length; i += 4) {
        const code = bytes.slice(i, i + 3).toString('hex').toUpperCase();
        const key = section.get(code);
        if (key && (bytes[i + 3] & 1) && !active[key].includes(code)) active[key].push(code);
    }
    return active;
}

module.exports = { INDEX, TOP, BOTTOM, SYSTEM, FAULTS, request, matches, decode, supported: i => profiles.has(i) };
