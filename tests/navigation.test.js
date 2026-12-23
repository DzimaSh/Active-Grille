'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { Canvas } = require('../kit/runtime/canvas');
const { controller } = require('../apps/active_grille/controller');
const { demoRead } = require('../apps/active_grille/diagnostics');
const { bar, testButtons, pagingButtons, current, navigate, readLanguage } = require('../apps/active_grille/navigation');
const { label, languages } = require('../apps/active_grille/labels');
const { translate } = require('../apps/active_grille/messages');
const { draw, testRows, drawActions } = require('../apps/active_grille/view');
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
    ctl.onCondition('VehicleCondition',7);
    ctl.onRpm({actualValueRPMEngineCrankshaft:0});
    const m = ctl.model;
    m.lang = readLanguage(dir);
    const buttons = () => bar(m, home);
    const go = action => navigate(ctl, action, () => {});
    function press(index, expected) {
        const items = buttons();
        assert.equal(new Set(items.map(item=>item.id)).size, items.length);
        assert.equal(items[index].action, expected, current(m) + ', button ' + index);
        return go(items[index].action);
    }
    function pageButton(index, expected) {
        const items = pagingButtons(m);
        assert.deepEqual(items.map(item=>item.id),['BTN_PREVIOUS','BTN_NEXT']);
        assert.equal(items[index].action,expected);
        assert.equal(buttons().length,7);
        assert.equal(buttons().some(b=>items.some(item=>item.id===b.id)),false);
        go(items[index].action);
    }
    return { dir, calls, m, ctl, buttons, press, pageButton, go, read: () => ctl.run('both') };
}

function expectActions(m,kind,start='none',stop='none') {
    const buttons = testButtons(m);
    assert.deepEqual(buttons,[
        {id:'BTN_START_'+kind.toUpperCase(),text:label(m.lang,'start'),action:start},
        {id:'BTN_STOP',text:label(m.lang,'stop'),action:stop},
    ]);
    return buttons;
}

// Use the runtime's real font metrics without rasterising every full-screen frame.
const metrics = new Canvas(8, 8);
function screen(m, height = 520) {
    const entries = [], lines = [];
    const compact = height === 310;
    let controls = false;
    const cv = {
        w:1600, h:height,
        clear() {}, gradientRect() {}, polyline() {}, quad() {},
        fillRect(x,y,w,h) {
            if (compact && h === 2 && w >= 1400) lines.push(y);
        },
        textWidth: metrics.textWidth.bind(metrics),
        text(s, x, y, size, color, options) {
            assert.equal(typeof s, 'string');
            const width = metrics.textWidth(s, size, options);
            const left = options.align === 'right' ? x-width : options.align === 'center' ? x-width/2 : x;
            const right = left + width;
            const where = m.lang + ' ' + current(m) + ' / ' + height + ' ' + s;
            assert(size >= 24 && left >= 64 && right <= 1536, where+' size '+size);
            assert(y-size >= (compact ? 12 : 14) && y <= (compact ? 303 : controls ? 505 : 475), where+' y='+y);
            for (const other of entries) {
                if (y-size < other.y + 3 && other.y-other.size < y + 3) {
                    assert(right <= other.left || left >= other.right, where + ' overlaps ' + other.s);
                }
            }
            entries.push({ s, left, right, y, size });
        },
    };
    draw(cv,m);
    const content = entries.map(item=>item.s);
    if (compact) {
        for (const line of lines) for (const entry of entries) {
            assert(entry.y < line || entry.y-entry.size >= line+2,entry.s+' crosses separator at '+line);
        }
    } else {
        controls = true;
        const actions = testButtons(m);
        drawActions(cv,actions.length ? actions : pagingButtons(m));
    }
    return content;
}

test('one bar keeps its captions before, during and after a scan and restores a saved language', async t => {
    const { m, calls, dir, buttons, press, read } = fixture(t);
    assert.equal(m.lang, 'ru');
    assert.deepEqual(languages, ['ru', 'be', 'en']);
    for (const lang of languages) {
        fs.writeFileSync(path.join(dir, 'language.txt'), lang);
        m.lang = readLanguage(dir);
        assert.equal(m.lang,lang);
        assert.deepEqual(buttons().map(b=>b.text),home[lang].slice(0,7));
        assert.equal(buttons()[0].id,'BTN_STATUS');
        assert.deepEqual(buttons().filter(b=>b.selected),[buttons()[0]]);
        assert.deepEqual(pagingButtons(m),[]);
        press(5, 'log');
        assert.deepEqual(pagingButtons(m),[]);
        assert.deepEqual(buttons().filter(b=>b.selected),[buttons()[5]]);
        assert(screen(m).includes(label(lang, 'empty')));
        press(0, 'summary');
        assert(screen(m).includes(label(lang, 'summary')));
    }
    fs.writeFileSync(path.join(dir, 'language.txt'), 'xx');
    assert.equal(readLanguage(dir), 'ru');
    assert.deepEqual(calls, []);
    const captions = () => buttons().map(b=>[b.id,b.text]);
    const initial = captions();
    await read();
    for (const [i,page] of [[1,'errors0'],[3,'drives'],[4,'counts'],[5,'log'],[6,'raw']]) {
        press(i,page);
        assert.equal(buttons()[0].id,'BTN_STATUS');
        assert.deepEqual(captions(),initial);
        assert.deepEqual(buttons().filter(b=>b.selected),[buttons()[i]]);
        press(i,page);
        assert.equal(current(m),page);
        press(0, 'summary');
        assert.deepEqual(buttons().filter(b=>b.selected),[buttons()[0]]);
    }
    assert.equal(calls.length,26);
});

test('all fault pages, counters, raw data and eight history rows fit in every language', async t => {
    let check = 0;
    const { m, calls, buttons, press, pageButton, read } = fixture(t, {
        read(did) {
            if (did === 0x58D3) return [0x62, 0x58, 0xD3, 0, ++check * 2 + 1];
            if ([0x4AD2, 0x4AD3, 0x4AD0].includes(did)) return [0x62, 0x4A, did & 255, 7];
            return demoRead(did);
        },
    });
    for (let i = 0; i < 8; i++) await read();
    assert.equal(m.rows.length, 8);
    assert.equal(calls.length, 8 * 26);
    const sample = m.result;
    const original = calls.slice();
    for (const lang of languages) {
        m.lang = lang;
        assert.equal(current(m), 'summary');
        assert.equal(m.result, sample);
        const summary = screen(m);
        assert(summary.includes(label(lang, 'conflict')));
        assert(summary.some(line=>line.startsWith(translate(lang,'Ошибка системы жалюзи'))));
        assert(summary.includes(translate(lang, 'Питание привода вне нормы · Блокировка · Обледенение')));
        assert(summary.includes(translate(lang, 'Электрическая ошибка PKKS · Блокировка PKKS')));
        press(1, 'errors0');
        for (let page = 0; page < 3; page++) {
            const text = screen(m);
            const compact = screen(m,310);
            assert.deepEqual(buttons().filter(b=>b.selected),[buttons()[1]]);
            press(1,'errors'+page*5);
            assert.equal(current(m),'errors'+page*5);
            assert(text.includes((page + 1) + ' / 3'));
            assert.deepEqual(text.filter(s => /^[0-9A-F]{6}$/.test(s)),
                codes.slice(5 * page, 5 * page + 5).map(code => code.toString(16).toUpperCase()));
            assert.deepEqual(compact.filter(s => /^[0-9A-F]{6}$/.test(s)),text.filter(s => /^[0-9A-F]{6}$/.test(s)));
            for (const fault of sample.faults.slice(5 * page, 5 * page + 5)) {
                assert(text.includes(translate(lang, fault.label)));
                assert(text.includes(translate(lang, fault.status)));
                assert(compact.includes(translate(lang, fault.label)));
                assert(compact.includes(translate(lang, fault.status)));
            }
            if (page) {
                pageButton(0,'errors'+(page-1)*5);
                pageButton(1,'errors'+page*5);
            } else pageButton(0,'none');
            if (page < 2) {
                assert.equal(pagingButtons(m)[1].text, label(lang, 'next'));
                pageButton(1, 'errors' + (page + 1) * 5);
            }
        }
        pageButton(1,'none');
        press(3, 'drives');
        assert.deepEqual(pagingButtons(m),[]);
        assert(screen(m).some(s=>s.includes('HW A   SW 3')));
        press(4, 'counts');
        assert(screen(m).includes(label(lang, 'noSamples')));
        press(6, 'raw');
        const raw = screen(m);
        for (const key of Object.keys(sample.raw)) {
            if (key === 'F150') assert(raw.some(s => s.includes(sample.index)));
            else assert(raw.includes(key));
        }
        press(1, 'errors0');
        press(3, 'drives');
        press(5, 'log');
        const separator = lang === 'en' ? '.' : ',';
        for (let p = 0; p < 2; p++) {
            const text = screen(m);
            const compact = screen(m,310);
            assert(text.includes((p + 1) + ' / 2'));
            const first = 8 - p * 4;
            assert.deepEqual(text.filter(s => s.endsWith('°')),
                [0, 1, 2, 3].map(offset => (first - offset) + separator + '5°'));
            assert.deepEqual(compact.filter(s=>s.endsWith('°')),text.filter(s=>s.endsWith('°')));
            assert.equal(current(m), p ? 'older' : 'log');
            assert.deepEqual(buttons().filter(b=>b.selected),[buttons()[5]]);
            press(5,p ? 'older' : 'log');
            assert.equal(current(m),p ? 'older' : 'log');
            pageButton(p ? 1 : 0,'none');
            pageButton(p ? 0 : 1, p ? 'log' : 'older');
        }
        press(0, 'summary');
        assert.equal(current(m), 'summary');
        assert.deepEqual(calls, original);
    }
});

test('pagination appears only after four history rows or five faults and never enters the bar', async t => {
    const { m,buttons,press,read } = fixture(t);
    await read();
    const ids = ['BTN_STATUS','BTN_FAULTS','BTN_TEST','BTN_DRIVES','BTN_COUNTS','BTN_LOG','BTN_RAW'];
    const faults = m.result.faults;
    for (const [tab,page,limit] of [[1,'errors0',5],[5,'log',4]]) {
        press(tab,page);
        for (const count of [limit,limit+1,limit]) {
            if (page === 'log') m.rows = Array(count).fill(m.rows[0]);
            else m.result.faults = faults.slice(0,count);
            assert.deepEqual(buttons().map(b=>b.id),ids);
            assert.deepEqual(buttons().filter(b=>b.selected),[buttons()[tab]]);
            assert.equal(pagingButtons(m).length,count > limit ? 2 : 0);
        }
        press(0,'summary');
    }
});

test('a missing fault response is distinct from an empty list', async t => {
    for (const faults of [null, [0x59, 2, 255]]) {
        const { m, press, calls, read } = fixture(t, { faults });
        await read();
        if (faults) {
            press(3, 'drives');
            press(4, 'counts');
            press(1, 'errors0');
        } else press(1, 'errors0');
        assert(screen(m).includes(label('ru', faults ? 'noCodes' : 'noMemory')));
        assert.deepEqual(pagingButtons(m),[]);
        press(0, 'summary');
        assert.equal(calls.length, 26);
    }
});

test('only the test menu separates shutters and it requires confirmation', async t => {
    for (const [index, scope] of ['upper', 'lower'].entries()) {
        const { m, press, calls, go } = fixture(t);
        for (const lang of languages) {
            m.lang = lang;
            go('start');
            go(scope);
            assert.equal(current(m),'summary');
            assert(screen(m).includes(label(lang,'top')));
            assert(screen(m).includes(label(lang,'bottom')));
            assert.deepEqual(testButtons(m),[]);
            press(2, 'test');
            assert.deepEqual(testButtons(m),[]);
            assert(screen(m).includes(label(lang,'choose')));
            press(index+1,scope);
            assert.equal(current(m),'confirm');
            assert(screen(m).includes(label(lang,scope)));
            assert(screen(m).includes(label(lang,'hands')));
            const actions = expectActions(m,scope,'start');
            const rows = testRows(m,actions);
            assert.deepEqual(Object.keys(rows).sort(),
                [actions[0].id,'BTN_STOP','TEST_PHASE','TEST_PARK','TEST_CLEAR'].sort());
            for (const action of actions) assert.equal(rows[action.id],action.text);
            assert(rows.TEST_PHASE.includes(label(lang,scope)));
            assert.equal(rows.TEST_PARK,label(lang,'ignitionReady'));
            assert.equal(rows.TEST_CLEAR,label(lang,'hands'));
            assert.deepEqual(pagingButtons(m),[]);
            press(0, 'summary');
            assert.deepEqual(testButtons(m),[]);
            assert(!m.selection);
        }
        assert.deepEqual(calls, []);
    }
});

test('Stop interrupts a pending read, ignores stale navigation and never saves a sample', async t => {
    for (const lang of languages) {
        let resume;
        const { m, press, calls, go, buttons, read } = fixture(t, {
            read: () => new Promise(resolve => { resume = resolve; }),
        });
        m.lang = lang;
        const pending = read();
        assert.equal(m.state, 'busy');
        assert.deepEqual(buttons().map(b=>b.id),['BTN_BACK','BTN_UPPER','BTN_LOWER']);
        const stop = {id:'BTN_STOP',text:label(lang,'stop'),action:'stop'};
        assert.deepEqual(testButtons(m),[stop]);
        go('start');
        press(1, 'none');
        press(2, 'none');
        go('language');
        go('log');
        assert.equal(current(m), 'summary');
        go(stop.action);
        resume(await demoRead(0xF150));
        await pending;
        assert.equal(m.state, 'error');
        assert.deepEqual(testButtons(m),[]);
        assert(screen(m).includes(translate(lang, 'Чтение остановлено. Результаты не сохранены.')));
        assert.equal(m.result, null);
        assert.deepEqual(m.rows, []);
        assert.deepEqual(calls, [0xF150]);
    }
});

test('moving and missing speed leave monitoring selectable and test disabled', async t => {
    const { m, ctl, buttons, press, go, calls, read } = fixture(t);
    await read();
    const before = calls.length;
    for (const value of [64, null, 65535]) {
        ctl.onSpeed({ speedVehicleCentreOfGravity: value });
        assert.equal(buttons()[2].action, 'none');
        go('test');
        go('upper');
        go('start');
        assert.equal(current(m), 'summary');
        assert.deepEqual(testButtons(m),[]);
        press(3, 'drives');
        press(0, 'summary');
    }
    assert.equal(calls.length,before);
});

test('the test bar does not change order on selection and requires confirmation for each shutter', t => {
    const { buttons, press, ctl, calls, m } = fixture(t);
    press(2, 'test');
    const captions = () => buttons().map(b=>b.text);
    assert.deepEqual(captions(),['Назад','Верхние','Нижние']);
    assert.deepEqual(testButtons(m),[]);
    for (const [i,side] of [[1,'upper'],[2,'lower']]) {
        press(i,side);
        expectActions(m,side,'start');
        for (const guard of [{parked:false},{startReady:false},{startReady:undefined},{stopUnknown:true}]) {
            expectActions({...m,...guard},side);
        }
        assert.deepEqual(captions(),['Назад','Верхние','Нижние']);
        assert(buttons()[i].selected);
    }
    ctl.onSpeed({speedVehicleCentreOfGravity:64});
    assert.equal(current(m),'summary');
    assert.equal(m.selection,null);
    assert.deepEqual(testButtons(m),[]);
    assert.deepEqual(calls,[]);
});

test('power and RPM changes affect Start without replacing the selected pair of buttons', t => {
    const { ctl,m,go,calls } = fixture(t);
    go('test');
    go('lower');
    expectActions(m,'lower','start');
    for (const change of [
        () => ctl.onCondition('VehicleCondition',8),
        () => ctl.onCondition(null),
        () => ctl.onRpm({actualValueRPMEngineCrankshaft:100}),
        () => ctl.onRpm(null),
    ]) {
        change();
        const actions = expectActions(m,'lower');
        const rows = testRows(m,actions);
        assert.equal(rows.TEST_PARK,label(m.lang,m.startBlock));
        assert.equal(rows.BTN_START_LOWER,label(m.lang,'start'));
        assert.equal(rows.BTN_STOP,label(m.lang,'stop'));
        go('start');
        assert.equal(current(m),'confirm');
        assert.deepEqual(calls,[]);
        ctl.onCondition('VehicleCondition',7);
        ctl.onRpm({actualValueRPMEngineCrankshaft:0});
        expectActions(m,'lower','start');
        assert.deepEqual(calls,[]);
    }
});

test('Start and Stop stay in place during speed loss, stopping and the final result', t => {
    const { m,buttons } = fixture(t);
    for (const lang of languages) {
        m.lang=lang;
        m.selection='lower';
        m.state='busy';
        for (const phase of ['checking','running','stopping']) {
            m.live={kind:'lower',phase};
            m.parked=phase!=='stopping';
            assert.deepEqual(buttons().map(b=>b.id),['BTN_BACK','BTN_UPPER','BTN_LOWER']);
            assert.deepEqual(buttons().map(b=>b.action),['stopAndBack','none','none']);
            const actions = expectActions(m,'lower','none',phase==='stopping' ? 'none' : 'stop');
            const rows = testRows(m,actions);
            assert.deepEqual(Object.keys(rows).sort(),
                ['BTN_START_LOWER','BTN_STOP','TEST_PHASE','TEST_VALUES','TEST_RECENT'].sort());
            for (const action of actions) assert.equal(rows[action.id],action.text);
            assert(rows.TEST_PHASE.includes(label(lang,'lower')));
            assert(rows.TEST_VALUES.includes(label(lang,'target')));
            assert.equal(rows.TEST_RECENT,label(lang,'hands'));
            if (phase === 'running') expectActions({...m,parked:false,startReady:false},'lower','none','stop');
            screen(m);
        }
        m.state='done';
        m.live.phase='stopped';
        expectActions(m,'lower');
        m.parked=true;
        const actions = expectActions(m,'lower','start');
        const rows = testRows(m,actions);
        assert.deepEqual(Object.keys(rows).sort(),
            ['BTN_START_LOWER','BTN_STOP','TEST_PHASE','TEST_VALUES','TEST_RECENT'].sort());
        expectActions({...m,startReady:false},'lower');
        expectActions({...m,stopUnknown:true},'lower');
        screen(m);
    }
});

test('native test rows stay inside the ID7 content area with three commands', () => {
    const record = {angle:359.9,target:359.9,time:Date.now()};
    for (const lang of languages) {
        const live = {kind:'upper',phase:'running',record,time:record.time,changes:[record,record,record]};
        const ready = {lang,parked:true,startReady:true,rows:[],page:0};
        const done = {...ready,selection:'upper',live:{...live,phase:'passed'},state:'done'};
        for (const m of [{...ready,overlay:'confirm',selection:'lower'}, {...ready,live,state:'busy'}, done,
            {...done,stopUnknown:true,live:{...live,phase:'stopUnknown'}},
            {...done,parked:false}, {...done,startReady:false,startBlock:'noRpm'}]) {
            const rows = testRows(m,testButtons(m));
            assert.equal(Object.keys(rows).length,5);
            if (m.stopUnknown) {
                assert.equal(rows.TEST_VALUES,label(lang,'stopUnconfirmed'));
                assert.equal(rows.TEST_RECENT,label(lang,'hands'));
            } else if (m.live && m.startReady && m.parked) assert(rows.TEST_RECENT.includes(label(lang,'recent')));
            screen(m);
            for (const text of Object.values(rows)) {
                const width = metrics.textWidth(text,40,{font:'label',literal:true}) * 1.465;
                assert(width <= 1472,lang+' '+text+' '+width);
            }
        }
    }
});

test('a result alone cannot approve a restart without the same explicit selection', t => {
    const { m,buttons,go,calls,ctl } = fixture(t);
    const requested = [];
    ctl.run = kind => requested.push(kind);
    m.live = { kind:'upper', phase:'passed' };
    m.state = 'done';
    assert.deepEqual(buttons().map(b=>b.action),['summary','upper','lower']);
    expectActions(m,'upper');
    go('start');
    assert.deepEqual(calls,[]);
    m.selection='lower';
    assert.deepEqual(testButtons(m).map(b=>b.action),['none','none']);
    go('start');
    assert.deepEqual(calls,[]);
    assert.deepEqual(requested,[]);
    m.selection='upper';
    expectActions(m,'upper','start');
    go('start');
    assert.deepEqual(requested,['upper']);
    go('lower');
    assert.equal(current(m),'confirm');
    expectActions(m,'lower','start');
    go('summary');
    go('start');
    assert.deepEqual(testButtons(m),[]);
    assert.deepEqual(calls,[]);
    assert.deepEqual(requested,['upper']);
});

test('partial responses keep steps and zero angles, surface each skipped field and use the actual index', async t => {
    const { m, press, calls, read } = fixture(t, {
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
    await read();
    for (const lang of languages) {
        m.lang = lang;
        const summary = screen(m);
        assert(!summary.includes('0°'));
        assert(!summary.some(s=>s.includes('320')));
        assert(!summary.some(s=>s.includes('20 / 24')));
        assert(summary.includes(label(lang,'unknown')));
        assert(!summary.includes(label(lang,'closed')));
        press(3, 'drives');
        assert(screen(m).includes(label(lang,'absentLin')));
        assert(screen(m).includes('320'));
        assert.equal(screen(m).filter(s=>s==='0°').length,2);
        press(4, 'counts');
        assert(screen(m).includes(label(lang,'first')));
        press(1, 'errors0');
        press(6, 'raw');
        const raw = screen(m);
        assert(raw.some(s => s.includes('0F26E0')));
        assert.equal(raw.filter(s=>/^[0-9A-F]{4}$/.test(s) && Object.hasOwn(m.result.missing,s)).length,4);
        for (const [id, error] of [['4AD3','31  '+label(lang,'nrc31')],['6414',label(lang,'noReply')],
            ['4AD4',label(lang,'length')+' 2/1'],['6413',label(lang,'invalid')]]) {
            assert.equal(raw[raw.indexOf(id)+1],error);
        }
        press(0, 'summary');
    }
    assert.equal(calls.length,26);
});

test('interval shares appear only on Counters, never as positions or commands', async t => {
    let second = false;
    const { m, press, read } = fixture(t, {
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
    await read();
    assert(!screen(m).some(s=>s.includes('%')));
    second = true;
    await read();
    for (const lang of languages) {
        m.lang=lang;
        const summary=screen(m);
        assert(!summary.some(s=>s.includes('%')));
        assert(!summary.includes(label(lang,'open')));
        assert(!summary.includes(label(lang,'closed')));
        press(3, 'drives');
        press(4, 'counts');
        const counts = screen(m);
        for (const n of ['33.3%','66.7%']) {
            const percent = lang === 'en' ? n : n.replace('.',',');
            assert(!summary.includes(percent));
            assert(counts.includes(percent));
        }
        press(0, 'summary');
    }
});

test('only details show numeric outputs and requests, including zero', async t => {
    for (const cmd of [null, 0x81, 0x01]) {
        const { m, press, read } = fixture(t, {
            faults: [0x59, 2, 255],
            read: did => {
                if (did === 0x4AD3) return cmd === null ? null : [0x62,0x4A,0xD3,cmd];
                if (did === 0x6414) return [0x62,0x64,0x14,0,0];
                return demoRead(did);
            },
        });
        await read();
        for (const lang of languages) {
            m.lang=lang;
            const summary=screen(m);
            assert(!summary.some(s=>s.includes('SP18')));
            assert(summary.includes(label(lang,'unknown')));
            press(3, 'drives');
            assert(screen(m).includes('0'));
            if (cmd !== null) assert(screen(m).includes(label(lang,cmd===0x81?'cmdOpen':'cmdClose')));
            press(0, 'summary');
        }
    }
});

test('index errors identify the failed read and never fall through to a vehicle profile', async t => {
    for (const [reply, message] of [
        [[0x7F,0x22,0x33], '33  Нет доступа'], [[0x62,0xF1,0x50,0x0F,0x24,0x2B], '0F242B']
    ]) {
        const { m, press, calls, read } = fixture(t, {read: () => reply});
        await read();
        assert(screen(m).includes('F150   ·   '+message));
        assert.deepEqual(calls,[0xF150]);
    }
});

test('all rejected fields and a rejected fault read remain inspectable without saving a check', async t => {
    const { m, press, calls, read } = fixture(t, {
        read: did => did === 0xF150 ? demoRead(did) : [0x7F,0x22,0x22],
        faults:[0x7F,0x19,0x33],
    });
    await read();
    assert.equal(m.state,'error');
    assert(screen(m).includes(translate('ru',m.message)));
    assert.equal(m.rows.length,0);
    press(1, 'errors0');
    assert(screen(m).includes('19 02   ·   33  Нет доступа'));
    press(3, 'drives');
    press(4, 'counts');
    press(6, 'raw');
    assert.equal(screen(m).filter(s=>s==='22  Нет условий').length,24);
    assert.equal(calls.length,26);
});

test('show live commands only on demand without restarting the watch', async t=>{
    const { m,press,calls, read } = fixture(t);
    await read();
    const sample = {...m.result,lin:false,upper:{state:'unknown',issues:[]},command:null,
        targetSteps:10000,outputs:[8000,11560],faults:null,observed:['closed','open']};
    m.sample=sample;
    m.auto='online';
    const before = calls.length;
    for (const lang of languages) {
        m.lang=lang;
        const values = screen(m);
        assert(values.includes(label(lang,'open')) && values.includes(label(lang,'closed')));
        assert.equal(values.filter(s=>s===label(lang,'estimated')).length,2);
        assert(!values.some(v=>/SP18|10 000|11 560|8 000/.test(v)));
        press(3, 'drives');
        const details = screen(m);
        for (const v of ['8 000','11 560','10 000']) assert(details.includes(v));
        press(0, 'summary');
        assert.deepEqual(screen(m),values);
    }
    assert.equal(calls.length,before);
});

test('live tables and test messages fit the ID7 margins in all languages', async t=>{
    const { m,press, read } = fixture(t);
    await read();
    const record = {targetSteps:65535,steps:65535,target:359.9,angle:359.9};
    const changes = Array.from({length:3},()=>({...record,time:m.result.time}));
    for (const lang of languages) {
        m.lang=lang;
        m.demo=true;
        const sample = {...m.result,faults:null,steps:65535,targetSteps:65535,
            upper:{state:'unknown',issues:[]},outputs:[65535,65535],command:null};
        m.sample=sample;
        m.auto='online';
        press(3, 'drives');
        assert(screen(m).includes(label(lang,'drives')));
        press(0, 'summary');
        for (const kind of ['upper','lower']) {
            m.live={kind,time:m.result.time,record,changes,phase:'running'};
            m.state='busy';
            assert(screen(m).includes(label(lang,'recent')));
            m.state='done';
            for (const phase of ['noDrive','engineOn','failed','stopUnknown','resultError','passed','conditions',
                'speedLost','timedOut','linkError','profileError','notStarted','startError','aborted','noResult']) {
                m.live.phase=phase;
                m.live.problem={reason:'negative',code:'31'};
                screen(m);
                screen({...m,live:{...m.live,record:null}});
            }
        }
        m.live=null;
    }
});

test('summary counts unique codes per section and separates system faults, active first', async t=>{
    const faults=[0x59,2,255];
    for (const [id,flags] of [[0x138207,8],[0x138206,1],[0x138803,1],[0x138205,1],
        [0x138219,8],[0x21B048,8],[0x138221,1],[0x138206,8]]) {
        faults.push(id>>16,(id>>8)&255,id&255,flags);
    }
    const { m,press,pageButton,buttons,calls, read } = fixture(t,{faults});
    await read();
    const before=calls.length;
    const values=screen(m);
    assert.equal(buttons()[1].text,'Ошибки');
    assert(values.includes('Активных ошибок   4'));
    assert(values.includes('1 ошибка') && values.includes('2 ошибки'));
    assert(!values.some(v=>v.includes('сохранена')));
    assert(values.some(s=>s.includes('Система') && s.includes('1 ошибка')));
    press(1, 'errors0');
    assert(screen(m).includes('Всего   7      ·      Активных   4'));
    assert.deepEqual(screen(m).filter(s=>/^[0-9A-F]{6}$/.test(s)),['138206','138803','138205','138221','138207']);
    pageButton(1,'errors5');
    assert.deepEqual(screen(m).filter(s=>/^[0-9A-F]{6}$/.test(s)),['138219','21B048']);
    pageButton(0,'errors0');
    for (const active of [true,false]) {
        m.result.faults.forEach(f=>{f.active=active;});
        assert(screen(m).includes(active ? 'Активных ошибок   7' : 'Всего   7      ·      Активных   0'));
    }
    press(0, 'summary');
    assert(screen(m).includes('Активных ошибок   0'));
    assert.equal(calls.length,before);
});
