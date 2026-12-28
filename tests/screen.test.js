'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { png } = require('../tools/preview');
const fonts = require('../src/vendor/fonts');
const { translate } = require('../src/ui/translate');
const en = require('../src/locales/en.json');

test('English is the default and unsupported languages fall back to English', () => {
    assert.equal(translate()('upper'), 'Upper shutters');
    assert.equal(translate('de')('title'), en.title);
    assert.deepEqual(png('status'), png('status', 'en'));
});

for (const language of ['en', 'ru', 'be']) {
    test(language + ' has complete strings, glyphs and distinct status frames', () => {
        const strings = require('../src/locales/' + language + '.json');
        assert.deepEqual(Object.keys(strings).sort(), Object.keys(en).sort());
        for (const [key, value] of Object.entries(strings)) {
            assert.equal(translate(language)(key), value);
            assert.ok(value.trim());
            const font = fonts.get('label', 33, value);
            for (const ch of value) assert.ok(font.glyphs[ch.codePointAt(0)], key + ' missing ' + ch);
        }
        const hashes = new Set();
        for (const name of ['status', 'conflict', 'partial', 'offline', 'unsupported', 'stale']) {
            const frame = png(name, language);
            assert.equal(frame.readUInt32BE(16), 1600);
            assert.equal(frame.readUInt32BE(20), 520);
            hashes.add(require('node:crypto').createHash('sha256').update(frame).digest('hex'));
        }
        assert.equal(hashes.size, 6);
    });
}
