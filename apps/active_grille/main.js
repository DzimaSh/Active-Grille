'use strict';
const mgu = require('./kit/mgu');
const condition = require('./kit/condition');
const { controller } = require('./controller');
const { bar, navigate, readLanguage, testButtons, pagingButtons } = require('./navigation');
const { label } = require('./labels');
const { draw, testRows, drawActions } = require('./view');
const { link } = require('./link');

mgu.run({
    async start(ctx) {
        let version = 1, painted = 0, lastDraw = 0;
        const change = () => { version++; };
        const ctl = controller(ctx, permit => link(ctx.signals,ctx.log,permit),change);
        const m = ctl.model;
        m.lang = readLanguage(ctx.dataDir);
        const screen = ctx.spec.screens[0];
        const ids = screen.buttons.map(button => button[0]);
        const actions = screen.contentRows.filter(row=>row[0]==='twocol').map(row=>row[1]);
        const buttons = () => bar(m,screen.buttonTexts);
        let displayed = new Map(), confirmed, rows, graphicVisible, generation = 0;
        const inFront = () => ctx.ui.isVisible('MAIN') && ctx.ui.hasFocus('MAIN');
        let panelFocus = null, renderedActions = new Map();
        function activate(id) {
            if (!inFront()) return;
            const button = testButtons(m).concat(pagingButtons(m)).find(b=>b.id === id);
            if (!button || button.action === 'none') return;
            if (button.action === 'start' && confirmed !== id) return;
            if (button.action !== 'stop' && renderedActions.get(id) !== button.action) return;
            confirmed = null;
            navigate(ctl,button.action,change);
        }
        actions.forEach(id => {
            ctx.ui.onClick(id,()=>activate(id));
            // The controller still focuses the underlying native rows.
            const item = ctx.ui.comp(id);
            if (item && item.on) item.on('focus',ev=>{
                if (!ev || typeof ev.value !== 'boolean') return;
                if (ev.value) panelFocus = id;
                else if (panelFocus === id) panelFocus = null;
                change();
            });
        });
        ids.forEach(id => ctx.ui.onClick(id, () => {
            if (!inFront()) return;
            const item = buttons().find(b => b.id === id);
            if (!item || item.action === 'none') return;
            const seen = displayed.get(id);
            const stopping = item.action === 'stopAndBack';
            if (!stopping && (!seen || seen.action !== item.action)) return;
            confirmed = null;
            navigate(ctl,item.action,change);
        }));
        // On ID7 the controller follows native List actions. Keep labels
        // in the right column, below the warnings, readings or compact table.
        async function content(graphic, next, controls, caption) {
            if (graphicVisible !== graphic) {
                await ctx.ui.visible('MAIN_GFX',graphic);
                graphicVisible = graphic;
            }
            await Promise.all(screen.contentRows.map(async ([kind,id])=>{
                const shown = next[id] != null;
                const changed = !rows || (rows[id] != null) !== shown;
                if (kind === 'twocol') {
                    const control = controls.find(b=>b.id===id);
                    const enabled = shown && control.action !== 'none';
                    const wasEnabled = renderedActions.has(id) && renderedActions.get(id)!=='none';
                    if (!enabled && (changed || wasEnabled)) await ctx.ui.enabled(id,false);
                    if (shown && (changed || caption !== rows.caption)) {
                        await ctx.ui.text(id,caption,0,'Text1stCol');
                    }
                    if (shown && (changed || rows[id] !== next[id])) {
                        await ctx.ui.text(id,next[id],0,'Text2ndCol');
                    }
                    if (changed) await ctx.ui.visible(id,shown);
                    if (enabled && (changed || !wasEnabled)) await ctx.ui.enabled(id,true);
                } else {
                    if (shown && (changed || rows[id] !== next[id])) await ctx.ui.text(id,next[id]);
                    if (changed) await ctx.ui.visible(id,shown);
                }
            }));
            rows = Object.assign(next,{caption});
        }
        function visibility(name) {
            if (name !== 'MAIN') return;
            generation++;
            panelFocus = null;
            rows = graphicVisible = undefined;
            renderedActions.clear();
            displayed = new Map();
            confirmed = null;
            const shown = ctx.ui.isVisible(name);
            ctl.visibility(shown && ctx.ui.hasFocus(name),shown);
        }
        ctx.ui.onVisible(visibility);
        ctx.ui.onFocus(visibility);
        visibility('MAIN');
        if (ctx.onPanic) ctx.onPanic(ctl.panic);
        if (ctx.onShutdown) ctx.onShutdown(ctl.shutdown);
        if (ctx.onLayout) ctx.onLayout(change);
        ctl.start();
        function watch(iface,handlers,onUnavailable) {
            ctx.signals.watch(iface,'1',handlers,ctx.log,{pollMs:2000,onUnavailable})
                .catch(() => { onUnavailable(); ctx.log.warn(iface+' unavailable'); });
        }
        watch('de.bmw.infotainment.vehicle.Vehicle2',{statusCarSpeed2:ctl.onSpeed},()=>ctl.onSpeed(null));
        watch('de.bmw.infotainment.vehicle.CDS',{statusEngineSpeed2:ctl.onRpm},()=>ctl.onRpm(null));
        // The general sleep guard deduplicates unchanged values. Tests need
        // fresh samples, even if the car has stayed in the same state.
        const ignition = {};
        condition.FIELDS.forEach(field=>{
            ignition[field] = v=>ctl.onCondition(field,condition.fromValue(v,true));
        });
        watch(condition.IFACE,ignition,()=>ctl.onCondition(null));
        ctx.loop('MAIN', 4, async () => {
            const now = Date.now();
            if (painted === version || (now >= lastDraw && now-lastDraw < 125)) return;
            lastDraw = now;
            const stamp = version, session = generation;
            const items = new Map(buttons().map(b=>[b.id,b]));
            const tests = testButtons(m);
            const next = testRows(m,tests);
            const controls = tests.length ? tests : pagingButtons(m);
            if (!tests.length) controls.forEach(b=>{ next[b.id]=b.text; });
            const caption = tests.length ? label(m.lang,m.selection || (m.live && m.live.kind) || 'test') :
                controls.length ? label(m.lang,items.get('BTN_LOG').selected?'log':'errors') : '';
            const panel = controls.length>0;
            ctx.display.setPanel(panel);
            const cv = tests.length ? null : draw(ctx.canvas(1600,panel ? 310 : 520),m);
            const overlay = panel && ctx.display.active() ?
                drawActions(draw(ctx.canvas(1600,520),m),controls,activate,panelFocus) : null;
            // Never rebuild the bar or rewrite its text on telemetry updates.
            await Promise.all(ids.map(async id => {
                const prev = displayed.get(id), item = items.get(id);
                if (!item) {
                    if (prev || !displayed.size) await ctx.ui.visible(id,false);
                    return;
                }
                if (!prev) await ctx.ui.text(id,item.text);
                if (!prev || (prev.action === 'none') !== (item.action === 'none')) {
                    await ctx.ui.enabled(id,item.action !== 'none');
                }
                if (!prev || prev.selected !== item.selected) {
                    await ctx.ui.checked(id,item.selected);
                }
                if (!prev) await ctx.ui.visible(id,true);
            }));
            await content(!tests.length,next,controls,caption);
            if (cv) await ctx.ui.image('MAIN_GFX',cv);
            if (session !== generation) return;
            if (overlay) await ctx.ui.image('MAIN_GFX',overlay);
            if (session !== generation) return;
            renderedActions = new Map(controls.map(b=>[b.id,b.action]));
            displayed = items;
            const start = tests.find(b=>b.action==='start');
            confirmed = start && stamp === version ? start.id : null;
            painted = stamp;
        });
    },
});
