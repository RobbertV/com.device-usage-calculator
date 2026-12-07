import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import initFlowActions from '../lib/flows/actions.mjs';
import BaseDevice from '../drivers/base-device.mjs';

// Registers the app's flow cards against a fake flow manager and returns their run listeners.
async function registerCards() {
    const listeners = {};
    const homey = {
        app: { log() {}, error() {} },
        api: { realtime() {} },
        flow: {
            getActionCard: (id) => ({
                registerRunListener: (listener) => (listeners[id] = listener)
            })
        }
    };

    await initFlowActions(homey);

    return listeners;
}

async function createDevice() {
    const device = new BaseDevice();
    await device.setStoreValues();

    return device;
}

describe('Flow action cards', () => {
    // Homey marks a card as failed (and stops the flow path) only when its run listener rejects.
    for (const [cardId, args] of [
        ['update-usage-session', { price: 0.3, meter: 101 }],
        ['end-usage-session', { price: 0.3, meter: 101 }]
    ]) {
        it(`"${cardId}" fails when no session is running`, async () => {
            const cards = await registerCards();
            const device = await createDevice();

            await assert.rejects(cards[cardId]({ device, ...args }), { message: "There's no session running" });
        });
    }

    it('succeed during a running session', async () => {
        const cards = await registerCards();
        const device = await createDevice();

        await cards['start-usage-session']({ device, price: 0.3, meter: 100 });
        await cards['update-usage-session']({ device, price: 0.3, meter: 101 });
        await cards['end-usage-session']({ device, price: 0.3, meter: 102 });

        assert.equal(device.getCapabilityValue('alarm_running'), false);
    });

    it('logs errors with the device name', async () => {
        const device = await createDevice();

        await assert.rejects(device.updatePriceAndMeter(0.3, 101));

        const [message] = device.homey.errors.at(-1);
        assert.equal(message, '[Device][Error] Test device - updatePriceAndMeter =>');
    });
});
