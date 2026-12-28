'use strict';
const { INDEX, TOP, BOTTOM, SYSTEM, FAULTS } = require('../diagnostics/protocol');

function field(snapshot, id, now, lifetime) {
    const sample = snapshot.fields[id];
    if (!sample) return { error: 'pending' };
    if (sample.error) return { error: sample.error };
    if (now < sample.at || now - sample.at >= lifetime) return { error: 'stale' };
    return sample;
}

function position(sample, counters, now, upper) {
    const bits = sample.value;
    if (upper && (bits & 1)) {
        const stops = (bits >> 1) & 3;
        if (stops === 3) return { state: 'conflict', hint: 'bothStops' };
        if (stops) return { state: stops === 1 ? 'closed' : 'open', hint: 'limit' };
    }
    if (counters && counters.position && now >= counters.end && now - counters.end < 6000) {
        return { state: counters.position, hint: 'estimate', estimated: true };
    }
    const command = !upper && (bits & 1) ? (bits & 128 ? 'openCommand' : 'closeCommand') : null;
    return { state: 'unknown', hint: sample.error || command || 'noPosition' };
}

function status(snapshot, now) {
    const data = id => field(snapshot, id, now, 6000);
    const top = data(TOP), bottom = data(BOTTOM), system = data(SYSTEM);
    const memory = field(snapshot, FAULTS, now, 45000);
    const codes = memory.value;
    const message = {
        connecting: 'connecting',
        changed: 'changed',
        unsupported: 'unsupported',
        paused: 'paused',
        offline: (snapshot.fields[INDEX] || {}).error || 'offline',
        connected: top.error && bottom.error ? 'noSections' :
            top.error || bottom.error || system.error ? 'partial' : 'connected',
    }[snapshot.status];
    function row(i, sample, key) {
        const model = position(sample, snapshot.counters[i], now, i === 0);
        model.codes = codes ? codes[key] : null;
        if (i === 0) {
            if (system.value & 2) model.alert = 'blocked';
            else if (system.value & 4) model.alert = 'ice';
            else if ((sample.value & 1) && !(sample.value & 8)) model.alert = 'power';
        } else if (sample.value & 1) {
            if (sample.value & 4) model.alert = 'blocked';
            else if (sample.value & 2) model.alert = 'electrical';
        }
        return model;
    }
    return {
        message, index: snapshot.index,
        connected: snapshot.status === 'connected' && !top.error && !bottom.error && !system.error,
        upper: row(0, top, 'upper'), lower: row(1, bottom, 'lower'),
        system: codes ? codes.system : null,
        total: codes ? codes.upper.length + codes.lower.length + codes.system.length : null,
        memoryError: memory.error, systemAlert: !!(system.value & 1),
    };
}

module.exports = { status };
