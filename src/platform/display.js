'use strict';
const fs = require('fs');
const path = require('path');
const { RenderClient } = require('../vendor/renderd');
const { Canvas } = require('../vendor/canvas');
const { play } = require('../vendor/record');
const { screen } = require('../ui/screen');

const AREA = { x: 124, y: 82, w: 1600, h: 520, scale: 1 };
const RESOURCES = path.resolve(__dirname, '..', '..', '..', 'rhmiData', 'resources');

function fits(size, area) {
    if (size.w !== 1920 || size.h !== 720) return false;
    return !area || (AREA.x >= area.x && AREA.y >= area.y &&
        AREA.x + AREA.w <= area.x + area.w && AREA.y + AREA.h <= area.y + area.h);
}

function display(rhmi, id, log, resources = RESOURCES) {
    const cell = rhmi.getByName('MAIN_GFX');
    const renderer = new RenderClient(id, log, { native: true });
    let enabled = false, gpu = false, frame, lastKey, lastSent = 0;
    let writing = false, fallback, directory, sequence = 0, retryAt = 0;
    let useResources = false, closed = false, dismissed = false;
    const tag = id + '-' + Date.now().toString(36) + '-';
    const files = [], handles = [];

    // Keep two handles while RHMI loads the previous image asynchronously.
    // Prefer RAM. Some head units only accept files in the app's resource directory.
    async function publish(record, png) {
        const bundle = rhmi.getResourceBundle();
        if (!useResources && !directory) {
            directory = fs.mkdtempSync('/tmp/' + id + '-');
            fs.chmodSync(directory, 0o755);
        }
        const file = path.join(useResources ? resources : directory, tag + sequence++ % 4 + '.png');
        if (!files.includes(file)) files.push(file);
        fs.writeFileSync(file + '.tmp', png, { mode: 0o644 });
        fs.chmodSync(file + '.tmp', 0o644);
        fs.renameSync(file + '.tmp', file);
        await bundle.createResourceHandles([file]);
        if (closed) return bundle.destroyResourceHandles([file]);
        handles.push(file);
        try {
            if (enabled && frame === record) await cell.setValue(0, 'Graphic', bundle.getResourceHandle(file), 'Asset');
        } finally {
            if (handles.length > 2) await release([handles.shift()]);
        }
    }

    async function release(paths) {
        try { await rhmi.getResourceBundle().destroyResourceHandles(paths); }
        catch (e) { log.warn('Release RHMI handles: ' + e.message); }
    }

    async function sendImage(record) {
        writing = true;
        try {
            const png = play(record.words(), new Canvas(record.w, record.h)).png();
            try { await publish(record, png); }
            catch (e) {
                if (useResources || !enabled || frame !== record) throw e;
                log.warn('Switching to RHMI resources: ' + e.message);
                useResources = true;
                await publish(record, png);
            }
            if (enabled && frame === record) fallback = record;
        } catch (e) {
            retryAt = Date.now() + 2000;
            log.warn('RHMI image: ' + e.message);
        } finally {
            writing = false;
        }
    }

    function paint(model, locale) {
        if (!enabled) return;
        const key = JSON.stringify([model, locale]);
        if (key !== lastKey) {
            frame = screen(model, locale);
            lastKey = key;
            lastSent = 0;
        }
        if (gpu && !dismissed && (!lastSent || Date.now() - lastSent >= 1000)) {
            renderer.frame(frame);
            renderer.show(true);
            lastSent = Date.now();
        }
        if (gpu && !dismissed && renderer.onScreen) return;
        if (!writing && fallback !== frame && Date.now() >= retryAt) sendImage(frame);
    }

    renderer.on('ready', size => {
        gpu = renderer.native && fits(size, renderer.area);
        if (gpu) renderer.place(AREA);
        else renderer.show(false);
        lastSent = 0;
    });
    renderer.on('close', () => { gpu = false; renderer.show(false); fallback = null; });
    renderer.on('closed', () => { dismissed = true; fallback = null; });
    renderer.connect();

    function visible(on) {
        enabled = on;
        if (!on) renderer.show(false);
        dismissed = false;
        retryAt = 0;
        frame = lastKey = fallback = null;
    }
    function close() {
        closed = true;
        visible(false);
        renderer.close();
        if (handles.length) release(handles.splice(0));
        files.forEach(f => {
            for (const file of [f, f + '.tmp']) {
                try { fs.unlinkSync(file); } catch (e) { /* already removed */ }
            }
        });
        if (directory) try { fs.rmdirSync(directory); } catch (e) { /* shutdown */ }
    }
    return { paint, visible, close };
}

module.exports = { display };
