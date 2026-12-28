'use strict';
const { request, matches, decode } = require('../diagnostics/protocol');

const IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';

function tasu(signals, log, awake) {
    let proxy, setup, pending, available = false, closed = false, next = 0;
    function receive(event) {
        const job = pending;
        if (!job || !job.sent || !job.valid()) return;
        if (!event || ![undefined, 0, 'NO_ERROR'].includes(event.errorCode)) return;
        const raw = event.udsResponse || event;
        const data = raw.data || raw;
        if (!Array.isArray(data) && !(data instanceof Uint8Array)) return;
        const frame = Buffer.from(data);
        if (frame.length < 10 || frame[2] === 0x7F || frame[6] !== 0x12) return;
        const bytes = frame.slice(9);
        if (!matches(job.id, bytes) || (bytes[0] === 0x7F && bytes[2] === 0x78)) return;
        job.response = bytes;
        if (job.accepted) job.finish();
    }
    function dispose(p) {
        if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
    }
    async function connect() {
        const p = await signals.proxy(IFACE, INSTANCE);
        if (closed) { dispose(p); return; }
        proxy = p;
        try {
            await signals.on(p, 'sendTasuResponse', receive, log);
            await signals.onAvailable(p, on => {
                if (p !== proxy) return;
                available = on;
                if (!on && pending) pending.finish('noLink');
            });
        } catch (e) {
            available = false;
            proxy = null;
            dispose(p);
            throw e;
        }
    }

    async function send(job, msg) {
        if (!setup) setup = connect().catch(() => {
            setup = null;
            throw new Error('noTasu');
        });
        await setup;
        const delay = Math.min(85, next - Date.now());
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
        function check() {
            if (closed || pending !== job || !job.valid()) throw new Error('cancelled');
            if (!available) throw new Error('noLink');
            if (!awake()) throw new Error('asleep');
        }
        check();
        const result = await signals.call(proxy, 'sendTasuRequest', msg, 1600, () => {
            check();
            job.sent = true;
        });
        const verdict = result && typeof result === 'object' ? result.TasuErrorEnum : result;
        if (![undefined, 'NO_ERROR', 'REQUEST_PENDING', 0, 1, '0', '1'].includes(verdict)) {
            throw new Error('refused');
        }
        job.accepted = true;
        if (job.response) job.finish();
    }

    function read(id, valid) {
        const msg = request(id);
        if (pending || closed) return Promise.reject(new Error('busy'));
        return new Promise((resolve, reject) => {
            const job = { id, valid };
            pending = job;
            const timeout = setTimeout(() => job.finish('timeout'), 2400);
            job.finish = error => {
                if (pending !== job) return;
                pending = null;
                if (job.sent) next = Date.now() + 85;
                clearTimeout(timeout);
                if (error) return reject(new Error(error));
                try { resolve(decode(id, job.response)); }
                catch (e) { reject(e); }
            };
            send(job, msg).catch(e => job.finish(e.message));
        });
    }
    function close() {
        closed = true;
        if (pending) pending.finish('cancelled');
        dispose(proxy);
        proxy = null;
    }
    return { read, close };
}

module.exports = { tasu };
