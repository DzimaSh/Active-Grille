'use strict';

const { Diag, replyTo } = require('./kit/diag');
const { fields } = require('./diagnostics');
const { routineId } = require('./routine');
const DID = [0xF150, 0x4807].concat(fields().map(p => p[0]));
const DME = 0x12;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Only the two argument-free stock checks. No generic UDS, overrides or session changes.
function allowed(msg) {
    if (!msg || msg.targetAddress !== DME || msg.sourceAddress !== 0xF2 ||
        msg.subroutineID !== 0 || !Buffer.isBuffer(msg.udsData) ||
        msg.udsDataLength !== msg.udsData.length) return false;
    const data = msg.udsData;
    if (msg.serviceID === 0x31) {
        return data.length === 3 && [1,2,3].indexOf(data[0]) >= 0 &&
            [routineId('upper'),routineId('lower')].indexOf(data.readUInt16BE(1)) >= 0;
    }
    if (data.length !== 2) return false;
    const value = data.readUInt16BE(0);
    return (msg.serviceID === 0x22 && DID.indexOf(value) !== -1) ||
        (msg.serviceID === 0x19 && value === 0x02FF);
}

function link(signals, log, permit) {
    const limited = Object.create(signals);
    let pending = null;
    limited.call = (proxy, name, msg, timeout) => {
        // Check the actual bytes and live permission after every async wait.
        const p = pending;
        if (!p || name !== 'sendTasuRequest' || !allowed(msg) || msg.serviceID !== p.service ||
            !msg.udsData.equals(Buffer.from(p.data)) || !permit(p.kind,p.op)) {
            throw new Error('request blocked');
        }
        pending = null;
        return signals.call(proxy, name, msg, timeout, () => {
            if (!permit(p.kind,p.op)) throw new Error('cancelled');
            if (p.sent) p.sent();
        });
    };
    const transport = new Diag(limited, log);
    transport.quiet = true;
    let ready;
    let next = 0;
    async function request(service, field, kind, op, sent) {
        if (service === 0x22 && DID.indexOf(field) < 0) throw new Error('unsupported field');
        if (!ready) ready = transport.init();
        await ready;
        if (!transport.p) { ready = null; throw new Error('no TASU'); }
        const wait = next - Date.now();
        if (wait > 0) await pause(Math.min(wait, 1000));
        if (!permit(kind,op)) throw new Error('cancelled');
        const data = [field >>> 8, field & 255];
        if (service === 0x31) data.unshift(op);
        const matches = replyTo(service, data);
        // All TASU clients see replies. Ignore even a matching echo while
        // our own request is still in the native queue.
        let dispatched = false;
        const accepts = uds => dispatched && matches(uds) && (uds[0] !== 0x59 || uds[1] === 0x02);
        pending = { service, data, kind, op, sent() {
            dispatched = true;
            if (sent) sent();
        }};
        try {
            const reply = await transport.physical(DME, service, data, 1200, accepts,
                { maxRetries: 0, callTimeoutMs: 2000, hardTimeoutMs: 2700, pendingTimeoutMs: 1500 });
            if (service !== 0x31 && reply && reply[0] === 0x7F && reply[2] === 0x21) throw new Error('busy');
            return reply;
        } finally {
            pending = null;
            next = Date.now() + 85;
        }
    }
    return Object.freeze({
        read: did => request(0x22, did),
        readFaults: () => request(0x19, 0x02FF),
        routine(kind, op, sent) {
            const id = routineId(kind);
            if (!id || [1,2,3].indexOf(op) < 0) throw new Error('unsupported routine');
            return request(0x31, id, kind, op, sent);
        },
    });
}
module.exports = { link, allowed };
