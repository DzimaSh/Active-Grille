'use strict';
const mgu = require('./kit/mgu');
const { controller, BUTTONS } = require('./controller');
const { bar, navigate, readLanguage, saveLanguage } = require('./navigation');
const { draw } = require('./view');
const { link } = require('./link');

mgu.run({
    async start(ctx) {
        let version = 1, painted = 0, lastDraw = 0;
        const change = () => { version++; };
        const ctl = controller(ctx, permit => link(ctx.signals,ctx.log,permit),change);
        const m = ctl.model;
        m.lang = readLanguage(ctx.dataDir);
        const home = ctx.spec.screens[0].buttonTexts;
        const ids = BUTTONS.concat('BTN_PAGE');
        const displayed = [];
        const persist = lang => saveLanguage(ctx.dataDir,lang);
        ids.forEach((id, i) => ctx.ui.onClick(id, () => {
            const item = bar(m,home)[i];
            // Ignore an input meant for the previous page while RHMI updates its labels.
            if (displayed[i] && displayed[i].action === item.action) navigate(ctl,item.action,persist,change);
        }));
        ctx.ui.onVisible((screen, value) => {
            if (screen !== 'MAIN') return;
            if (value) displayed.length = 0;
            ctl.visibility(value);
        });
        ctl.visibility(ctx.ui.isVisible('MAIN'));
        if (ctx.onPanic) ctx.onPanic(ctl.panic);
        if (ctx.onLayout) ctx.onLayout(change);
        ctx.signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1',
            {statusCarSpeed2:ctl.onSpeed}, ctx.log, {pollMs:2000})
            .catch(() => ctx.log.warn('Vehicle speed unavailable'));
        ctx.loop('MAIN', 4, async () => {
            const now = Date.now();
            if (painted === version || (now >= lastDraw && now-lastDraw < 125)) return;
            lastDraw = now;
            const stamp = version;
            const items = bar(m,home);
            const cv = ctx.canvas(1600,520);
            draw(cv,m);
            await Promise.all(items.map(async (item,i) => {
                if (!displayed[i] || item.text !== displayed[i].text) {
                    await ctx.ui.text(ids[i],item.text);
                }
            }));
            await ctx.ui.image('MAIN_GFX',cv);
            items.forEach((item,i) => { displayed[i] = item; });
            painted = stamp;
        });
    },
});
