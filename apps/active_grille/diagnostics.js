'use strict';

// DME8FF_R, SG_FUNKTIONEN. Each tuple contains a read DID and its data length.
// Check the diagnostic index before asking for any model-specific values.
const PROFILE = [
    [0xF150, 3],
    [0x4AD2, 1], [0x4AD3, 1], [0x4AD0, 1], [0x4AD1, 2],
    [0x58D3, 2], [0x58D2, 2], [0x4ACD, 2], [0x4ACC, 2], [0x59F9, 1],
];
for (let did = 0x5427; did <= 0x5432; did++) {
    PROFILE.push([did, 4]);
}

function payload(reply, did, size) {
    if ((!Array.isArray(reply) && !(reply instanceof Uint8Array)) ||
        reply.length !== size + 3 || reply[0] !== 0x62 ||
        reply[1] !== (did >> 8) || reply[2] !== (did & 0xFF)) {
        return null;
    }
    let hex = '';
    for (let i = 3; i < reply.length; i++) {
        const byte = reply[i];
        if (!Number.isInteger(byte) || byte < 0 || byte > 255) return null;
        hex += (byte < 16 ? '0' : '') + byte.toString(16);
    }
    return hex.toUpperCase();
}

// Channel numbers do not establish which physical row has moved.
// Counters are grouped by standstill, low speed and elevated speed.
function counters(values, base) {
    const at = offset => values[base + offset] === undefined ? null : values[base + offset];
    return { open: [at(1), at(2), at(4)], closed: [at(0), at(3), at(5)] };
}

function degrees(value) {
    // Keep implausible readings in raw only. No calibrated endpoints are assumed.
    return value !== undefined && value * 0.5 <= 360 ? value * 0.5 : null;
}

function interpret(values, raw) {
    const upper = { state: 'unknown', issues: [] };
    const lower = { state: 'unknown', issues: [] };
    const issues = [];

    // RadSht_stDiagAbvAirVlv has independent closed/open flags on AKKS-LIN.
    const top = values[0x4AD2];
    if (top & 1) {
        upper.state = ['unknown', 'closed', 'open', 'conflict'][(top >> 1) & 3];
        if (!(top & 8)) upper.issues.push('Питание привода вне нормы');
    }
    const general = values[0x4AD0];
    if (general & 1) issues.push('Ошибка системы жалюзи');
    if (general & 2) upper.issues.push('Блокировка');
    if (general & 4) upper.issues.push('Обледенение');

    // RadSht_stDiagBntAirVlv describes PKKS only. Bit 7 is a request,
    // not position feedback. Other lower shutter variants can report zero.
    const bottom = values[0x4AD3];
    if (bottom & 1) {
        if (bottom & 2) lower.issues.push('Электрическая ошибка PKKS');
        if (bottom & 4) lower.issues.push('Блокировка PKKS');
    }

    // 4AD1 indicates completion of diagnostics, 59F9 has no documented enum.
    // Keep both and the unscaled step counts in raw for comparison.
    const supported = raw.F150 === '0F25A2';
    return {
        supported,
        index: supported ? raw.F150 : null,
        count: Object.keys(values).length,
        angle: degrees(values[0x58D3]),
        target: degrees(values[0x58D2]),
        upper,
        lower,
        issues,
        counters: [counters(values, 0x5427), counters(values, 0x542D)],
        raw,
    };
}

// read(did) supplies the full positive response, or null for an unavailable DID.
// Transport failures abort the scan. Never retry a rejected or missing field.
async function scan(read, isCancelled) {
    const values = {};
    const raw = {};
    function checkCancelled() {
        if (isCancelled && isCancelled()) throw new Error('cancelled');
    }
    checkCancelled();
    for (const [did, size] of PROFILE) {
        let reply;
        try {
            reply = await read(did);
        } finally {
            checkCancelled();
        }
        const hex = payload(reply, did, size);
        if (hex !== null) raw[did.toString(16).toUpperCase()] = hex;
        if (did === 0xF150) {
            if (hex !== '0F25A2') break;
        } else if (hex !== null) {
            values[did] = parseInt(hex, 16);
        }
    }
    return interpret(values, raw);
}

// Synthetic sample for an explicitly selected preview. No vehicle I/O.
async function demoRead(did) {
    const sample = {
        0xF150: [0x0F, 0x25, 0xA2],
        0x4AD2: [0x0D], 0x4AD3: [0], 0x4AD0: [0], 0x4AD1: [0, 0],
        0x58D3: [0, 160], 0x58D2: [0, 160],
        0x4ACD: [1, 64], 0x4ACC: [1, 64], 0x59F9: [1],
    };
    if (Number.isInteger(did) && did >= 0x5427 && did <= 0x5432) {
        return [0x62, 0x54, did & 0xFF, 0, 0, 1, 20 + did - 0x5427];
    }
    if (!Number.isInteger(did) || !sample[did]) return null;
    return [0x62, did >> 8, did & 0xFF].concat(sample[did]);
}

module.exports = { scan, demoRead };
