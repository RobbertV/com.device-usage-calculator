import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import BaseDriver from '../drivers/base-driver.mjs';

describe('BaseDriver pairing', () => {
    async function listDevices() {
        const driver = new BaseDriver({
            manifest: {
                name: { en: 'Energy Meter (kWh)', nl: 'Energiemeter (kWh)' },
                settings: { reset_values: false }
            }
        });
        await driver.onInit();

        const handlers = {};
        await driver.onPair({ setHandler: (event, handler) => (handlers[event] = handler) });

        return handlers.list_devices();
    }

    it('offers one device named after the driver in the Homey language', async () => {
        const devices = await listDevices();

        assert.equal(devices.length, 1);
        assert.equal(devices[0].name, 'Energy Meter (kWh)');
        assert.deepEqual(devices[0].settings, { reset_values: false });
    });

    it('gives every new device a unique UUID', async () => {
        const [first] = await listDevices();
        const [second] = await listDevices();

        assert.match(first.data.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        assert.notEqual(first.data.id, second.data.id);
    });
});
