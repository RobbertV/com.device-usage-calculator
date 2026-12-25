// Minimal in-memory stand-in for the parts of the Homey Apps SDK this app uses.

import { readFileSync } from 'node:fs';

const translations = JSON.parse(readFileSync(new URL('../../locales/en.json', import.meta.url), 'utf8'));

// Like homey.__(): looks up a dotted key in locales/en.json and fills in __token__ placeholders.
// A missing key throws, so a typo in a key fails the test instead of showing the key to the user.
export function translate(key, tokens = {}) {
    const text = key.split('.').reduce((node, part) => node?.[part], translations);

    if (typeof text !== 'string') {
        throw new Error(`Missing translation: ${key}`);
    }

    return text.replace(/__(\w+)__/g, (match, token) => (token in tokens ? tokens[token] : match));
}

// Yield to the event loop on every write, like real storage does, so concurrent flow cards can interleave.
const tick = () => new Promise((resolve) => setImmediate(resolve));

function createHomey() {
    const errors = [];

    return {
        errors,
        app: {
            log() {},
            debug() {},
            error: (...args) => errors.push(args)
        },
        __: translate,
        i18n: { getLanguage: () => 'en' },
        setTimeout: (fn, ms) => setTimeout(fn, ms)
    };
}

class Device {
    constructor({ driverId = 'kwh-meter', usageCapability = 'meter_power', settings = {} } = {}) {
        this.homey = createHomey();
        this.driver = { manifest: { id: driverId, capabilities: [usageCapability, 'measure_duration', 'measure_duration_seconds', 'alarm_running', 'measure_monetary'] } };
        this.store = {};
        this.capabilityValues = {
            [usageCapability]: null,
            measure_duration: null,
            measure_duration_seconds: null,
            alarm_running: false,
            measure_monetary: null
        };
        this.capabilityWrites = [];
        this.settings = {
            reset_values: false,
            update_values: true,
            show_duration_seconds: true,
            monetary_unit: 'measure_monetary',
            usage_decimals: 2,
            costs_decimals: 2,
            ...settings
        };
    }

    getName() {
        return 'Test device';
    }

    getSettings() {
        return this.settings;
    }

    getStoreValue(key) {
        return this.store[key];
    }

    async setStoreValue(key, value) {
        await tick();
        // Homey stores values as JSON, so Dates come back as strings.
        this.store[key] = JSON.parse(JSON.stringify(value));
    }

    getCapabilities() {
        return Object.keys(this.capabilityValues);
    }

    hasCapability(capability) {
        return capability in this.capabilityValues;
    }

    getCapabilityValue(capability) {
        return this.capabilityValues[capability];
    }

    async setCapabilityValue(capability, value) {
        await tick();
        this.capabilityWrites.push([capability, value]);
        this.capabilityValues[capability] = value;
    }

    async addCapability(capability) {
        this.capabilityValues[capability] = null;
    }

    async removeCapability(capability) {
        delete this.capabilityValues[capability];
    }

    async getCapabilityOptions() {
        return {};
    }

    async setCapabilityOptions() {}
}

class Driver {
    constructor({ id = 'kwh-meter', manifest = {} } = {}) {
        this.homey = createHomey();
        this.id = id;
        this.manifest = { id, ...manifest };
    }
}

class App {}

export default { Device, Driver, App };
