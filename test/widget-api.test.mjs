import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { translate } from './mocks/homey.mjs';

const require = createRequire(import.meta.url);
const widgetApi = require('../widgets/power-price-device-values/api.js');

function createDevice(id, driverId) {
    const capabilityValues = { meter_power: 1.5, measure_monetary: 0.45, measure_duration: '1m', alarm_running: false };

    return {
        driver: { id: driverId, manifest: { icon: `/drivers/${driverId}/assets/icon.svg` } },
        getData: () => ({ id }),
        getName: () => `Device ${id}`,
        getSettings: () => ({ monetary_unit: 'measure_monetary', usage_decimals: 2, costs_decimals: 2 }),
        getCapabilities: () => Object.keys(capabilityValues),
        getCapabilityValue: (capability) => capabilityValues[capability],
        getStoreValue: async () => null
    };
}

function createHomey() {
    const drivers = {
        'gas-meter': { getDevices: () => [createDevice('gas-1', 'gas-meter')] },
        'kwh-meter': { getDevices: () => [createDevice('kwh-1', 'kwh-meter')] }
    };

    return {
        drivers: {
            getDrivers: () => drivers,
            getDriver: (id) => {
                if (!drivers[id]) {
                    throw new Error(`Invalid Driver ID: ${id}`);
                }
                return drivers[id];
            }
        },
        __: translate,
        i18n: { getLanguage: () => 'en' },
        clock: { getTimezone: async () => 'Europe/Amsterdam' }
    };
}

describe('Widget API getDeviceCapabilities', () => {
    // Older widgets, or a hand-edited query, can carry a missing or wrong driver id.
    for (const driverId of ['kwh-meter', undefined, 'undefined', 'dishwasher', 'gas-meter']) {
        it(`finds the device by id when the driver id is ${driverId}`, async () => {
            const result = await widgetApi.getDeviceCapabilities({ homey: createHomey(), query: { deviceId: 'kwh-1', driverId } });

            assert.equal(result.name, 'Device kwh-1');
            assert.equal(result.driverId, 'kwh-meter');
            assert.equal(result.unit, 'kWh');
        });
    }

    it('says the device no longer exists when it was deleted', async () => {
        await assert.rejects(widgetApi.getDeviceCapabilities({ homey: createHomey(), query: { deviceId: 'deleted', driverId: 'kwh-meter' } }), {
            message: 'The selected Power Price device no longer exists. Select another device in the widget settings'
        });
    });

    it('asks to select a device when none is selected', async () => {
        await assert.rejects(widgetApi.getDeviceCapabilities({ homey: createHomey(), query: {} }), {
            message: 'Select a Power Price device in the widget settings'
        });
    });
});

describe('Capability options', () => {
    it('uses CHF as the Swiss franc unit', () => {
        const options = JSON.parse(readFileSync(new URL('../.homeycompose/drivers/templates/capabilities-options.json', import.meta.url), 'utf8'));

        assert.equal(options.capabilitiesOptions['measure_monetary.CHF'].units.en, 'CHF');
    });
});
