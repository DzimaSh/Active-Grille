'use strict';
const fs = require('fs');
const path = require('path');
const { screen } = require('../src/ui/screen');
const { translate } = require('../src/ui/translate');
const { Canvas } = require('../src/vendor/canvas');
const { play } = require('../src/vendor/record');
const { status } = require('../src/model/status');
const { initial } = require('../src/diagnostics/monitor');
const { INDEX, TOP, BOTTOM, SYSTEM, FAULTS } = require('../src/diagnostics/protocol');

function fixture(name) {
    const data = initial();
    const seen = value => ({ value, at: 8000 });
    data.status = 'connected';
    data.index = '0F25A2';
    data.fields = { [TOP]: seen(13), [BOTTOM]: seen(1), [SYSTEM]: seen(0),
        [FAULTS]: seen({ upper: [], lower: ['138206'], system: [] }) };
    data.counters[1] = { position: 'closed', end: 8100 };
    if (name === 'conflict') {
        data.fields[TOP] = seen(15);
        data.fields[BOTTOM] = seen(5);
        data.fields[FAULTS].value.system.push('138205');
        data.counters[1] = null;
    }
    if (name === 'partial') {
        data.fields[FAULTS] = { error: 'refused' };
        data.fields[TOP] = seen(11);
        data.counters[1] = null;
    }
    if (name === 'offline') return Object.assign(initial(), { status: 'offline', fields: { [INDEX]: { error: 'noLink' } } });
    if (name === 'unsupported') return Object.assign(initial(), { index: '010203', status: 'unsupported' });
    return data;
}

function png(name, language = 'en') {
    const model = status(fixture(name), name === 'stale' ? 60000 : 9000);
    const frame = screen(model, language);
    frame.text(translate(language)('demo'), 534, 55, 27, '#ffbb5c');
    return play(frame.words(), new Canvas(frame.w, frame.h)).png();
}

if (require.main === module) {
    const dir = path.join(__dirname, '../build/preview');
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ['status', 'conflict', 'partial', 'offline', 'unsupported', 'stale']) {
        for (const locale of ['en', 'ru', 'be']) {
            fs.writeFileSync(path.join(dir, name + '-' + locale + '.png'), png(name, locale));
        }
    }
}
module.exports = { png, fixture };
