'use strict';

// Map one application entry to one passive RHMI state. The head unit owns
// BACK and the controller. Opening an entry never implies permanent focus.
async function start(app, entry, createRuntime, log, exit) {
    let session, retry, opening, closed = false;
    const register = method => Promise.resolve().then(() => !closed && app[method]())
        .catch(e => log.warn(method + ': ' + e.message));
    const active = () => register('registerActive');
    app.on('appStatusProxyReady', active);
    app.on('shutdown', () => {
        closed = true;
        clearTimeout(retry);
        if (session) session.close();
        setTimeout(exit, 200);
    });
    await app.start();
    if (closed) return;
    active();
    const rhmi = app.rhmiApplication;
    if (!rhmi) throw new Error('Missing RHMI application');
    const main = rhmi.getByName('MAIN');
    if (!main || !rhmi.getByName('MAIN_GFX')) throw new Error('Missing status screen');
    session = createRuntime(rhmi);
    let shown = false, focused = true, transitions = 0;
    function visible(on) {
        if (closed) return;
        transitions++;
        if (on && !shown) focused = true;
        shown = on;
        session.show(shown && focused);
    }
    main.on('visible', e => visible(!!(e && e.visible)));
    main.on('focus', e => {
        if (closed) return;
        focused = !(e && e.focus === false);
        session.show(shown && focused);
    });
    rhmi.on('applicationStackChanged', stack => {
        const root = !!stack && Object.prototype.hasOwnProperty.call(stack, 'ROOT_APP');
        register(root ? 'registerHmiVisible' : 'unregisterHmiVisible');
        visible(root && Object.keys(stack).some(key => [].concat(stack[key]).includes(main.getId())));
    });
    let mapped = Promise.resolve().then(() => rhmi.mapEntryState(entry, main)).then(() => true, () => false);
    async function open(uuid, attempts) {
        if (closed || opening || uuid !== entry) return;
        opening = true;
        const before = transitions;
        try {
            if (!await mapped) {
                await rhmi.mapEntryState(uuid, main);
                mapped = true;
            }
            if (closed || (transitions !== before && !shown)) return;
            await rhmi.openEntryState(uuid);
            if (!closed && transitions === before) visible(true);
        } catch (e) {
            if (attempts && transitions === before && !closed) {
                retry = setTimeout(() => { if (before === transitions) open(uuid, attempts - 1); }, 800);
            } else log.warn('Open status: ' + e.message);
        } finally {
            opening = false;
        }
    }
    app.on('entryPointExecute', uuid => open(uuid, 3));
    await app.initialized();
    const last = app.getLastExecutedEntryPointUuid && app.getLastExecutedEntryPointUuid();
    if (!shown && last && ['ENTRY_POINT', 'BOOKMARK', 'LUM'].includes(String(app.startReason))) open(last, 5);
}

module.exports = { start };
