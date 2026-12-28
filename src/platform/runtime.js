'use strict';
const { watchCondition, watchPower, isParked } = require('../vendor/condition');
const panic = require('../vendor/panic');
const { tasu } = require('./tasu');
const { monitor, initial } = require('../diagnostics/monitor');
const { status } = require('../model/status');

function runtime(signals, display, log, language) {
    let visible = false, polling = false, asleep = false, parked = false, closed = false;
    let state = initial(), stopped = false;
    const allowed = () => visible && !asleep && !parked && !stopped && !closed;
    const transport = tasu(signals, log, allowed);
    const observe = monitor(transport.read, snapshot => { state = snapshot; });

    function refresh() {
        if (!visible || closed) return;
        stopped = panic.read().on;
        if (polling !== allowed()) {
            polling = allowed();
            observe(polling);
        }
        const view = polling ? state : Object.assign(initial(), { status: 'paused' });
        display.paint(status(view, Date.now()), language || 'en');
    }
    const subscriptions = [
        watchCondition(signals, log, n => { parked = isParked(n); refresh(); }, { strict: true }),
        watchPower(signals, log, on => { asleep = !on; refresh(); }),
    ];
    function show(on) {
        if (on === visible || closed) return;
        visible = on;
        display.visible(on);
        if (!on) {
            polling = false;
            observe(false);
        } else refresh();
    }
    const tick = setInterval(refresh, 250);
    function close() {
        show(false);
        closed = true;
        clearInterval(tick);
        transport.close();
        display.close();
        subscriptions.forEach(sub => sub.then(s => s && s.shutdown()).catch(() => {}));
    }
    return { show, close };
}

module.exports = { runtime };
