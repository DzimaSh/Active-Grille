'use strict';
const { OnlineApp, logging } = require('oap-sdk');
const { start } = require('./platform/host');
const { runtime } = require('./platform/runtime');
const { display } = require('./platform/display');
const signals = require('./vendor/signals');
const config = require('./config.json');

const log = logging.getSDKLogger();
const create = rhmi => runtime(signals, display(rhmi, config.id, log), log, config.language);
start(new OnlineApp(), config.entry, create, log, () => process.exit(0))
    .catch(e => log.error('Active Grille startup: ' + e.message));
