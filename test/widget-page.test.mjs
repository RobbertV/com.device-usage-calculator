import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../widgets/power-price-device-values/public/index.html', import.meta.url), 'utf8');
const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];

// Just enough of the DOM for the widget script: elements found by class, with a class list and text.
function createDocument() {
    const elements = {};
    const element = (classes) => ({
        classList: {
            values: new Set(classes),
            add(c) {
                this.values.add(c);
            },
            remove(c) {
                this.values.delete(c);
            },
            contains(c) {
                return this.values.has(c);
            }
        },
        textContent: '',
        innerText: '',
        innerHTML: '',
        offsetHeight: 120
    });

    for (const [selector, classes] of Object.entries({
        '.power-price-widget': [],
        '.error': [],
        '.loader': [],
        '.container': [],
        '.icon': ['hidden'],
        '.device-name': [],
        '.running': ['hidden'],
        '.results': [],
        '.timestamp': ['hidden']
    })) {
        elements[selector] = element(classes);
    }

    return { elements, querySelector: (selector) => elements[selector] };
}

function createHomey({ settings, api }) {
    const listeners = {};

    return {
        listeners,
        getSettings: () => settings,
        api: mock.fn(api),
        __: (key) => key,
        on: (event, listener) => (listeners[event] = listener),
        ready: mock.fn(),
        setHeight: mock.fn()
    };
}

// Runs the widget script and lets the delayed first load and its promises finish.
async function loadWidget(homeyOptions) {
    mock.timers.enable({ apis: ['setTimeout'] });

    const document = createDocument();
    const Homey = createHomey(homeyOptions);
    const context = vm.createContext({ document, setTimeout, console: { log() {} } });

    vm.runInContext(script, context);
    context.onHomeyReady(Homey);
    mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));

    return { document, Homey };
}

const deviceValues = {
    driverId: 'kwh-meter',
    icon: '/drivers/kwh-meter/assets/icon.svg',
    lastUpdate: '25-12-2026 10:00',
    name: 'Dishwasher costs',
    unit: 'kWh',
    results: { usage: '1.5', duration: '1m', costs: '€0.45' },
    isRunning: false
};

describe('Widget page', () => {
    afterEach(() => mock.timers.reset());

    it('is ready and shows a message when no device is selected', async () => {
        const { document, Homey } = await loadWidget({ settings: {}, api: async () => deviceValues });

        assert.equal(Homey.ready.mock.callCount(), 1);
        assert.equal(Homey.api.mock.callCount(), 0);
        assert.equal(document.elements['.error'].textContent, 'errors.widgetNoDevice');
        assert.ok(document.elements['.loader'].classList.contains('hidden'));
    });

    it('is ready and shows the error when loading the device fails', async () => {
        const { document, Homey } = await loadWidget({
            settings: { device: { id: 'deleted' } },
            api: async () => {
                throw new Error('The selected Power Price device no longer exists');
            }
        });

        assert.equal(Homey.ready.mock.callCount(), 1);
        assert.equal(document.elements['.error'].textContent, 'The selected Power Price device no longer exists');
        assert.ok(document.elements['.loader'].classList.contains('hidden'));
        assert.ok(document.elements['.container'].classList.contains('hidden'));
    });

    it('is ready once and resizes on later updates', async () => {
        const { document, Homey } = await loadWidget({ settings: { device: { id: 'kwh-1' }, showDeviceName: true }, api: async () => deviceValues });

        Homey.listeners.updateDevice();
        await new Promise((resolve) => setImmediate(resolve));

        assert.equal(Homey.ready.mock.callCount(), 1);
        assert.equal(Homey.setHeight.mock.callCount(), 1);
        assert.equal(document.elements['.device-name'].innerText, 'Dishwasher costs');
        assert.deepEqual([...Homey.api.mock.calls[0].arguments], ['GET', '/?deviceId=kwh-1']);
    });

    it('clears an earlier error once the device loads', async () => {
        let fail = true;
        const { document, Homey } = await loadWidget({
            settings: { device: { id: 'kwh-1' } },
            api: async () => {
                if (fail) {
                    throw new Error('Homey is busy');
                }
                return deviceValues;
            }
        });

        fail = false;
        Homey.listeners.updateDevice();
        await new Promise((resolve) => setImmediate(resolve));

        assert.equal(document.elements['.error'].textContent, '');
        assert.ok(!document.elements['.container'].classList.contains('hidden'));
    });
});
