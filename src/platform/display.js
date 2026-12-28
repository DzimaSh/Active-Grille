'use strict';
const fs = require('fs');
const path = require('path');
const { RenderClient } = require('../vendor/renderd');
const { Canvas } = require('../vendor/canvas');
const { play } = require('../vendor/record');
const { screen } = require('../ui/screen');

const AREA = { x: 124, y: 82, w: 1600, h: 520, scale: 1 };

function display(rhmi, id, log) {
    const cell = rhmi.getByName('MAIN_GFX');
    const renderer = new RenderClient(id, log, { native: true });
    let enabled = false, gpu = false, frame, lastKey, lastSent = 0;
    let writing = false, fallback, directory, sequence = 0;
    const files = [], handles = [];

    // Keep two handles while RHMI loads the previous image asynchronously.
    // Always replace the next file atomically, on RAM-backed storage.
    async function publish(record) {
        const bundle = rhmi.getResourceBundle();
        if (!directory) {
            directory = fs.mkdtempSync('/tmp/' + id + '-');
            fs.chmodSync(directory, 0o755);
        }
        const file = path.join(directory, 'frame-' + sequence++ % 4 + '.png');
        if (!files.includes(file)) files.push(file);
        const png = play(record.words(), new Canvas(record.w, record.h)).png();
        fs.writeFileSync(file + '.tmp', png, { mode: 0o644 });
        fs.chmodSync(file + '.tmp', 0o644);
        fs.renameSync(file + '.tmp', file);
        await bundle.createResourceHandles([file]);
        handles.push(file);
        try {
            if (enabled && frame === record) await cell.setValue(0, 'Graphic', bundle.getResourceHandle(file), 'Asset');
        } finally {
            if (handles.length > 2) await bundle.destroyResourceHandles([handles.shift()]);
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
        if (gpu && (!lastSent || Date.now() - lastSent >= 1000)) {
            renderer.show(true);
            renderer.frame(frame);
            lastSent = Date.now();
        }
        if (gpu && renderer.onScreen) return;
        if (writing || fallback === frame) return;
        writing = true;
        const record = frame;
        publish(record).then(() => { fallback = record; })
            .catch(e => log.warn('RHMI image: ' + e.message))
            .then(() => { writing = false; });
    }

    renderer.on('ready', size => {
        gpu = renderer.native && size.w === 1920 && size.h === 720;
        if (gpu) renderer.place(AREA);
        renderer.show(gpu && enabled);
        lastSent = 0;
    });
    renderer.on('close', () => { gpu = false; fallback = null; });
    renderer.on('closed', () => { lastSent = 0; });
    renderer.connect();

    function visible(on) {
        enabled = on;
        renderer.show(on && gpu);
        lastKey = fallback = null;
    }
    function close() {
        visible(false);
        renderer.close();
        if (handles.length) rhmi.getResourceBundle().destroyResourceHandles(handles.splice(0)).catch(() => {});
        files.forEach(f => { try { fs.unlinkSync(f); } catch (e) { /* already removed */ } });
        if (directory) try { fs.rmdirSync(directory); } catch (e) { /* shutdown */ }
    }
    return { paint, visible, close };
}

module.exports = { display };
