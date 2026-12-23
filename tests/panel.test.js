'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { Display } = require('../kit/runtime/display');
const spec = require('../apps/active_grille/app.json');
const { testButtons, pagingButtons } = require('../apps/active_grille/navigation');
const { drawActions } = require('../apps/active_grille/view');

test('overlay taps follow the visible action and fall back to native rows without touch', async t => {
    // Keep Display disconnected from the renderer socket even on a development machine.
    const old = process.env.MGU_RENDERER;
    process.env.MGU_RENDERER = 'software';
    t.after(() => {
        if (old === undefined) delete process.env.MGU_RENDERER;
        else process.env.MGU_RENDERER = old;
    });
    const ui = { onVisible() {}, isVisible: name => name === 'MAIN', hasFocus: () => true };
    const display = new Display(ui, {info() {}}, spec, { get() {}, onChange() {} }, () => {});
    t.after(() => clearInterval(display.keepTimer));
    const events = [];
    display.gpu = {
        ready:true, visible:true, touch:true, native:true, screen:{w:1920,h:720},
        show(on) { this.visible = on; }, claim() {}, frame() {},
    };
    display.place = {scale:1, full:false};
    display.setPanel(true);
    assert.equal(display.active(),true);

    async function paint(items) {
        const cv = display.canvas(1600,520);
        const captions = [], text = cv.text;
        cv.text = function (caption,...args) {
            captions.push(caption);
            return text.call(this,caption,...args);
        };
        try { drawActions(cv,items,id => events.push(id)); }
        finally { cv.text = text; }
        assert.deepEqual(captions,items.map(item=>item.text),'disabled buttons keep their labels');
        await display.present('MAIN_GFX',cv,() => assert.fail('Unexpected software frame'));
        const enabled = items.filter(item=>item.action !== 'none');
        assert.equal(cv.targets.length,enabled.length);
        if (!enabled.length) return null;
        assert.equal(enabled.length,1);
        const {x,y,w,h} = cv.targets[0];
        return {x,y,w,h};
    }
    const touch = (phase,rect) => display._touch(phase,rect.x+rect.w/2,rect.y+rect.h/2);
    const tap = rect => { touch(1,rect); touch(3,rect); };
    const journal = {lang:'ru',rows:Array(5).fill({})};
    const previous = await paint(pagingButtons({...journal,page:2}));
    const next = await paint(pagingButtons({...journal,page:1}));
    tap(previous); // Previous is disabled on the first page.
    assert.deepEqual(events,[]);
    tap(next);
    assert.deepEqual(events,['BTN_NEXT']);

    assert.ok(previous.x+previous.w <= next.x);
    const ready = {lang:'ru',parked:true,startReady:true};
    const confirm = selection => testButtons({...ready,overlay:'confirm',selection});
    assert.equal(await paint(testButtons({...ready,startReady:false,overlay:'confirm',selection:'upper'})),null);
    tap(previous);
    tap(next);
    assert.deepEqual(events,['BTN_NEXT']);
    const upper = await paint(confirm('upper'));
    assert.deepEqual(upper,previous);
    tap(next); // Stop is visible but disabled until the test starts.
    tap(upper);
    touch(1,upper);
    display._touch(2,upper.x+upper.w,upper.y+upper.h/2);
    touch(3,upper);
    touch(1,upper);
    const lower = await paint(confirm('lower'));
    assert.deepEqual(lower,previous);
    touch(3,lower);
    assert.deepEqual(events,['BTN_NEXT','BTN_START_UPPER']);
    tap(lower);
    touch(1,lower);
    const running = {...ready,selection:'lower',state:'busy',live:{kind:'lower',phase:'running'}};
    const stop = await paint(testButtons(running));
    assert.deepEqual(stop,next);
    touch(3,stop);
    tap(lower); // Start is disabled during a test.
    tap(stop);
    assert.deepEqual(events,['BTN_NEXT','BTN_START_UPPER','BTN_START_LOWER','BTN_STOP']);

    touch(1,stop);
    const stopping = {...running,live:{kind:'lower',phase:'stopping'}};
    assert.equal(await paint(testButtons(stopping)),null);
    touch(3,stop);
    tap(lower);
    tap(stop);
    const result = {...running,state:'done',live:{kind:'lower',phase:'passed'}};
    assert.deepEqual(await paint(testButtons(result)),previous);
    tap(stop);
    assert.equal(events.length,4);
    tap(lower);
    assert.equal(events[4],'BTN_START_LOWER');
    assert.equal(await paint(testButtons({...result,startReady:false})),null);
    tap(lower);
    assert.equal(events.length,5);

    await paint(confirm('upper'));
    display.gpu.touch = false;
    display.setPanel(false);
    display.setPanel(true);
    assert.equal(display.active(),false);
    assert.equal(display.gpu.visible,false);
    tap(upper);
    assert.equal(events.length,5);
    const compact = display.canvas(1600,310);
    compact.clear('#000000');
    let fallback;
    await display.present('MAIN_GFX',compact,(id,cv) => { fallback = [id,cv.w,cv.h]; });
    assert.deepEqual(fallback,['MAIN_GFX',1600,310]);
});
