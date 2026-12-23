'use strict';

// Intentionally no generic request API. Filter at the final call boundary,
// including any requests that a future transport update might introduce.
const { Diag, replyTo } = require('./kit/diag');
const DID = [0xF150, 0x4AD2, 0x4AD3, 0x4AD0, 0x4AD1, 0x58D3, 0x58D2, 0x4ACD, 0x4ACC, 0x59F9, 0x4AD4, 0x6413, 0x6414];
for (let n = 0x5427; n <= 0x5432; n++) DID.push(n);
const DME = 0x12;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function allowed(msg) {
    if (!msg || msg.targetAddress !== DME || msg.sourceAddress !== 0xF2 ||
        msg.subroutineID !== 0 || msg.udsDataLength !== 2 ||
        !Buffer.isBuffer(msg.udsData) || msg.udsData.length !== 2) return false;
    const value = msg.udsData.readUInt16BE(0);
    return (msg.serviceID === 0x22 && DID.indexOf(value) !== -1) ||
        (msg.serviceID === 0x19 && value === 0x02FF);
}

function link(signals, log, permit) {
    const limited = Object.create(signals);
    limited.call = (proxy, name, msg, timeout) => {
        if (name !== 'sendTasuRequest' || !allowed(msg) || !permit()) {
            throw new Error('read blocked');
        }
        return signals.call(proxy, name, msg, timeout);
    };
    const transport = new Diag(limited, log);
    transport.quiet = true;
    let ready;
    let next = 0;
    async function request(service, field) {
        if (service === 0x22 && DID.indexOf(field) < 0) throw new Error('unsupported field');
        if (!ready) ready = transport.init();
        await ready;
        if (!transport.p) { ready = null; throw new Error('no TASU'); }
        const wait = next - Date.now();
        if (wait > 0) await pause(Math.min(wait, 1000));
        if (!permit()) throw new Error('cancelled');
        const pair = [field >>> 8, field & 255];
        const matches = replyTo(service, pair);
        const accepts = uds => matches(uds) && (uds[0] !== 0x59 || uds[1] === 0x02);
        const reply = await transport.physical(DME, service, pair, 1200, accepts,
            { maxRetries: 0, callTimeoutMs: 2000, hardTimeoutMs: 2700, pendingTimeoutMs: 1500 });
        if (reply && reply[0] === 0x7F && reply[2] === 0x21) throw new Error('busy');
        next = Date.now() + 85;
        return reply;
    }
    return Object.freeze({
        read: did => request(0x22, did),
        readFaults: () => request(0x19, 0x02FF),
    });
}
module.exports = { link, allowed };
