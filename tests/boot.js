'use strict';
// Run the unpacked application with a simulated SDK. No network or vehicle.
const assert = require('assert');
const fs = require('fs');
const { EventEmitter } = require('events');
const Module = require('module');
const capture = process.argv[3];
const base = process.argv[2] + '/javascript/';
const config = require(base + 'config.json');
const main = new EventEmitter();
const rhmi = new EventEmitter();
let app, receive, frames = 0, calls = 0;
const bundle = {
    createResourceHandles: async () => {},
    getResourceHandle: file => file,
    destroyResourceHandles: async () => {},
};
const cell = { setValue: async (row, key, file) => {
    assert.equal(key, 'Graphic');
    const data = fs.readFileSync(file);
    assert.strictEqual(data.readUInt32BE(16), 1600);
    assert.strictEqual(data.readUInt32BE(20), 520);
    if (capture) fs.writeFileSync(capture + '.png', data);
    frames++;
} };
main.getId = () => 1;
rhmi.getByName = name => name === 'MAIN' ? main : cell;
rhmi.getResourceBundle = () => bundle;
rhmi.mapEntryState = rhmi.openEntryState = async () => {};
class OnlineApp extends EventEmitter {
    constructor() { super(); app = this; this.rhmiApplication = rhmi; this.startReason = 'ENTRY_POINT'; }
    async start() {}
    async registerActive() {}
    async initialized() {}
    getLastExecutedEntryPointUuid() { return config.entry; }
}
const load = Module._load;
Module._load = function (id, ...args) {
    if (id === 'oap-sdk') return { OnlineApp, logging: { getSDKLogger: () => console } };
    return load.call(this, id, ...args);
};
const signals = require(base + 'vendor/signals');
signals.watch = async () => ({ shutdown() {} });
signals.proxy = async () => ({});
signals.on = async (p, name, fn) => { receive = fn; };
signals.onAvailable = async (p, fn) => fn(true);
signals.call = async (p, name, msg, timeout, dispatch) => {
    dispatch();
    calls++;
    const id = msg.udsData.readUInt16BE(0);
    const data = id === 0xF150 ? [15, 37, 162] : id === 0x4AD2 ? [13] : id >= 0x5427 ? [0, 0, 0, 0] : [1];
    const payload = msg.serviceID === 0x19 ? [89, 2, 255, 19, 130, 6, 1] : [98, id >> 8, id & 255, ...data];
    receive({ udsResponse: [0, 0, 0, 0, 0, 0, 18, 0, 0, ...payload] });
    return 'NO_ERROR';
};
const { RenderClient } = require(base + 'vendor/renderd');
const connect = RenderClient.prototype.connect;
RenderClient.prototype.connect = function () {
    if (!capture) return this;
    this.opts.file = capture + '.bin';
    return connect.call(this);
};
require(base + 'app.js');
setTimeout(() => {
    assert.ok(frames >= 2 && calls >= 5, 'summary must refresh after the status replies');
    main.emit('visible', { visible: false });
    const before = calls;
    setTimeout(() => {
        assert.equal(calls, before);
        app.emit('shutdown');
    }, 350);
}, 1400);
