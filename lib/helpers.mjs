// Uses homey.setTimeout so the timer is cleared automatically when the app is destroyed.
const sleep = async function (homey, ms) {
    return new Promise((resolve) => {
        homey.setTimeout(resolve, ms);
    });
};

// The decimals settings allow 0 to 6. An emptied number setting is null, so fall back to the default.
const DEFAULT_DECIMALS = 2;

const validDecimals = function (value) {
    return Number.isInteger(value) && value >= 0 && value <= 6 ? value : DEFAULT_DECIMALS;
};

const formattedDuration = function (milliSeconds, i18n, showSecSettings) {
    const totalSeconds = Math.floor(milliSeconds / 1000);
    const duration = {
        days: Math.floor(totalSeconds / 86400),
        hours: Math.floor((totalSeconds % 86400) / 3600),
        minutes: Math.floor((totalSeconds % 3600) / 60),
        seconds: totalSeconds % 60
    };

    const showSeconds = duration.days || duration.hours || duration.minutes ? showSecSettings : true;

    let TimeString = '';
    TimeString += duration.days ? `${duration.days}${i18n('helpers.daysShort')} ` : '';
    TimeString += duration.hours ? `${duration.hours}${i18n('helpers.hoursShort')} ` : '';
    TimeString += duration.minutes ? `${duration.minutes}${i18n('helpers.minutesShort')} ` : '';
    if (showSeconds) {
        TimeString += duration.seconds ? `${duration.seconds}${i18n('helpers.secondsShort')}` : '';
    }

    // Sessions shorter than a second have nothing to show above, so show "0s" instead of an empty string.
    return TimeString.trim() || `0${i18n('helpers.secondsShort')}`;
};

export { sleep, formattedDuration, validDecimals };
