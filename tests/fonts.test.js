'use strict';

const assert = require('assert');
const crypto = require('crypto');
const test = process.versions.node.startsWith('8.') ? (name, check) => check() : require('node:test');
const fonts = require('../kit/runtime/fonts');
const { Canvas } = require('../kit/runtime/canvas');
const { Recorder, OP, atlasById, play } = require('../kit/runtime/record');

const latin = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).join('') + '’ʼ·°—…';
const cyrillic = 'АБВГДЕЁЖЗІИЙКЛМНОПРСТУЎФХЦЧШЩЪЫЬЭЮЯ';

function bitmap(font, ch) {
    const rect = font.glyphs[ch.codePointAt(0)];
    assert(rect, font.family + ' ' + font.size + ' missing ' + ch);
    const [x, y, w, h] = rect;
    assert(x >= 0 && x + w <= font.atlasW && y >= 0 && y + h <= font.atlasH);
    const rows = [];
    for (let i = 0; i < h; i++) {
        const start = (y + i) * font.atlasW + x;
        rows.push(font.alpha.subarray(start, start + w));
    }
    return rows;
}

test('English words, digits and punctuation select complete atlases in every face', () => {
    for (const name of ['label', 'bold', 'num', 'light']) {
        const family = require('../kit/runtime/fonts/' + name + '.json');
        for (const size of family.sizes) {
            const font = fonts.get(name, size.size, latin);
            assert.strictEqual(font.family, name);
            for (const ch of latin) {
                const rows = bitmap(font, ch);
                if (ch !== ' ') assert(Buffer.concat(rows).some(Boolean), name + ' blank ' + ch);
            }
            assert.strictEqual(fonts.get(name, size.size, '1234567890').size, size.size);
        }
    }
});

test('Belarusian breves sit above the unmodified У and у shapes', () => {
    const font = fonts.get('label', 48, 'Ўў');
    assert.strictEqual(font.family, 'cyrillic');
    const key = crypto.createHash('sha256').update(font.alpha).digest('hex').slice(0, 16);
    assert.strictEqual(font.cacheKey, key, 'GPU cache key must track the modified alpha texture');
    assert.notStrictEqual(key, '8d967bf53a0fddf6', 'upstream Russian subset has its own cache entry');
    for (const [letter, base, marked] of [['Ў', 'У', 'Й'], ['ў', 'у', 'й']]) {
        const rows = bitmap(font, letter), body = bitmap(font, base), breve = bitmap(font, marked);
        const gap = rows.length - body.length;
        assert.deepStrictEqual(rows.slice(gap), body);
        assert.strictEqual(font.glyphs[letter.charCodeAt(0)][5], font.glyphs[marked.charCodeAt(0)][5]);
        const offset = Math.floor((breve[0].length - rows[0].length) / 2);
        for (let i = 0; i < 7; i++) {
            assert(rows[i].some(Boolean));
            assert.deepStrictEqual(rows[i], breve[i].subarray(offset, offset + rows[i].length));
        }
        assert(gap > 7 && !Buffer.concat(rows.slice(7, gap)).some(Boolean));
    }
    assert.deepStrictEqual(bitmap(font, 'І'), bitmap(font, 'I'));
    assert.deepStrictEqual(bitmap(font, 'і'), bitmap(font, 'i'));
    assert.notDeepStrictEqual(bitmap(font, 'Ъ'), bitmap(font, 'Ь'));
});

test('Canvas and GPU glyph commands use the same pixels and metrics without substitution', () => {
    const all = cyrillic + cyrillic.toLowerCase() + '«»' + latin.trim();
    const recorder = new Recorder(96, 96);
    for (const ch of all) {
        const font = fonts.get('label', 48, ch);
        const [x, y, w, h, , , advance] = font.glyphs[ch.codePointAt(0)];
        const args = [ch, 8, 64, font.size, '#ffffff', { literal: true }];
        const direct = new Canvas(96, 96), replay = new Canvas(96, 96);
        assert.strictEqual(direct.text(...args), advance, ch);
        assert(direct.d.some(Boolean), 'blank glyph ' + ch);
        assert.strictEqual(recorder.reset().text(...args), advance, ch);
        const words = recorder.words();
        assert.strictEqual(words[0], OP.GLYPHS);
        assert.strictEqual(atlasById(words[1]), font);
        assert(recorder.atlases.has(words[1]));
        assert.strictEqual(words[3], 1);
        const coords = new Float32Array(words.buffer, words.byteOffset + 32, 4);
        assert.deepStrictEqual(Array.from(coords), [x, y, x + w, y + h], ch);
        play(words, replay);
        assert.deepStrictEqual(replay.d, direct.d, ch);
    }
});
