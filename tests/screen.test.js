'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('../src/ui/screen');
const { initial } = require('../src/diagnostics/monitor');
const { status } = require('../src/model/status');
const { Recorder, OP } = require('../src/vendor/record');
const fonts = require('../src/vendor/fonts');
const { translate } = require('../src/ui/translate');
const en = require('../src/locales/en.json');

test('English is the default and unsupported languages fall back to English', () => {
    assert.equal(translate()('upper'), 'Upper shutters');
    assert.equal(translate('de')('title'), en.title);
    const model = status(initial(), 0);
    assert.deepEqual(screen(model).words(), screen(model, 'en').words());
});

// Measure the glyph coordinates sent to the renderer, after font selection and scaling.
function checkLabels(t) {
    const labels = [];
    const draw = Recorder.prototype.text;
    t.mock.method(Recorder.prototype, 'text', function (str, x, y, size, color, options) {
        let i = this.n;
        const width = draw.call(this, str, x, y, size, color, options);
        assert.ok(size >= 24, str + ' scaled to ' + size);
        let left = Infinity, top = Infinity, right = 0, bottom = 0;
        while (i < this.n) {
            assert.equal(this.u[i], OP.GLYPHS);
            const count = this.u[i + 3];
            i += 4;
            for (let j = 0; j < count; j++, i += 8) {
                const [x0, y0, w, h] = this.f.subarray(i, i + 4);
                left = Math.min(left, x0);
                top = Math.min(top, y0);
                right = Math.max(right, x0 + w);
                bottom = Math.max(bottom, y0 + h);
            }
        }
        assert.ok(left < right && top < bottom && left >= 0 && top >= 0 && right <= this.w && bottom <= this.h,
            str + ' missing or outside the image');
        for (const other of labels) {
            assert.ok(left >= other.right || right <= other.left || top >= other.bottom || bottom <= other.top,
                str + ' overlaps ' + other.str);
        }
        labels.push({ str, left, top, right, bottom });
        return width;
    });
    return labels;
}

for (const language of ['en', 'ru', 'be']) {
    test(language + ' has complete glyphs and distinct status frames without clipped or overlapping labels', t => {
        const strings = require('../src/locales/' + language + '.json');
        assert.deepEqual(Object.keys(strings).sort(), Object.keys(en).sort());
        for (const [key, value] of Object.entries(strings)) {
            assert.equal(translate(language)(key), value);
            assert.ok(value.trim());
            const font = fonts.get('label', 33, value);
            for (const ch of value) assert.ok(font.glyphs[ch.codePointAt(0)], key + ' missing ' + ch);
        }
        const labels = checkLabels(t);
        const hashes = new Set(), base = status(initial(), 0);
        for (const [message, state, hint, alert] of [
            ['connected', 'open', 'limit'], ['partial', 'closed', 'estimate', 'electrical'],
            ['partial', 'mixed', 'estimate', 'blocked'], ['connected', 'conflict', 'bothStops', 'power'],
            ['unsupported', 'unknown', 'noPosition'], ['noSections', 'unknown', 'stale'],
        ]) {
            labels.length = 0;
            const codes = state === 'unknown' ? null : ['138206'];
            const row = { state, hint, alert, codes };
            const frame = screen({ ...base, index: '0F25A2', message, upper: row, lower: row,
                total: codes ? 12 : null, system: codes, memoryError: 'noMask' }, language);
            assert.deepEqual([frame.w, frame.h], [1600, 520]);
            assert.ok(labels.some(label => label.str === strings[state]));
            hashes.add(require('node:crypto').createHash('sha256').update(frame.words()).digest('hex'));
        }
        assert.equal(hashes.size, 6);
    });
}
