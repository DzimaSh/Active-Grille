'use strict';
const { INDEX, TOP, BOTTOM, SYSTEM, FAULTS, supported } = require('./protocol');

function initial() {
    return { fields: {}, status: 'connecting', index: null, counters: [null, null] };
}

// Compare adjacent, complete groups from one section. Bound the interval
// of each group separately. No timing dependency on fault memory or the
// duration of two entire scans. Never infer the latest of two transitions.
function observation(prev, values, start, end) {
    if (values.length !== 6 || values.some(n => !Number.isInteger(n) || n < 0 || n >= 0xFFFFFFFF) ||
        end < start || end - start > 3000) return null;
    const result = { values, start, end, position: null };
    if (!prev || prev.end > start || end - prev.start > 6000) return result;
    const delta = values.map((n, i) => n - prev.values[i]);
    if (delta.some(n => n < 0)) return result;
    const open = [1, 2, 4].some(i => delta[i] > 0);
    const closed = [0, 3, 5].some(i => delta[i] > 0);
    result.position = open ? (closed ? 'mixed' : 'open') : closed ? 'closed' : null;
    return result;
}

// A visibility change invalidates both callbacks and the native dispatch
// permission. Wait for any old request to drain before starting a new one.
function monitor(read, changed, clock = Date.now) {
    let state = initial(), generation = 0, active = false, running = false, timer;
    let counterIndex, retryAt, checkAt, faultsAt;

    async function cycle() {
        if (running || !active) return;
        running = true;
        const token = generation, valid = () => token === generation && active;
        let delay = 350;
        const readField = async id => {
            if (!valid()) return;
            let value, error;
            try { value = await read(id, valid); }
            catch (e) { error = e.message || 'readError'; }
            if (!valid()) return;
            const prev = state.fields[id];
            state.fields[id] = error ? {
                error, at: prev && prev.at, value: prev && prev.value,
            } : { value, at: clock() };
            return value;
        };
        try {
            if (!state.index || clock() >= checkAt || clock() < state.fields[INDEX].at) {
                const index = await readField(INDEX);
                if (!valid()) return;
                if (!index || !supported(index) || (state.index && index !== state.index)) {
                    const status = !index ? 'offline' : supported(index) ? 'changed' : 'unsupported';
                    state = { status, index, counters: [null, null], fields: { [INDEX]: state.fields[INDEX] } };
                    faultsAt = 0;
                    retryAt = [0, 0];
                    if (index) active = false;
                    delay = 4000;
                    return;
                }
                checkAt = clock() + 30000;
                state.index = index;
                state.status = 'connected';
                changed(state);
            }
            for (const id of [TOP, BOTTOM, SYSTEM]) {
                await readField(id);
                if (!valid()) return;
                changed(state);
            }
            if (clock() >= faultsAt) {
                const memory = await readField(FAULTS);
                if (!valid()) return;
                faultsAt = clock() + (memory ? 30000 : 5000);
                changed(state);
            }
            // One section per pass, lower first. Back off after the first missing
            // counter so an unavailable optional group cannot starve the stops.
            const i = counterIndex;
            counterIndex = 1 - i;
            if (clock() >= retryAt[i]) {
                const start = clock(), values = [];
                for (let j = 0; j < 6; j++) {
                    const value = await readField(0x5427 + 6 * i + j);
                    if (!valid()) return;
                    if (value === undefined) {
                        retryAt[i] = clock() + 10000;
                        state.counters[i] = null;
                        return;
                    }
                    values.push(value);
                }
                state.counters[i] = observation(state.counters[i], values, start, clock());
            }
        } finally {
            running = false;
            if (token === generation) changed(state);
            if (active) timer = setTimeout(cycle, valid() ? delay : 0);
        }
    }

    return function visible(on) {
        clearTimeout(timer);
        generation++;
        active = on;
        state = initial();
        counterIndex = 1;
        retryAt = [0, 0];
        checkAt = faultsAt = 0;
        if (on) {
            changed(state);
            cycle();
        }
    };
}

module.exports = { initial, monitor, observation };
