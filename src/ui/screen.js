'use strict';
const { Recorder } = require('../vendor/record');
const { grille } = require('./grille');

const white = '#f1f6fc', light = '#bfcede', muted = '#a0b6ca', line = '#2c4054';
const amber = '#ffbb5c', hot = '#ff9985', blue = '#62bcff', green = '#54e2ca';
const { translate } = require('./translate');
const colors = { open: green, closed: blue, mixed: amber, conflict: hot, unknown: muted };

function label(cv, str, x, y, width, size, color, align) {
    const opts = { align: align || 'left' };
    const measured = cv.textWidth(str, size, opts);
    cv.text(str, x, y, measured > width ? size * width / measured : size, color, opts);
}

function section(cv, title, row, y, t) {
    const color = colors[row.state];
    label(cv, title, 692, y - 46, 460, 33, light);
    label(cv, t(row.state), 688, y + 20, 485, 61, color);
    label(cv, t(row.hint), 692, y + 63, 490, 29, row.estimated ? amber : muted);
    const n = row.codes && row.codes.length;
    const issue = row.alert ? t(row.alert) : (n ? t('code') + ' ' + row.codes[0] : null);
    const text = n === null ? t('unread') : n === 0 ? t('clear') : t('active') + '   ' + n;
    if (issue) {
        label(cv, issue, 1550, y + 1, 336, 37, hot, 'right');
        label(cv, text, 1550, y + 44, 336, 28, light, 'right');
    } else {
        label(cv, text, 1550, y + 10, 336, 29, n === null ? amber : light, 'right');
    }
}

function screen(model, language) {
    const t = translate(language);
    const message = t(model.message);
    const cv = new Recorder(1600, 520);
    cv.clear('#080f18');
    cv.gradientRect(0, 0, 1600, 520, [[0, '#142333'], [.58, '#0a141f'], [1, '#080f18']]);
    cv.fillRect(42, 84, 1510, 2, line);
    cv.fillRect(42, 83, 106, 4, blue);
    label(cv, t('title'), 41, 58, 510, 43, white);
    if (model.demo) label(cv, t('demo'), 534, 55, 122, 27, amber);
    if (model.index) label(cv, 'F150   ' + model.index, 956, 56, 220, 28, muted, 'right');
    const w = Math.min(524, cv.textWidth(message, 30));
    cv.circle(1529 - w, 46, 7, model.connected ? green : amber);
    label(cv, message, 1550, 56, 524, 30, light, 'right');
    grille(cv, model.upper, model.lower, colors[model.upper.state], colors[model.lower.state]);
    section(cv, t('upper'), model.upper, 188, t);
    cv.fillRect(690, 271, 860, 2, line);
    section(cv, t('lower'), model.lower, 363, t);
    cv.fillRect(42, 448, 1510, 2, line);
    let common = t('noSystem');
    if (model.systemAlert) common = t('systemFlag');
    else if (!model.system) common = t('memory') + '  /  ' + t(model.memoryError);
    else if (model.system.length) common = t('systemFaults') + '   ' + model.system.length + '     /     ' + model.system[0];
    const warning = model.systemAlert || (model.system && model.system.length);
    label(cv, common, 42, 496, 865, 30, warning ? hot : model.system ? muted : amber);
    const total = model.total === null ? t('unavailable') : String(model.total);
    label(cv, t('total') + '    ' + total, 1550, 496, 580, 33,
        model.total === null ? muted : model.total ? hot : white, 'right');
    return cv;
}

module.exports = { screen };
