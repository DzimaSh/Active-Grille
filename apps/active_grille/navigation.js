'use strict';
const fs = require('fs');
const path = require('path');
const { languages, label } = require('./labels');
const { pages } = require('./controller');

// Honour a language selected in a previous version.
function readLanguage(dir) {
    try {
        const lang = fs.readFileSync(path.join(dir, 'language.txt'), 'utf8').trim();
        if (languages.indexOf(lang) !== -1) return lang;
    } catch (_) { /* First start. */ }
    return 'ru';
}

const section = key => key.slice(0,6) === 'errors' ? 'errors' : key;
function current(m) {
    return m.overlay || pages(m)[m.page] || 'summary';
}

// RHMI keeps focus by component ID. Every action has its own component and
// permanent caption. Only entering the test changes the set of tabs.
const ids = ['STATUS','FAULTS','TEST','DRIVES','COUNTS','LOG','RAW',
    'BACK','UPPER','LOWER'].map(name=>'BTN_'+name);
function bar(m, home) {
    const labels = home[m.lang || 'ru'];
    const page = current(m);
    const busy = m.state === 'busy';
    const testing = page === 'test' || page === 'confirm' || !!m.live || busy;
    const canTest = m.parked === true && !m.stopUnknown && !busy;
    const items = [];
    function add(i, action, selected) {
        items.push({id:ids[i], text:labels[i], action:action || 'none', selected:!!selected});
    }
    if (testing) {
        const chosen = m.live ? m.live.kind : m.selection;
        add(7, busy ? 'stopAndBack' : 'summary');
        add(8, canTest && 'upper', chosen === 'upper');
        add(9, canTest && 'lower', chosen === 'lower');
        return items;
    }
    const faults = section(page) === 'errors';
    const log = page === 'log' || page === 'older';
    add(0, 'summary', page === 'summary');
    add(1, m.result && (faults ? page : 'errors0'), faults);
    add(2, canTest && 'test');
    add(3, m.result && 'drives', page === 'drives');
    add(4, m.result && 'counts', page === 'counts');
    add(5, log ? page : 'log', log);
    add(6, m.result && 'raw', page === 'raw');
    return items;
}

function pagingButtons(m) {
    const page = current(m);
    const count = m.result && m.result.faults ? m.result.faults.length : 0;
    let previous, next;
    if (section(page) === 'errors' && count > 5) {
        const first = Number(page.slice(6));
        if (first > 0) previous = 'errors'+(first-5);
        if (first+5 < count) next = 'errors'+(first+5);
    } else if ((page === 'log' || page === 'older') && m.rows.length > 4) {
        if (page === 'older') previous = 'log';
        else next = 'older';
    } else return [];
    return [
        {id:'BTN_PREVIOUS',text:label(m.lang,'previous'),action:previous || 'none'},
        {id:'BTN_NEXT',text:label(m.lang,'next'),action:next || 'none'},
    ];
}

// The two controls never switch places. Keep distinct native Start IDs so a
// delayed press cannot target the other shutter after a selection change.
function testButtons(m) {
    const busy = m.state === 'busy';
    const canStop = busy && (!m.live || m.live.phase !== 'stopping');
    const stop = {id:'BTN_STOP',text:label(m.lang,'stop'),action:canStop ? 'stop' : 'none'};
    const kind = m.live ? m.live.kind : m.overlay === 'confirm' && m.selection;
    if (kind !== 'upper' && kind !== 'lower') return busy ? [stop] : [];
    const ready = !busy && !m.stopUnknown && m.parked === true && m.startReady === true && m.selection === kind;
    return [
        {id:'BTN_START_'+kind.toUpperCase(), text:label(m.lang,'start'),action:ready ? 'start' : 'none'},
        stop,
    ];
}

function navigate(ctl, action, changed) {
    const m = ctl.model;
    if (action === 'none') return;
    if (action === 'stop' || action === 'stopAndBack') {
        if (m.state === 'busy') ctl.next(action === 'stopAndBack');
        return;
    }
    if (m.state === 'busy') return;
    const canTest = m.parked === true && !m.stopUnknown;
    if (action === 'test') {
        if (!canTest || m.overlay) return;
        m.page = 0;
        m.live = null;
        m.overlay = 'test';
        m.selection = null;
    } else if (action === 'upper' || action === 'lower') {
        if (!canTest || !(m.overlay === 'test' || m.overlay === 'confirm' || m.live)) return;
        m.live = null;
        m.selection = action;
        m.overlay = 'confirm';
    } else if (action === 'start') {
        if (testButtons(m).some(b=>b.action==='start')) return ctl.run(m.selection);
        return;
    } else {
        if ((m.overlay || m.live) && action !== 'summary') return;
        const index = pages(m).indexOf(action);
        if (index < 0) return;
        m.page = index;
        m.live = null;
        m.selection = null;
        m.overlay = null;
    }
    if (ctl.sync) ctl.sync();
    changed();
}
module.exports = { bar, current, section, navigate, readLanguage, testButtons, pagingButtons };
