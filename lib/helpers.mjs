// Uses homey.setTimeout so the timer is cleared automatically when the app is destroyed.
const sleep = async function (homey, ms) {
    return new Promise((resolve) => {
        homey.setTimeout(resolve, ms);
    });
};

const formattedDuration = function (milliSeconds, i18n, showSecSettings) {
    if(milliSeconds === 0) {
        return`0${i18n('helpers.secondsShort')}`;
    }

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

    return TimeString.trim();
};

export { sleep, formattedDuration };
