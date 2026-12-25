import BaseDevice from '../../drivers/base-device.mjs';

// Flow card arguments come from the user: a number field can hold an empty or non-numeric tag,
// and a script can pass any device. Check them before they reach the device and its stored values.
const getDevice = function (args) {
    if (!(args.device instanceof BaseDevice)) {
        throw new Error('Select a Power Price device in this flow card');
    }

    return args.device;
};

const getNumber = function (args, name) {
    let value = args[name];

    if (typeof value === 'string') {
        value = value.trim().replace(',', '.');
        value = value === '' ? NaN : Number(value);
    }

    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Invalid ${name}: "${args[name]}" is not a number`);
    }

    return value;
};

// Logs the failure and throws it again, so the flow card fails visibly instead of the app.
const runListener = function (homey, cardId, listener) {
    return async (args) => {
        try {
            homey.app.log(`[Actions] - ${cardId}`);

            return await listener(args);
        } catch (error) {
            homey.app.error(`[Actions][Error] ${cardId} =>`, error.message);
            throw error;
        }
    };
};

const init = async function (homey) {
    const startUsageSession = homey.flow.getActionCard('start-usage-session');
    startUsageSession.registerRunListener(
        runListener(homey, 'start-usage-session', async (args) => {
            const device = getDevice(args);
            await device.startUsage(getNumber(args, 'price'), getNumber(args, 'meter'));

            homey.api.realtime('updateDevice');
        })
    );

    const endUsageSession = homey.flow.getActionCard('end-usage-session');
    endUsageSession.registerRunListener(
        runListener(homey, 'end-usage-session', async (args) => {
            const device = getDevice(args);
            await device.endUsage(getNumber(args, 'meter'));

            homey.api.realtime('updateDevice');
        })
    );

    const updateUsageSession = homey.flow.getActionCard('update-usage-session');
    updateUsageSession.registerRunListener(
        runListener(homey, 'update-usage-session', async (args) => {
            const device = getDevice(args);
            await device.updatePriceAndMeter(getNumber(args, 'price'), getNumber(args, 'meter'));

            homey.api.realtime('updateDevice');
        })
    );

    const getFormattedSessionCosts = homey.flow.getActionCard('get-formatted-session-costs');
    getFormattedSessionCosts.registerRunListener(
        runListener(homey, 'get-formatted-session-costs', async (args) => {
            const device = getDevice(args);

            return {
                formattedCosts: await device.formattedCosts()
            };
        })
    );
};

export default init;
