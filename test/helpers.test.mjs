import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { formattedDuration, sleep, validDecimals } from '../lib/helpers.mjs';

const i18n = (key) => ({ 'helpers.daysShort': 'd', 'helpers.hoursShort': 'h', 'helpers.minutesShort': 'm', 'helpers.secondsShort': 's' })[key];

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formattedDuration', () => {
    const cases = [
        // [milliseconds, showSeconds, expected]
        [0, true, '0s'],
        [0, false, '0s'],
        [999, true, '0s'], // shorter than a second
        [999, false, '0s'],
        [SECOND, true, '1s'],
        [59 * SECOND, false, '59s'],
        [MINUTE, true, '1m'],
        [MINUTE + SECOND, true, '1m 1s'],
        [MINUTE + SECOND, false, '1m'],
        [59 * MINUTE + 58 * SECOND, true, '59m 58s'],
        [HOUR + SECOND, true, '1h 1s'],
        [HOUR + SECOND, false, '1h'],
        [2 * HOUR + 7 * SECOND, true, '2h 7s'],
        [DAY, true, '1d'],
        [DAY + HOUR + MINUTE + SECOND, true, '1d 1h 1m 1s'],
        [DAY + HOUR + MINUTE + SECOND, false, '1d 1h 1m'],
        [27 * DAY + 23 * HOUR + 59 * MINUTE + 59 * SECOND, true, '27d 23h 59m 59s']
    ];

    for (const [ms, showSeconds, expected] of cases) {
        it(`formats ${ms} ms (seconds ${showSeconds ? 'on' : 'off'}) as "${expected}"`, () => {
            assert.equal(formattedDuration(ms, i18n, showSeconds), expected);
        });
    }

    it('shows the total number of days for sessions longer than a month', () => {
        assert.equal(formattedDuration(40 * DAY + 2 * HOUR, i18n, true), '40d 2h');
    });
});

describe('sleep', () => {
    it('waits using homey.setTimeout so Homey can clear the timer', async () => {
        const calls = [];
        const homey = {
            setTimeout: (fn, ms) => {
                calls.push(ms);
                fn();
            }
        };

        await sleep(homey, 5000);

        assert.deepEqual(calls, [5000]);
    });
});

describe('validDecimals', () => {
    for (const value of [0, 2, 6]) {
        it(`keeps ${value}`, () => {
            assert.equal(validDecimals(value), value);
        });
    }

    // An emptied number setting is null, and older devices may not have the setting at all.
    for (const value of [null, undefined, -1, 7, 1.5, '2', NaN]) {
        it(`falls back to 2 for ${String(value)}`, () => {
            assert.equal(validDecimals(value), 2);
        });
    }
});

describe('Locales', () => {
    const dir = new URL('../locales/', import.meta.url);
    const english = JSON.parse(readFileSync(new URL('en.json', dir), 'utf8'));

    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        it(`${file} has every error message, with the same placeholders as English`, () => {
            const locale = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));

            for (const [key, text] of Object.entries(english.errors)) {
                const translated = locale.errors?.[key];
                assert.equal(typeof translated, 'string', `errors.${key} is missing`);
                assert.deepEqual(translated.match(/__\w+__/g), text.match(/__\w+__/g), `errors.${key} placeholders differ`);
            }
        });
    }
});
