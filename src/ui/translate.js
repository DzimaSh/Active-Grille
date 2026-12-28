'use strict';
const en = require('../locales/en.json');
const catalogs = { en, ru: require('../locales/ru.json'), be: require('../locales/be.json') };

function translate(language) {
    const catalog = catalogs[language] || en;
    return key => {
        if (typeof key === 'string' && /^negative [0-9A-F]{2}$/.test(key)) {
            return catalog.negative + ' ' + key.slice(-2);
        }
        return catalog[key] || en[key] || catalog.readError;
    };
}

module.exports = { translate };
