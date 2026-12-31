'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setImmediate: settle } = require('node:timers/promises');
const { RenderClient } = require('../src/vendor/renderd');
const { display } = require('../src/platform/display');
const { status } = require('../src/model/status');
const { initial } = require('../src/diagnostics/monitor');

function setup(t, refuseRam = false) {
    const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'resources-'));
    const writes = [], images = [], handles = new Set(), attempts = [];
    let client;
    t.mock.method(RenderClient.prototype, 'connect', function () {
        client = this;
        this._write = data => { writes.push(data); return true; };
        return this;
    });
    const bundle = {
        createResourceHandles(files) {
            for (const file of files) {
                attempts.push(file);
                if (refuseRam && path.dirname(file) !== resources) throw new Error('RESOURCE_ERROR');
                handles.add(file);
            }
        },
        getResourceHandle(file) { return file; },
        destroyResourceHandles(files) { files.forEach(f => handles.delete(f)); },
    };
    const screen = display({
        getResourceBundle: () => bundle,
        getByName: () => ({ setValue(row, key, file, type) {
            assert.deepEqual([row, key, type], [0, 'Graphic', 'Asset']);
            assert.ok(handles.has(file));
            images.push(fs.readFileSync(file));
        } }),
    }, 'active_grille', { info() {}, warn() {} }, resources);
    t.after(() => {
        screen.close();
        assert.equal(handles.size, 0);
        fs.rmdirSync(resources);
    });
    const emit = (type, payload) => client._data(client._u32msg(type, payload));
    function ready(area = [108, 82, 1790, 638]) {
        emit(0x4d520101, [1, 1, 7, 0, 0, 0, 0, ...area]);
        emit(101, [4, 1920, 720, 1]);
    }
    const packets = type => writes.filter(buf => buf.readUInt32LE(0) === type);
    const paint = message => screen.paint({ ...status(initial(), Date.now()), message }, 'en');
    screen.visible(true);
    return { client, emit, ready, paint, screen, packets, images, attempts, handles };
}

test('place the layer only in the ID7 content area and keep RHMI current until confirmed', async t => {
    const { client, emit, ready, paint, screen, packets, images } = setup(t);
    ready();
    paint('connecting');
    await settle();
    assert.deepEqual([8, 12, 16, 20].map(i => packets(2)[0].readInt32LE(i)), [124, 82, 1600, 520]);
    assert.equal(images.length, 1);
    emit(0x4d520102, [1, 1, 1]);
    paint('connected');
    await settle();
    assert.equal(images.length, 1);
    assert.equal(packets(7).length, 2);
    client.ready = false;
    client.emit('close');
    paint('connected');
    await settle();
    assert.equal(images.length, 2);
    assert.notDeepEqual(images[0], images[1]);
    ready();
    paint('connected');
    assert.equal(packets(7).length, 3);
    assert.equal(packets(9).length + packets(10).length + packets(0x4d520002).length, 0);
    screen.visible(false);
    paint('offline');
    assert.equal(packets(3).at(-1).readUInt32LE(8), 0);
    assert.equal(packets(7).length, 3);
});

test('a renderer dismissal stays dismissed until the next entry', async t => {
    const { emit, ready, paint, screen, packets, images } = setup(t);
    ready();
    emit(0x4d520102, [1, 1, 1]);
    paint('connected');
    emit(106, []);
    paint('partial');
    await settle();
    assert.equal(packets(7).length, 1);
    assert.equal(images.length, 1);
    screen.visible(false);
    screen.visible(true);
    paint('connecting');
    assert.equal(packets(7).length, 2);
    await settle();
});

test('incompatible placement and refused RAM paths use the RHMI resource directory', async t => {
    const { ready, paint, packets, images, attempts, handles } = setup(t, true);
    ready([108, 100, 1790, 500]);
    for (const message of ['connecting', 'connected', 'partial', 'offline', 'offline']) {
        paint(message);
        await settle();
    }
    assert.equal(packets(2).length + packets(7).length, 0);
    assert.equal(images.length, 4);
    assert.equal(attempts.length, 5);
    assert.notEqual(path.dirname(attempts[0]), path.dirname(attempts[1]));
    assert.equal(handles.size, 2);
});
