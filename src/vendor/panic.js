'use strict';
// Read the MGU App Kit shared stop flag without changing it.
const fs = require('fs');
const path = require('path');

const PREFIX = 'mgu-panic-';
const dir = () => process.env.MGU_PANIC_DIR || '/tmp';

/** The newest flag of any app: { on, at, by } (off when there is none). */
function read() {
    let best = { on: false, at: 0, by: null };
    let names = [];
    try { names = fs.readdirSync(dir()); } catch (e) { return best; }
    names.forEach((n) => {
        if (n.indexOf(PREFIX) !== 0 || !/\.json$/.test(n)) return;
        try {
            const s = JSON.parse(fs.readFileSync(path.join(dir(), n), 'utf8'));
            if (s && typeof s.at === 'number' && s.at > best.at) best = { on: !!s.on, at: s.at, by: s.by || null };
        } catch (e) { /* half written or not ours */ }
    });
    return best;
}

module.exports = { read };
