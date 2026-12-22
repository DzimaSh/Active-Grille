'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
// All checks are synchronous, so the same suite can run on the car's Node 8.
const test = process.versions.node.startsWith('8.') ? (name, check) => check() : require('node:test');
const { translate } = require('../apps/active_grille/messages');

test('all controller, diagnostics and fault messages have both translations', () => {
    const phrases = new Set();
    for (const file of ['controller.js', 'diagnostics.js', 'faults.js']) {
        const source = fs.readFileSync(path.join(__dirname, '../apps/active_grille', file), 'utf8');
        const strings = source.match(/['"`][^'"`\r\n]*[А-Яа-яЁё][^'"`\r\n]*['"`]/g);
        assert(strings && strings.length, file);
        for (const quoted of strings) phrases.add(quoted.slice(1, -1));
    }
    assert(phrases.size >= 70);
    for (const phrase of phrases) {
        const be = translate('be', phrase);
        const en = translate('en', phrase);
        assert.strictEqual(translate('ru', phrase), phrase);
        assert.notStrictEqual(be, phrase);
        assert(/[А-Яа-яІіЎўЁё]/.test(be) && !/[ИиЩщЪъ]/.test(be), be);
        assert(/[a-z]/i.test(en) && !/[А-Яа-яІіЎўЁё]/.test(en), en);
    }
});

test('joined warnings preserve order, separators and unknown data', () => {
    const message = 'Ошибка системы жалюзи · Память ошибок недоступна · 138204';
    assert.strictEqual(translate('be', message), 'Памылка сістэмы жалюзі · Памяць памылак недаступная · 138204');
    assert.strictEqual(translate('en', message), 'Shutter system fault · Fault memory unavailable · 138204');
    assert.strictEqual(translate('ru', message), message);
    assert.strictEqual(translate('fr', message), message);
    assert.strictEqual(translate('en', 'constructor · __proto__'), 'constructor · __proto__');
    assert.strictEqual(translate('be', null), null);
});

test('Belarusian spelling and fault state distinctions survive translation', () => {
    assert.strictEqual(translate('be', 'была в этом цикле'), 'была ў гэтым цыкле');
    assert.strictEqual(translate('be', 'Не найден нижний упор'), 'Ніжні ўпор не выяўлены');
    assert.strictEqual(translate('en', 'сохранена'), 'stored');
    assert.strictEqual(translate('en', 'активна'), 'active');
    assert.strictEqual(translate('en', 'ожидает подтверждения'), 'pending');
    assert.strictEqual(translate('en', 'Блокировка PKKS'), 'PKKS blocked');
});
