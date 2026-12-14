import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formattedDuration, sleep } from '../lib/helpers.mjs';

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
        [999, true, ''],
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
