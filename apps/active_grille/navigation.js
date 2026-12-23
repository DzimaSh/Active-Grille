'use strict';
const fs = require('fs');
const path = require('path');
const { names, languages, label } = require('./labels');
const { pages, SCOPES } = require('./controller');

function readLanguage(dir) {
    try {
        const lang = fs.readFileSync(path.join(dir, 'language.txt'), 'utf8').trim();
        if (languages.indexOf(lang) !== -1) return lang;
    } catch (_) { /* First start. */ }
    return 'ru';
}
function saveLanguage(dir, lang) {
    if (languages.indexOf(lang) === -1) return false;
    const dest = path.join(dir,'language.txt');
    try {
        fs.writeFileSync(dest + '.tmp', lang, {mode:0o600});
        fs.renameSync(dest + '.tmp', dest);
        return true;
    } catch (_) { return false; }
}

const section = key => key.slice(0,6) === 'errors' ? 'errors' : key;
function current(m) {
    return m.overlay || pages(m)[m.page] || 'summary';
}
function details(m) {
    if (!m.result) return ['help'];
    const list = pages(m).filter(p => ['drives','counts','raw','errors'].indexOf(section(p)) >= 0);
    // Bring a stored fault or a missing fault response to the front.
    if (!m.result.faults || m.result.faults.length) {
        const first = list.indexOf('errors0');
        const readings = list.splice(0, first);
        list.splice(list.length-1, 0, ...readings);
    }
    return list;
}
function bar(m, home) {
    const lang = m.lang || 'ru';
    const l = key => label(lang, key);
    const active = current(m);
    function button(action, text) { return { action, text }; }
    if (active === 'language') {
        return names.map((name,i) => button(languages[i],name)).concat(button('close',l('back')));
    }
    if (active === 'summary') {
        const busy = m.state === 'busy';
        const actions = SCOPES.map((scope,i) => button(busy ? 'none' : scope,home[lang][i]));
        return actions.concat(busy ? button('stop',l('stop')) : button(details(m)[0],home[lang][3]));
    }
    const list = details(m);
    const next = list[(list.indexOf(active)+1) % list.length];
    const name = l(next === 'help' ? 'help' : 'next');
    let history = button('log',l('log'));
    if (active === 'log' && m.rows.length>4) history = button('older',l('earlier'));
    if (active === 'older') history = button('log',l('later'));
    return [button(next,name),history,button('language',l('language')),button('summary',l('back'))];
}
function navigate(ctl, action, persist, changed) {
    const m = ctl.model;
    if (action === 'none') return;
    if (action === 'stop') { if (m.state === 'busy') ctl.next(); return; }
    if (m.state === 'busy') return;
    if (SCOPES.indexOf(action) !== -1) {
        m.languageFailed = false;
        return ctl.run(action);
    }
    if (languages.indexOf(action) !== -1) {
        m.lang = action;
        m.languageFailed = !persist(action);
        m.page = 0;
        m.overlay = null;
    } else if (action === 'language') {
        m.returnTo = m.overlay;
        m.overlay = action;
    } else if (action === 'close') {
        m.overlay = m.returnTo;
    } else if (action === 'help') {
        m.overlay = action;
    } else {
        const index = pages(m).indexOf(action);
        if (index < 0) return;
        m.page = index;
        m.overlay = null;
    }
    changed();
}
module.exports = { bar, details, current, section, navigate, readLanguage, saveLanguage };
