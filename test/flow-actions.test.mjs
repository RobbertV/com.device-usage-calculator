import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import initFlowActions from '../lib/flows/actions.mjs';
import BaseDevice from '../drivers/base-device.mjs';
import { translate } from './mocks/homey.mjs';

// Registers the app's flow cards against a fake flow manager and returns their run listeners.
async function registerCards() {
    const listeners = {};
    const homey = {
        app: { log() {}, error() {} },
        __: translate,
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
        ['end-usage-session', { meter: 101 }]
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
        await cards['end-usage-session']({ device, meter: 102 });

        assert.equal(device.getCapabilityValue('alarm_running'), false);
    });

    it('"end-usage-session" charges the last part at the stored price', async () => {
        const cards = await registerCards();
        const device = await createDevice();

        await cards['start-usage-session']({ device, price: 0.3, meter: 100 });
        await cards['update-usage-session']({ device, price: 0.2, meter: 102 }); // 2 x 0.30 = 0.60
        await cards['end-usage-session']({ device, meter: 105 }); // 3 x 0.20 = 0.60

        assert.ok(Math.abs(device.getCapabilityValue('measure_monetary') - 1.2) < 1e-9);
        assert.equal(device.getCapabilityValue('meter_power'), 5);
        assert.equal(device.getStoreValue('calculation-values').price, 0.2);
    });

    it('"end-usage-session" has no price argument', () => {
        const card = JSON.parse(readFileSync(new URL('../.homeycompose/flow/actions/end-usage-session.json', import.meta.url), 'utf8'));

        assert.deepEqual(
            card.args.map((a) => a.name),
            ['device', 'meter']
        );
        for (const [lang, title] of Object.entries(card.titleFormatted)) {
            assert.ok(!title.includes('[[price]]'), `titleFormatted.${lang} still mentions [[price]]`);
            assert.ok(title.includes('[[meter]]'), `titleFormatted.${lang} is missing [[meter]]`);
        }
    });

    describe('invalid input', () => {
        const allCards = [
            ['start-usage-session', { price: 0.3, meter: 100 }],
            ['update-usage-session', { price: 0.3, meter: 101 }],
            ['end-usage-session', { meter: 101 }],
            ['get-formatted-session-costs', {}]
        ];

        for (const [cardId, args] of allCards) {
            for (const device of [undefined, null, { id: 'dishwasher-device' }]) {
                it(`"${cardId}" fails with a clear message for device ${JSON.stringify(device)}`, async () => {
                    const cards = await registerCards();

                    await assert.rejects(cards[cardId]({ ...args, device }), { message: 'Select a Power Price device in this flow card' });
                });
            }
        }

        for (const [cardId, args] of allCards.filter(([, a]) => 'meter' in a)) {
            for (const name of Object.keys(args)) {
                for (const bad of [undefined, null, '', 'abc', NaN, Infinity, {}]) {
                    it(`"${cardId}" rejects ${name} = ${String(bad)} without changing the session`, async () => {
                        const cards = await registerCards();
                        const device = await createDevice();
                        await cards['start-usage-session']({ device, price: 0.3, meter: 100 });
                        const before = JSON.stringify(device.store);

                        await assert.rejects(cards[cardId]({ device, ...args, [name]: bad }), { message: new RegExp(`^Invalid ${name}`) });
                        assert.equal(JSON.stringify(device.store), before);
                    });
                }
            }
        }

        it('accepts numbers given as text, with a comma or a dot', async () => {
            const cards = await registerCards();
            const device = await createDevice();

            await cards['start-usage-session']({ device, price: '0,5', meter: ' 100 ' });
            await cards['end-usage-session']({ device, meter: '102.0' });

            assert.equal(device.getCapabilityValue('meter_power'), 2);
            assert.ok(Math.abs(device.getCapabilityValue('measure_monetary') - 1) < 1e-9);
        });
    });

    it('logs errors with the device name', async () => {
        const device = await createDevice();

        await assert.rejects(device.updatePriceAndMeter(0.3, 101));

        const [message] = device.homey.errors.at(-1);
        assert.equal(message, '[Device][Error] Test device - updatePriceAndMeter =>');
    });
});
