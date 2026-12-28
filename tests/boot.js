'use strict';
// Run the unpacked application with a simulated SDK. No network or vehicle.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const Module = require('module');
const capture = process.argv[3];
const base = process.argv[2] + '/javascript/';
const config = require(base + 'config.json');
const main = new EventEmitter();
const rhmi = new EventEmitter();
const proxies = require(process.argv[2] + '/manifest.json').proxies;
const tasu = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const power = 'de.bmw.infotainment.lifecycle.lifecycle.Lifecycle';
const condition = 'de.bmw.infrastructure.VehicleCondition';
const interfaces = path.join(process.argv[2], '..', 'someipInterfaces');
const events = {};
const requests = [];
let app, frames = 0;
// Model only the generated interface descriptions and the native boundary.
// The packaged adapter resolves the files, runs its queue and registers callbacks.
fs.mkdirSync(interfaces);
for (const name of [tasu, power, condition]) {
    const file = path.join(interfaces, name.replace(/\./g, '_') + '.json');
    fs.writeFileSync(file, JSON.stringify({ name, spec: proxies[name] }));
}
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
function reply(msg) {
    const id = msg.udsData.readUInt16BE(0);
    requests.push([msg.targetAddress, msg.serviceID, id]);
    const data = id === 0xF150 ? [15, 37, 162] : id === 0x4AD2 ? [13] : id >= 0x5427 ? [0, 0, 0, 0] : [1];
    const payload = msg.serviceID === 0x19 ? [89, 2, 255, 19, 130, 6, 1] : [98, id >> 8, id & 255, ...data];
    setImmediate(() => events.sendTasuResponse({ udsResponse: [0, 0, 0, 0, 0, 0, 18, 0, 0, ...payload] }));
    return 'NO_ERROR';
}
const someip = {
    async buildProxy(cfg, instance) {
        const spec = cfg.spec;
        assert.strictEqual(instance, spec.instances);
        return {
            async init() {},
            async shutdown() {},
            subscribeToAvailability(fn) { fn(true); },
            subscribe(event) {
                assert.ok(cfg.name === tasu ? spec.broadcasts.includes(event.name) : spec.attributes[event.name].includes('s'));
                events[event.name] = event.onReceive;
            },
            callMethod(name, msg) {
                assert.strictEqual(cfg.name, tasu);
                assert.ok(spec.methods.includes(name));
                return reply(msg);
            },
        };
    },
};
const load = Module._load;
Module._load = function (id, ...args) {
    if (id === 'oap-sdk') return { OnlineApp, logging: { getSDKLogger: () => console } };
    if (id === 'someip') return someip;
    return load.call(this, id, ...args);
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
    assert.ok(frames >= 2, 'summary must refresh after the status replies');
    assert.deepStrictEqual(requests.slice(0, 5), [
        [18, 34, 0xF150], [18, 34, 0x4AD2], [18, 34, 0x4AD3], [18, 34, 0x4AD0], [18, 25, 0x02FF],
    ]);
    assert.ok(events.VehicleCondition && events.vehicleConditionNoCrc && events.powerStateDetailed);
    main.emit('visible', { visible: false });
    const before = requests.length;
    setTimeout(() => {
        assert.equal(requests.length, before);
        app.emit('shutdown');
    }, 600);
}, 1400);
