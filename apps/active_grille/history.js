'use strict';
const fs = require('fs');
const path = require('path');

// Six lifetime counters per channel. A reset, unread field or overflow
// invalidates the comparison for that direction. Never substitute zero.
function delta(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 3 || b.length !== 3) return null;
    let sum = 0;
    for (let i = 0; i < 3; i++) {
        if (!Number.isInteger(a[i]) || !Number.isInteger(b[i]) || a[i] < b[i] ||
            b[i] < 0 || a[i] >= 0xFFFFFFFF) return null;
        sum += a[i] - b[i];
    }
    return sum;
}
// Entries written by 0.1/0.2 could only come from the original index.
function indexOf(entry) { return entry.index === undefined ? '0F25A2' : entry.index; }
function compare(now, prev) {
    if (now && prev && indexOf(now) !== indexOf(prev)) prev = null;
    return [0, 1].map(i => {
        const a = now && now.counters[i], b = prev && prev.counters[i];
        return { open: delta(a && a.open, b && b.open), closed: delta(a && a.closed, b && b.closed) };
    });
}
function openShare(change) {
    if (!change || !Number.isSafeInteger(change.open) || !Number.isSafeInteger(change.closed) ||
        change.open < 0 || change.closed < 0) return null;
    const total = change.open + change.closed;
    return total ? Math.round(1000 * change.open / total) / 10 : null;
}
function openShareText(change, lang) {
    const share = openShare(change);
    if (share === null) return '—';
    // Keep 0% and 100% exclusive to intervals with samples in only one state.
    let text = String(share);
    if (share === 0 && change.open > 0) text = '<0.1';
    if (share === 100 && change.closed > 0) text = '>99.9';
    return (lang === 'en' ? text : text.replace('.', ',')) + '%';
}
function good(entry) {
    return entry && typeof indexOf(entry) === 'string' && /^[A-F0-9]{6}$/.test(indexOf(entry)) &&
        Number.isFinite(entry.time) && entry.time > 0 &&
        Array.isArray(entry.counters) && entry.counters.length === 2 &&
        entry.counters.every(c => c && ['open','closed'].every(key => Array.isArray(c[key]) &&
            c[key].length === 3 && c[key].every(n => n === null ||
                (Number.isInteger(n) && n >= 0 && n <= 0xFFFFFFFF)))) &&
        (entry.faults === null || (Number.isInteger(entry.faults) && entry.faults >= 0)) &&
        (entry.angle === null || Number.isFinite(entry.angle));
}
function history(dir) {
    const file = path.join(dir,'grille-v1.json');
    let rows = [];
    try {
        if (fs.statSync(file).size < 32000) {
            const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (Array.isArray(saved)) rows = saved.filter(good).slice(0,8);
        }
    } catch (_) { /* Missing or damaged local state: establish a new baseline. */ }
    function save(scan) {
        const entry = { index:scan.index, time:scan.time, counters:scan.counters, angle:scan.angle,
            faults:scan.faults === null ? null : scan.faults.length };
        if (!good(entry)) return false;
        const pending = [entry].concat(rows).slice(0,8);
        try {
            fs.writeFileSync(file + '.tmp', JSON.stringify(pending), {mode:0o600});
            fs.renameSync(file + '.tmp',file);
            rows = pending;
            return true;
        } catch (_) { return false; }
    }
    function previous(index) {
        return rows.length && indexOf(rows[0]) === index ? rows[0] : null;
    }
    return { save, previous, list: () => rows.slice() };
}
module.exports = { history, compare, delta, openShare, openShareText };
