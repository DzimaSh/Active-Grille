'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { Canvas } = require('../kit/runtime/canvas');
const { controller } = require('../apps/active_grille/controller');
const { demoRead } = require('../apps/active_grille/diagnostics');
const { bar, current, navigate, readLanguage, saveLanguage } = require('../apps/active_grille/navigation');
const { label, names, languages } = require('../apps/active_grille/labels');
const { translate } = require('../apps/active_grille/messages');
const { draw } = require('../apps/active_grille/view');
const home = require('../apps/active_grille/app.json').screens[0].buttonTexts;

const codes = [0x138211, 0x138212, 0x138213, 0x138214, 0x13821F, 0x138701,
    0x138204, 0x138205, 0x21B032, 0x21B033, 0x21B03B, 0x32B800];
const response = [0x59, 2, 255];
for (const code of codes) response.push(code >> 16, (code >> 8) & 255, code & 255, 4);

function fixture(t, options = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grille-nav-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const calls = [];
    const ctl = controller({ dataDir: dir }, () => ({
        read(did) {
            calls.push(did);
            return (options.read || demoRead)(did);
        },
        readFaults() {
            calls.push('faults');
            return options.faults === undefined ? response : options.faults;
        },
    }), () => {});
    ctl.visibility(true);
    ctl.onSpeed({ speedVehicleCentreOfGravity: 0 });
    const m = ctl.model;
    m.lang = readLanguage(dir);
    const buttons = () => bar(m, home);
    const go = action => navigate(ctl, action, options.persist || (lang => saveLanguage(dir, lang)), () => {});
    function press(index, expected) {
        const items = buttons();
        assert.equal(items.length, 4);
        assert.equal(items[index].action, expected, current(m) + ', button ' + index);
        return go(items[index].action);
    }
    return { dir, calls, m, ctl, buttons, press, go };
}

// Use the runtime's real font metrics without rasterising every full-screen frame.
const metrics = new Canvas(8, 8);
function screen(m) {
    const entries = [];
    draw({
        clear() {}, fillRect() {}, gradientRect() {}, polyline() {}, quad() {},
        textWidth: metrics.textWidth.bind(metrics),
        text(s, x, y, size, color, options) {
            assert.equal(typeof s, 'string');
            const width = metrics.textWidth(s, size, options);
            const left = options.align === 'right' ? x - width : x;
            const right = left + width;
            const where = m.lang + ' ' + current(m) + ' ' + s;
            assert(size >= 24 && left >= 42 && right <= 1558 && y >= size && y <= 490, where+' size '+size);
            for (const other of entries) {
                if (Math.abs(other.y - y) < 10) {
                    assert(right <= other.left || left >= other.right, where + ' overlaps ' + other.s);
                }
            }
            entries.push({ s, left, right, y });
        },
    }, m);
    return entries.map(item => item.s);
}

test('help, empty history and language selection work before any scan', t => {
    const { m, calls, dir, buttons, press } = fixture(t);
    assert.equal(m.lang, 'ru');
    assert.deepEqual(languages, ['ru', 'be', 'en']);
    for (const [i, lang] of languages.entries()) {
        press(3, 'help');
        assert(screen(m).includes(label(m.lang, 'guide')));
        press(2, 'language');
        assert.deepEqual(buttons().map(b => b.text), names.concat(label(m.lang, 'back')));
        for (const name of names) assert(screen(m).includes(name));
        press(3, 'close');
        assert.equal(current(m), 'help');
        press(1, 'log');
        assert(screen(m).includes(label(m.lang, 'empty')));
        press(3, 'summary');
        press(3, 'help');
        press(2, 'language');
        press(i, lang);
        assert.equal(current(m), 'summary');
        assert.equal(m.lang, lang);
        assert.equal(readLanguage(dir), lang);
        assert.deepEqual(buttons().map(b => b.text), home[lang]);
        assert(screen(m).includes(label(lang, 'summary')));
    }
    assert.deepEqual(calls, []);
});

test('all fault pages, counters, raw data and eight history rows survive a language change', async t => {
    let check = 0;
    const { m, calls, dir, buttons, press } = fixture(t, {
        read(did) {
            if (did === 0x58D3) return [0x62, 0x58, 0xD3, 0, ++check * 2 + 1];
            if ([0x4AD2, 0x4AD3, 0x4AD0].includes(did)) return [0x62, 0x4A, did & 255, 7];
            return demoRead(did);
        },
    });
    for (let i = 0; i < 8; i++) await press(2, 'both');
    assert.equal(m.rows.length, 8);
    assert.equal(calls.length, 8 * 26);
    const sample = m.result;
    const original = calls.slice();
    for (const [i, lang] of languages.entries()) {
        press(3, 'errors0');
        press(2, 'language');
        press(i, lang);
        assert.equal(current(m), 'summary');
        assert.equal(readLanguage(dir), lang);
        assert.equal(m.result, sample);
        const summary = screen(m);
        assert(summary.includes(label(lang, 'conflict')));
        assert(summary.join(' · ').includes(translate(lang, 'Питание привода вне нормы · Блокировка · Обледенение')));
        assert(summary.join(' · ').includes(translate(lang, 'Электрическая ошибка PKKS · Блокировка PKKS')));
        press(3, 'errors0');
        for (let page = 0; page < 3; page++) {
            const text = screen(m);
            assert(text.includes((page + 1) + ' / 3'));
            assert.deepEqual(text.filter(s => /^[0-9A-F]{6}$/.test(s)),
                codes.slice(5 * page, 5 * page + 5).map(code => code.toString(16).toUpperCase()));
            for (const fault of sample.faults.slice(5 * page, 5 * page + 5)) {
                assert(text.includes(translate(lang, fault.label)));
                assert(text.includes(translate(lang, fault.status)));
            }
            press(2, 'language');
            press(3, 'close');
            assert.equal(current(m), 'errors' + page * 5);
            if (page < 2) {
                assert.equal(buttons()[0].text, label(lang, 'next'));
                press(0, 'errors' + (page + 1) * 5);
            }
        }
        press(0, 'drives');
        assert(screen(m).includes('HW A   SW 3'));
        press(0, 'counts');
        assert(screen(m).includes(label(lang, 'channelHint')));
        press(0, 'raw');
        const raw = screen(m);
        for (const key of Object.keys(sample.raw)) {
            if (key === 'F150') assert(raw.some(s => s.includes(sample.index)));
            else assert(raw.includes(key));
        }
        press(0, 'errors0');
        press(1, 'log');
        const separator = lang === 'en' ? '.' : ',';
        for (let p = 0; p < 2; p++) {
            const text = screen(m);
            assert(text.includes((p + 1) + ' / 2'));
            const first = 8 - p * 4;
            assert.deepEqual(text.filter(s => s.endsWith('°')),
                [0, 1, 2, 3].map(offset => (first - offset) + separator + '5°'));
            press(2, 'language');
            press(3, 'close');
            assert.equal(current(m), p ? 'older' : 'log');
            press(1, p ? 'log' : 'older');
        }
        press(3, 'summary');
        assert.equal(current(m), 'summary');
        assert.deepEqual(calls, original);
    }
});

test('a missing fault response is distinct from an empty list and affects page priority', async t => {
    for (const faults of [null, [0x59, 2, 255]]) {
        const { m, press, calls } = fixture(t, { faults });
        await press(2, 'both');
        if (faults) {
            press(3, 'drives');
            press(0, 'counts');
            press(0, 'errors0');
        } else press(3, 'errors0');
        assert(screen(m).includes(label('ru', faults ? 'noCodes' : 'noMemory')));
        press(3, 'summary');
        assert.equal(calls.length, 26);
    }
});

test('single-section checks skip counters and leave the other section unselected', async t => {
    for (const [index, scope] of ['upper', 'lower'].entries()) {
        const { m, press, calls } = fixture(t, { faults: [0x59, 2, 255] });
        await press(index, scope);
        assert(screen(m).includes(label('ru', scope)));
        assert(!screen(m).includes(label('ru', scope === 'upper' ? 'lower' : 'upper')));
        press(3, 'drives');
        screen(m);
        press(0, 'errors0');
        press(0, 'raw');
        const raw = screen(m);
        assert(!raw.includes(scope === 'upper' ? '4AD3' : '4AD2'));
        assert(!raw.includes('5427'));
        press(0, 'drives');
        press(3, 'summary');
        assert.equal(calls.length, scope === 'upper' ? 9 : 5);
        assert.deepEqual(m.rows, []);
    }
});

test('Stop interrupts a pending read, ignores stale navigation and never saves a sample', async t => {
    for (const lang of languages) {
        let resume;
        const { m, press, calls, go, buttons } = fixture(t, {
            read: () => new Promise(resolve => { resume = resolve; }),
        });
        m.lang = lang;
        const pending = press(2, 'both');
        assert.equal(m.state, 'busy');
        assert.equal(buttons()[3].text, label(lang, 'stop'));
        press(0, 'none');
        press(1, 'none');
        press(2, 'none');
        go('language');
        go('log');
        assert.equal(current(m), 'summary');
        press(3, 'stop');
        resume(await demoRead(0xF150));
        await pending;
        assert.equal(m.state, 'error');
        assert(screen(m).includes(translate(lang, 'Чтение остановлено. Результаты не сохранены.')));
        assert.equal(m.result, null);
        assert.deepEqual(m.rows, []);
        assert.deepEqual(calls, [0xF150]);
    }
});

test('a language write failure cannot hide a parking warning or start another read', async t => {
    const { m, dir, press, calls, ctl } = fixture(t, { persist: () => false });
    fs.writeFileSync(path.join(dir, 'language.txt'), 'xx');
    assert.equal(readLanguage(dir), 'ru');
    assert.equal(saveLanguage(dir, 'xx'), false);
    press(3, 'help');
    press(2, 'language');
    press(1, 'be');
    assert.equal(m.lang, 'be');
    assert(screen(m).includes(label('be', 'failed')));
    assert.equal(readLanguage(dir), 'ru');
    ctl.onSpeed({ speedVehicleCentreOfGravity: 10 });
    await press(0, 'upper');
    assert.equal(m.languageFailed, false);
    assert.equal(m.state, 'error');
    assert(screen(m).includes(translate('be', m.message)));
    press(3, 'help');
    press(2, 'language');
    press(2, 'en');
    assert.equal(m.languageFailed, true);
    assert(screen(m).includes(translate('en', m.message)));
    assert.deepEqual(calls, []);
});

test('partial results retain their warning beside the failed preference on a single line', async t => {
    const { m, press, calls } = fixture(t, {
        read: did => did === 0x4AD3 ? null : demoRead(did),
        persist: () => false,
        faults: null,
    });
    await press(2, 'both');
    assert.equal(m.result.count, 23);
    for (const [i, lang] of languages.entries()) {
        press(3, 'errors0');
        press(2, 'language');
        press(i, lang);
        const footer = screen(m).at(-1);
        assert(screen(m).includes('23 / 24'));
        assert(footer.includes(translate(lang, 'Память ошибок недоступна')));
        assert(footer.includes(label(lang, 'failed')));
    }
    assert.equal(calls.length, 26);
});

test('partial responses keep steps and zero angles, surface each skipped field and use the actual index', async t => {
    const { m, press, calls } = fixture(t, {
        faults: [0x59, 2, 255],
        read: async did => {
            if (did === 0xF150) return Buffer.from('62F1500F26E0', 'hex');
            if (did === 0x4AD3) return [0x7F, 0x22, 0x31];
            if (did === 0x6414) return null;
            if (did === 0x4AD4) return [0x62, 0x4A, 0xD4, 1, 0];
            if (did === 0x6413) return [0x62, 0x64, 0x12, 0, 0];
            const reply = await demoRead(did);
            if ([0x4AD2,0x58D3,0x58D2].includes(did)) reply.fill(0,3);
            return reply;
        },
    });
    await press(2,'both');
    for (const lang of languages) {
        m.lang = lang;
        const summary = screen(m);
        assert.equal(summary.filter(s => s === '0°').length,2);
        assert(summary.includes('320 '+label(lang,'step5')));
        assert(summary.includes('20 / 24'));
        assert(summary.includes(label(lang,'noData')));
        assert(!summary.includes(label(lang,'closed')));
        press(3,'drives');
        assert(screen(m).includes(label(lang,'absentLin')));
        press(0,'counts');
        assert(screen(m).includes(label(lang,'first')));
        press(0,'errors0');
        press(0,'raw');
        const raw = screen(m);
        assert(raw.some(s => s.includes('0F26E0')));
        assert.equal(raw.filter(s=>/^[0-9A-F]{4}$/.test(s) && Object.hasOwn(m.result.missing,s)).length,4);
        for (const [id, error] of [['4AD3','31  '+label(lang,'nrc31')],['6414',label(lang,'noReply')],
            ['4AD4',label(lang,'length')+' 2/1'],['6413',label(lang,'invalid')]]) {
            assert.equal(raw[raw.indexOf(id)+1],error);
        }
        press(3,'summary');
    }
    assert.equal(calls.length,26);
});

test('both channels can show interval samples without turning a command into a position', async t => {
    let second = false;
    const { m, press } = fixture(t, {
        faults: [0x59, 2, 255],
        read: async did => {
            if ([0x4AD2,0x4AD3,0x4ACD,0x6413,0x6414].includes(did)) return null;
            const reply = await demoRead(did);
            if (second && [0x5427,0x5428,0x542D,0x542E].includes(did)) {
                reply[6] += did === 0x5427 || did === 0x542E ? 2 : 1;
            }
            return reply;
        },
    });
    await press(2,'both');
    assert(!screen(m).includes(label('ru','openSamples')));
    second = true;
    await press(2,'both');
    for (const lang of languages) {
        m.lang=lang;
        const summary=screen(m);
        assert.equal(summary.filter(s=>s===label(lang,'openSamples')).length,2);
        assert(!summary.includes(label(lang,'open')));
        assert(!summary.includes(label(lang,'closed')));
        press(3,'drives');
        press(0,'counts');
        const counts = screen(m);
        for (const n of ['33.3%','66.7%']) {
            const percent = lang === 'en' ? n : n.replace('.',',');
            assert(summary.includes(percent));
            assert(counts.includes(percent));
        }
        press(3,'summary');
    }
});

test('SP18 output fallback and PKKS commands are labelled and retain a real zero', async t => {
    for (const cmd of [null, 0x81, 0x01]) {
        const { m, press } = fixture(t, {
            faults: [0x59, 2, 255],
            read: did => {
                if (did === 0x4AD3) return cmd === null ? null : [0x62,0x4A,0xD3,cmd];
                if (did === 0x6414) return [0x62,0x64,0x14,0,0];
                return demoRead(did);
            },
        });
        await press(1,'lower');
        for (const lang of languages) {
            m.lang=lang;
            const summary=screen(m);
            assert(summary.includes(cmd === null ? label(lang,'output')+'   0' :
                label(lang,cmd === 0x81 ? 'requestOpen' : 'requestClose')));
            assert(!summary.includes(label(lang,'closed')));
            assert(!summary.includes(label(lang,'open')));
            press(3,'drives');
            assert(screen(m).includes('0'));
            press(3,'summary');
        }
    }
});

test('index errors identify the failed read and never fall through to a vehicle profile', async t => {
    for (const [reply, message] of [
        [[0x7F,0x22,0x33], '33  Нет доступа'], [[0x62,0xF1,0x50,0x0F,0x24,0x2B], '0F242B']
    ]) {
        const { m, press, calls } = fixture(t, {read: () => reply});
        await press(2,'both');
        assert(screen(m).includes('F150   ·   '+message));
        assert.deepEqual(calls,[0xF150]);
    }
});

test('all rejected fields and a rejected fault read remain inspectable without saving a check', async t => {
    const { m, press, calls } = fixture(t, {
        read: did => did === 0xF150 ? demoRead(did) : [0x7F,0x22,0x22],
        faults:[0x7F,0x19,0x33],
    });
    await press(2,'both');
    assert.equal(m.state,'error');
    assert(screen(m).includes('0 / 24'));
    assert.equal(m.rows.length,0);
    press(3,'errors0');
    assert(screen(m).includes('19 02   ·   33  Нет доступа'));
    press(0,'drives');
    press(0,'counts');
    press(0,'raw');
    assert.equal(screen(m).filter(s=>s==='22  Нет условий').length,24);
    assert.equal(calls.length,26);
});
