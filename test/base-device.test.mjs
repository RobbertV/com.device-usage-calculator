import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import BaseDevice from '../drivers/base-device.mjs';

const assertClose = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${actual} to be close to ${expected}`);

async function createDevice(options) {
    const device = new BaseDevice(options);
    await device.setStoreValues();

    return device;
}

const usage = (device) => device.getCapabilityValue('meter_power');
const costs = (device) => device.getCapabilityValue('measure_monetary');

describe('BaseDevice usage sessions', () => {
    afterEach(() => mock.timers.reset());

    it('calculates usage and costs for a session', async () => {
        const device = await createDevice();

        await device.startUsage(0.3, 100);
        assert.equal(device.getCapabilityValue('alarm_running'), true);

        await device.endUsage(102.5);

        assertClose(usage(device), 2.5);
        assertClose(costs(device), 0.75);
        assert.equal(device.getCapabilityValue('alarm_running'), false);
        assert.deepEqual(device.homey.errors, []);
    });

    it('divides the price by 1000 for the W meter (price per kWh, meter in Wh)', async () => {
        const device = await createDevice({ driverId: 'watt-meter', usageCapability: 'measure_power' });

        await device.startUsage(0.3, 1000);
        await device.endUsage(3000);

        assertClose(device.getCapabilityValue('measure_power'), 2000);
        assertClose(costs(device), 0.6);
    });

    it('applies each price to the period after it was given', async () => {
        const device = await createDevice();

        await device.startUsage(0.3, 100); // 0.30 until the update
        await device.updatePriceAndMeter(0.2, 102); // 2 kWh x 0.30 = 0.60, then 0.20
        await device.endUsage(105); // 3 kWh x 0.20 = 0.60

        assertClose(usage(device), 5);
        assertClose(costs(device), 1.2);
    });

    it('measures the session duration', async () => {
        mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T10:00:00Z') });
        const device = await createDevice();

        await device.startUsage(0.3, 100);
        mock.timers.tick(90 * 60 * 1000);
        await device.endUsage(101);

        assert.equal(device.getCapabilityValue('measure_duration_seconds'), 5400);
        assert.equal(device.getCapabilityValue('measure_duration'), '1h 30m');
    });

    it('rejects ending a session when none is running', async () => {
        const device = await createDevice();

        await assert.rejects(device.endUsage(100), { message: "There's no session running" });
    });

    it('rejects updating a session when none is running', async () => {
        const device = await createDevice();

        await assert.rejects(device.updatePriceAndMeter(0.3, 100), { message: "There's no session running" });
    });

    it('rejects ending a session twice', async () => {
        const device = await createDevice();

        await device.startUsage(0.3, 100);
        await device.endUsage(101);

        await assert.rejects(device.endUsage(102), { message: "There's no session running" });
    });
});

describe('BaseDevice concurrent flow cards', () => {
    it('keeps sessions intact when "end" and "start" run at the same time', async () => {
        const device = await createDevice();
        let meter = 100;

        await device.startUsage(1, meter);

        for (let i = 0; i < 20; i++) {
            meter += 0.5;
            // A flow that ends the current session and starts the next one in parallel.
            await Promise.all([device.endUsage(meter), device.startUsage(1, meter)]);

            assertClose(usage(device), 0.5);
            assertClose(costs(device), 0.5);
            assert.equal(device.getCapabilityValue('alarm_running'), true, `new session must keep running (cycle ${i})`);
            assert.equal(device.getStoreValue('calculation-values').meter, meter);
        }

        assert.deepEqual(device.homey.errors, []);
    });

    it('runs flow cards in the order they were started', async () => {
        const device = await createDevice();

        await device.startUsage(1, 100);
        await Promise.all([device.updatePriceAndMeter(1, 101), device.updatePriceAndMeter(1, 103), device.endUsage(106)]);

        assertClose(usage(device), 6);
    });

    it('keeps processing after a failed flow card', async () => {
        const device = await createDevice();

        const results = await Promise.allSettled([device.endUsage(100), device.startUsage(1, 100)]);

        assert.equal(results[0].status, 'rejected');
        assert.equal(results[1].status, 'fulfilled');
        assert.equal(device.getCapabilityValue('alarm_running'), true);
    });
});

describe('BaseDevice settings', () => {
    it('keeps the previous session values on start when "reset on session start" is off', async () => {
        const device = await createDevice({ settings: { reset_values: false } });

        await device.startUsage(1, 100);
        await device.endUsage(102);
        await device.startUsage(1, 102);

        assertClose(usage(device), 2);
        assertClose(costs(device), 2);
    });

    it('resets values to 0 on start when "reset on session start" is on', async () => {
        const device = await createDevice({ settings: { reset_values: true } });

        await device.startUsage(1, 100);
        await device.endUsage(102);
        await device.startUsage(1, 102);

        assert.equal(usage(device), 0);
        assert.equal(costs(device), 0);
        assert.equal(device.getCapabilityValue('alarm_running'), true);
    });

    it('updates the values during a session when "update on session update" is on', async () => {
        const device = await createDevice({ settings: { update_values: true } });

        await device.startUsage(1, 100);
        await device.updatePriceAndMeter(1, 101);

        assertClose(usage(device), 1);
        assert.equal(device.getCapabilityValue('alarm_running'), true);
    });

    it('does not update the values during a session when "update on session update" is off', async () => {
        const device = await createDevice({ settings: { update_values: false } });

        await device.startUsage(1, 100);
        await device.updatePriceAndMeter(1, 101);

        assert.equal(usage(device), null);
    });

    it('calculates the totals only once when ending a session', async () => {
        const device = await createDevice({ settings: { update_values: true } });
        const calculateTotals = mock.method(device, 'calculateTotals');

        await device.startUsage(1, 100);
        await device.endUsage(101);

        assert.equal(calculateTotals.mock.callCount(), 1);
        assert.deepEqual(calculateTotals.mock.calls[0].arguments, []);
    });
});

describe('BaseDevice error handling', () => {
    it('does not count usage twice when updating the displayed values fails', async () => {
        const device = await createDevice({ settings: { update_values: true } });
        await device.startUsage(1, 100);

        // The first write to the usage capability fails, e.g. because Homey is busy.
        const setCapabilityValue = device.setCapabilityValue.bind(device);
        let failNextUsageWrite = true;
        device.setCapabilityValue = async (capability, value) => {
            if (failNextUsageWrite && capability === 'meter_power') {
                failNextUsageWrite = false;
                throw new Error('write failed');
            }
            return setCapabilityValue(capability, value);
        };

        await assert.rejects(device.updatePriceAndMeter(1, 101), { message: 'write failed' });
        await device.updatePriceAndMeter(1, 102);

        assert.equal(device.getStoreValue('calculation-values').meter, 102);
        assertClose(device.getStoreValue('usage').value, 2);
        assertClose(device.getStoreValue('costs').value, 2);
        assertClose(usage(device), 2);
    });

    it('stays available when updating capabilities fails during init', async () => {
        const device = await createDevice();
        mock.method(device, 'updateCapabilities', async () => {
            throw new Error('capability update failed');
        });

        // The SDK marks a device unavailable when onInit rejects, so it must resolve.
        await device.onInit();

        assert.ok(device.homey.errors.some(([message]) => message === '[Device][Error] Test device - onInit =>'));
    });
});

describe('BaseDevice session start', () => {
    it('fails when a session is already running, and keeps that session', async () => {
        const device = await createDevice();

        await device.startUsage(1, 100);
        await assert.rejects(device.startUsage(2, 105), { message: 'A session is already running. End it before starting a new one' });
        await device.endUsage(103);

        assertClose(usage(device), 3);
        assertClose(costs(device), 3);
    });
});

describe('BaseDevice decimals settings', () => {
    for (const [key, capability] of [
        ['usage_decimals', 'meter_power'],
        ['costs_decimals', 'measure_monetary']
    ]) {
        for (const [value, expected] of [
            [null, 2],
            [0, 0],
            [4, 4]
        ]) {
            it(`sets ${capability} decimals to ${expected} when ${key} is ${value}`, async () => {
                const device = await createDevice();
                const setCapabilityOptions = mock.method(device, 'setCapabilityOptions');

                await device.onSettings({ newSettings: { ...device.getSettings(), [key]: value }, changedKeys: [key] });

                const call = setCapabilityOptions.mock.calls.find(({ arguments: [c] }) => c === capability);
                assert.ok(call, `setCapabilityOptions was not called for ${capability}`);
                assert.equal(call.arguments[1].decimals, expected);
            });
        }
    }
});

describe('BaseDevice formattedCosts', () => {
    for (const [decimals, expected] of [
        [0, '€1'],
        [2, '€1.23'],
        [4, '€1.2345'],
        [null, '€1.23']
    ]) {
        it(`uses the costs decimals setting (${decimals})`, async () => {
            const device = await createDevice({ settings: { costs_decimals: decimals } });
            await device.setCapabilityValue('measure_monetary', 1.2345);

            assert.equal(await device.formattedCosts(), expected);
        });
    }
});
