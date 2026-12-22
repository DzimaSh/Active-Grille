'use strict';
const mgu = require('./kit/mgu');
const { controller, BUTTONS, SCOPES } = require('./controller');
const { draw } = require('./view');
const { link } = require('./link');

mgu.run({
    async start(ctx) {
        let version = 1, painted = 0, lastLabel = 'Далее', lastDraw = 0;
        const change = () => { version++; };
        const ctl = controller(ctx, permit => link(ctx.signals,ctx.log,permit),change);
        BUTTONS.forEach((name, i) => ctx.ui.onClick(name, () => { ctl.run(SCOPES[i]); }));
        ctx.ui.onClick('BTN_PAGE', ctl.next);
        ctx.ui.onVisible((screen, value) => { if (screen==='MAIN') ctl.visibility(value); });
        ctl.visibility(ctx.ui.isVisible('MAIN'));
        if (ctx.onPanic) ctx.onPanic(ctl.panic);
        if (ctx.onLayout) ctx.onLayout(change);
        ctx.signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1',
            {statusCarSpeed2:ctl.onSpeed}, ctx.log, {pollMs:2000})
            .catch(() => ctx.log.warn('Vehicle speed unavailable'));
        ctx.loop('MAIN', 4, async () => {
            const now = Date.now();
            if (painted === version || (now >= lastDraw && now-lastDraw<125)) return;
            lastDraw = now;
            const stamp = version;
            const label = ctl.model.state === 'busy' ? 'Стоп' : 'Далее';
            if (label !== lastLabel) {
                try { await ctx.ui.text('BTN_PAGE',label); lastLabel = label; }
                catch (_) { ctx.log.warn('Bar label unavailable'); }
            }
            const cv = ctx.canvas(1600,520);
            draw(cv,ctl.model);
            await ctx.ui.image('MAIN_GFX',cv);
            painted = stamp;
        });
    },
});
