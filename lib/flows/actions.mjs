import BaseDevice from '../../drivers/base-device.mjs';

// Flow card arguments come from the user: a number field can hold an empty or non-numeric tag,
// and a script can pass any device. Check them before they reach the device and its stored values.
const getDevice = function (homey, args) {
    if (!(args.device instanceof BaseDevice)) {
        throw new Error(homey.__('errors.noDevice'));
    }

    return args.device;
};

const invalidNumberErrors = {
    price: 'errors.invalidPrice',
    meter: 'errors.invalidMeter'
};

const getNumber = function (homey, args, name) {
    let value = args[name];

    if (typeof value === 'string') {
        value = value.trim().replace(',', '.');
        value = value === '' ? NaN : Number(value);
    }

    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(homey.__(invalidNumberErrors[name], { value: String(args[name]) }));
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
            const device = getDevice(homey, args);
            await device.startUsage(getNumber(homey, args, 'price'), getNumber(homey, args, 'meter'));

            homey.api.realtime('updateDevice');
        })
    );

    const endUsageSession = homey.flow.getActionCard('end-usage-session');
    endUsageSession.registerRunListener(
        runListener(homey, 'end-usage-session', async (args) => {
            const device = getDevice(homey, args);
            await device.endUsage(getNumber(homey, args, 'meter'));

            homey.api.realtime('updateDevice');
        })
    );

    const updateUsageSession = homey.flow.getActionCard('update-usage-session');
    updateUsageSession.registerRunListener(
        runListener(homey, 'update-usage-session', async (args) => {
            const device = getDevice(homey, args);
            await device.updatePriceAndMeter(getNumber(homey, args, 'price'), getNumber(homey, args, 'meter'));

            homey.api.realtime('updateDevice');
        })
    );

    const getFormattedSessionCosts = homey.flow.getActionCard('get-formatted-session-costs');
    getFormattedSessionCosts.registerRunListener(
        runListener(homey, 'get-formatted-session-costs', async (args) => {
            const device = getDevice(homey, args);

            return {
                formattedCosts: await device.formattedCosts()
            };
        })
    );
};

export default init;
