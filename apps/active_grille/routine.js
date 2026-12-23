'use strict';

const { parse, rejection, scan } = require('./diagnostics');

// DME8FF_R SG_FUNKTIONEN, RES_0xF109_R / RES_0xF10A_R, T_1BYTE_FS_DOP.
// These are self-tests run by the DME, not external position overrides.
function routineId(kind) {
    return kind === 'upper' ? 0xF109 : kind === 'lower' ? 0xF10A : null;
}
const START = 1, STOP = 2, RESULTS = 3;
const phases = ['notStarted','conditions','parameters','waiting',null,
    'running','noResult','aborted','passed','failed'];

function response(reply, kind, op) {
    const id = routineId(kind);
    if (!id || [START,STOP,RESULTS].indexOf(op) < 0 ||
        (!Array.isArray(reply) && !(reply instanceof Uint8Array)) ||
        reply.length !== (op === RESULTS ? 18 : 4) ||
        reply[0] !== 0x71 || reply[1] !== op || reply[2] !== id >> 8 || reply[3] !== (id & 255)) {
        return { problem:rejection(reply,0x31) };
    }
    if (op !== RESULTS) return { acknowledged:true };
    for (let i=4; i<reply.length; i++) {
        if (!Number.isInteger(reply[i]) || reply[i]<0 || reply[i]>255) return { problem:{reason:'invalid'} };
    }
    const phase = phases[reply[4]];
    if (!phase) return { problem:{reason:'invalid'} };
    const word = i => reply[i] * 256 + reply[i+1];
    const degrees = i => word(i)*128/255 <= 360 ? Math.round(word(i)*1280/255)/10 : null;
    return { phase, record:{
        targetSteps:word(5), steps:word(7), target:degrees(9), angle:degrees(11),
    }};
}

// A single, serial session. Only the exact in-flight operation is permitted
// at TASU dispatch. After cancellation only its matching cleanup can run.
function session(kind, link, canRead, changed) {
    const live = {kind, phase:'checking', sample:null, record:null, changes:[], time:null};
    let operation = null, mayBeActive = false, interruption = null, wake, rpmCheckedAt;
    function allows(section, op) {
        if (kind !== section || operation !== op) return false;
        if (op === STOP) return mayBeActive;
        // Recheck freshness at actual dispatch, including time spent waiting
        // for the RPM reply and for the native queue.
        const age = Date.now() - rpmCheckedAt;
        return canRead() && (op !== START || (age >= 0 && age < 2000));
    }
    function cancel(reason) {
        if (interruption) return;
        interruption = reason;
        live.phase = 'stopping';
        if (wake) wake();
        changed();
    }
    function check() {
        if (interruption || !canRead()) throw new Error('cancelled');
    }
    async function read(did) {
        check();
        const reply = await link.read(did);
        check();
        return reply;
    }
    function wait(ms) {
        return new Promise(resolve => {
            const timer = setTimeout(() => wake(), ms);
            wake = () => { clearTimeout(timer); wake = null; resolve(); };
        });
    }
    async function command(op) {
        if (op !== STOP) check();
        operation = op;
        try {
            const reply = await link.routine(kind,op,() => {
                // Even a lost start ACK may mean movement. Don't stop an
                // unrelated routine when a guard blocked the start itself.
                if (op === START) mayBeActive = true;
            });
            return response(reply,kind,op);
        } finally {
            operation = null;
        }
    }
    async function test() {
        const sample = await scan(read, () => !canRead(), 'test');
        check();
        if (!sample.supported) return 'profileError';
        const channel = kind === 'upper' ? 0 : 1;
        if (sample.outputs[channel] === null) return 'noDrive';
        live.sample = sample;
        const engineOff = async () => {
            rpmCheckedAt = Date.now();
            const rpm = parse(await read(0x4807),0x4807,2);
            const age = Date.now() - rpmCheckedAt;
            return rpm.hex === '0000' && age >= 0 && age < 2000;
        };
        if (!await engineOff()) return 'engineOn';
        live.phase = 'starting';
        changed();
        const start = await command(START);
        if (start.problem) {
            if (start.problem.reason === 'negative') mayBeActive = false;
            live.problem = start.problem;
            return 'startError';
        }
        mayBeActive = true;
        check();
        live.phase = 'waiting';
        changed();
        while (true) {
            await wait(250);
            const result = await command(RESULTS);
            if (result.problem) {
                live.problem = result.problem;
                return 'resultError';
            }
            const phase = result.phase;
            const finished = phase !== 'waiting' && phase !== 'running';
            if (finished) mayBeActive = false;
            check();
            live.phase = phase;
            live.time = Date.now();
            if (['running','passed','failed','noResult'].indexOf(phase) >= 0) {
                const r = result.record;
                live.record = r;
                const prev = live.changes[0];
                if (!prev || prev.targetSteps !== r.targetSteps || prev.target !== r.target) {
                    live.changes.unshift(Object.assign({time:live.time},r));
                    live.changes = live.changes.slice(0,3);
                }
            }
            changed();
            if (finished) return phase;
            if (!await engineOff()) return 'engineOn';
        }
    }
    async function run() {
        let phase;
        try {
            phase = await test();
        } catch (e) {
            phase = e.message === 'busy' ? 'dmeBusy' : e.message === 'cancelled' ? 'speedLost' : 'linkError';
        }
        if (mayBeActive) {
            live.phase = 'stopping';
            changed();
            let stopped = false;
            try { stopped = (await command(STOP)).acknowledged; } catch (_) { /* No confirmation. */ }
            mayBeActive = false;
            if (!stopped) {
                live.phase = 'stopUnknown';
                return;
            }
        }
        live.phase = interruption || phase;
    }
    return {live, run, cancel, allows};
}

module.exports = { routineId, response, session };
