'use strict';

import Homey from 'homey';
import { sleep, formattedDuration, validDecimals } from '../lib/helpers.mjs';

export default class BaseDevice extends Homey.Device {
    async onInit() {
        this.homey.app.log('[Device] - init =>', this.getName(), this.driver.manifest.id);

        try {
            await this.checkCapabilities();
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - onInit =>`, error);
        }
    }

    async onAdded() {
        this.homey.app.log('[Device] - onAdded =>', this.getName());
        await this.setStoreValues();
        await this.resetValues();
    }

    async onSettings({ newSettings, changedKeys }) {
        try {
            this.homey.app.log('[Device] - onSettings =>', this.driver.id, newSettings);

            if (changedKeys.some((k) => k === 'monetary_unit' || k === 'costs_decimals')) {
                const costs = (this.getStoreValue('costs') && this.getStoreValue('costs').value) || 0;
                const newOptions = { decimals: validDecimals(newSettings.costs_decimals) };

                await this.checkCapabilities(newSettings);

                await this.setMonetaryCapability(costs, newOptions, newSettings.monetary_unit);
            }

            if (changedKeys.some((k) => k === 'usage_decimals')) {
                const newOptions = { decimals: validDecimals(newSettings.usage_decimals) };
                const usage = (this.getStoreValue('usage') && this.getStoreValue('usage').value) || 0;

                // await this.checkCapabilities(newSettings);
                await this.setUsageCapability(usage, newOptions);
            }
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - onSettings =>`, error);
            throw error;
        }
    }

    async onDeleted() {
        this.homey.app.log('[Device] - on =>', this.getName());
    }

    // ---------- Store Values -----------

    async setStoreValues({ price = 0, meter = 0, sessionStart = false } = {}) {
        try {
            this.homey.app.log(`[Device] ${this.getName()} - setStoreValues`, { price, meter });

            await this.setStoreValue('usage', { value: 0 });
            await this.setStoreValue('costs', { value: 0 });
            await this.setStoreValue('calculation-values', {
                price,
                meter,
                starttime: new Date()
            });
            if (!sessionStart) {
                await this.setStoreValue('support-values', {
                    lastDurationEndTime: null,
                    lastDurationInSeconds: 0
                });
            }
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - setStoreValues =>`, error);
            throw error;
        }
    }

    async resetValues() {
        try {
            const settings = this.getSettings();
            const showSecSettings = settings.show_duration_seconds;
            const prettyDuration = formattedDuration(0, this.homey.__, showSecSettings);

            await this.setCapabilityValue('alarm_running', false);
            await this.setCapabilityValue('measure_duration', prettyDuration);
            await this.setCapabilityValue('measure_duration_seconds', 0);
            await this.setMonetaryCapability(0);
            await this.setUsageCapability(0);
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - resetValues =>`, error);
            throw error;
        }
    }

    // ---------- Usage Calculation -----------

    // Flow cards for the same device can run at the same time (e.g. "end" and "start" in one flow).
    // Session actions read and write the same store values, so run them one after another per device.
    runExclusive(task) {
        const run = (this.sessionQueue || Promise.resolve()).then(task);
        this.sessionQueue = run.catch(() => {});

        return run;
    }

    async startUsage(price, meter) {
        return this.runExclusive(async () => {
            try {
                if (this.getCapabilityValue('alarm_running') === true) {
                    throw new Error(this.homey.__('errors.sessionRunning'));
                }

                const settings = this.getSettings();

                await this.setStoreValues({ price, meter, sessionStart: true });

                if (settings.reset_values) {
                    await this.resetValues();
                }

                await this.setCapabilityValue('alarm_running', true);
            } catch (error) {
                this.homey.app.error(`[Device][Error] ${this.getName()} - startUsage =>`, error);
                throw error;
            }
        });
    }

    async endUsage(meter) {
        return this.runExclusive(async () => {
            try {
                await this.applyPriceAndMeter(null, meter, { refreshTotals: false });
                await this.calculateTotals();
            } catch (error) {
                this.homey.app.error(`[Device][Error] ${this.getName()} - endUsage =>`, error);
                throw error;
            }
        });
    }

    async updatePriceAndMeter(price, meter) {
        return this.runExclusive(async () => {
            try {
                await this.applyPriceAndMeter(price, meter);
            } catch (error) {
                this.homey.app.error(`[Device][Error] ${this.getName()} - updatePriceAndMeter =>`, error);
                throw error;
            }
        });
    }

    // Not locked: only call from inside runExclusive. A null price keeps the stored price.
    async applyPriceAndMeter(price, meter, { refreshTotals = true } = {}) {
        if (this.getCapabilityValue('alarm_running') === false) {
            throw new Error(this.homey.__('errors.noSessionRunning'));
        }

        const calculationValues = this.getStoreValue('calculation-values');

        this.homey.app.log(`[Device] ${this.getName()} - updatePriceAndMeter =>`, { price, meter, calculationValues });

        const diffMeter = meter - calculationValues.meter;

        await this.updateUsage(diffMeter);
        await this.updateCosts(diffMeter);

        await this.setStoreValue('calculation-values', { ...calculationValues, price: price ?? calculationValues.price, meter });

        if (refreshTotals && this.getSettings().update_values) {
            await this.calculateTotals(true);
        }
    }

    async updateUsage(newValue) {
        try {
            const oldUsage = this.getStoreValue('usage');
            const previousValue = oldUsage.value || 0;

            this.homey.app.log(`[Device] ${this.getName()} - updateUsage =>`, { previousValue, newValue });

            // Set new usage value and update the timestamp
            await this.setStoreValue('usage', { value: previousValue + newValue });

            this.homey.app.log(`[Device] ${this.getName()} - updateUsage =>`, { value: previousValue + newValue });
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - updateUsage =>`, error);
            throw error;
        }
    }

    async updateCosts(usage) {
        try {
            const meterType = this.driver.manifest.id;
            const calculationValues = this.getStoreValue('calculation-values');
            const price = calculationValues.price;
            const oldCosts = this.getStoreValue('costs');
            const previousCosts = oldCosts.value || 0;

            let costs = price * usage;
            // Calculate the costs

            if (meterType === 'watt-meter' || meterType === 'liquid-meter') {
                costs = (price / 1000) * usage; // Convert from kWh to Wh and m3 to L
            }

            this.homey.app.log(`[Device] ${this.getName()} - updateCosts =>`, { previousCosts, costs, usage });

            await this.setStoreValue('costs', { value: previousCosts + costs });

            this.homey.app.log(`[Device] ${this.getName()} - updateCosts =>`, { value: previousCosts + costs });
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - updateCosts =>`, error);
            throw error;
        }
    }

    async calculateTotals(isRunning = false) {
        try {
            const endTime = new Date();
            const settings = this.getSettings();
            const showSecSettings = settings.show_duration_seconds;
            const usage = this.getStoreValue('usage');
            const costs = this.getStoreValue('costs');
            const calculationValues = this.getStoreValue('calculation-values');

            const diffMs = endTime - new Date(calculationValues.starttime);
            const duration = diffMs / (1000 * 60); // If minite is lower than 1, it will show 0.5 for example
            const durationInSeconds = Math.floor(diffMs / 1000);
            const prettyDuration = formattedDuration(diffMs, this.homey.__, showSecSettings);

            this.homey.app.log(`[Device] ${this.getName()} - calculateTotals =>`, { usage, costs, duration, prettyDuration, showSecSettings });

            await this.setStoreValue('support-values', {
                lastDurationEndTime: endTime,
                lastDurationInSeconds: durationInSeconds
            });

            await this.setCapabilityValueIfChanged('measure_duration', prettyDuration);
            await this.setCapabilityValueIfChanged('measure_duration_seconds', durationInSeconds);
            await this.setCapabilityValueIfChanged('alarm_running', isRunning);
            await this.setMonetaryCapability(costs.value);
            await this.setUsageCapability(usage.value);
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - calculateTotals =>`, error);
            throw error;
        }
    }

    async formattedCosts() {
        try {
            const i18nLang = this.homey.i18n.getLanguage();
            const settings = this.getSettings();
            const deviceCapabilities = this.getCapabilities();
            const getMonetaryCapability = deviceCapabilities.find((d) => d.startsWith('measure_monetary'));
            const rawCostsValue = this.getCapabilityValue(getMonetaryCapability) ?? 0;
            const unit = settings.monetary_unit;
            let currencyUnit = 'EUR';

            if (unit.includes('.')) {
                currencyUnit = unit.split('.')[1];
            }

            const formattedCosts = rawCostsValue.toLocaleString(i18nLang, {
                style: 'currency',
                currency: currencyUnit,
                maximumFractionDigits: validDecimals(settings.costs_decimals)
            });

            this.homey.app.log(`[Device] ${this.getName()} - formattedCosts =>`, { currencyUnit, formattedCosts });

            return formattedCosts;
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - formattedCosts =>`, error);
            throw error;
        }
    }

    // ---------- Capabilities -----------

    async setCapabilityValueIfChanged(capability, value) {
        // Skip writes that would not change anything, to limit storage writes on the Homey.
        if (this.getCapabilityValue(capability) === value) {
            return;
        }

        await this.setCapabilityValue(capability, value);
    }

    async setUsageCapability(value, capabilityOptions = false) {
        try {
            const arrayToFilter = ['measure_monetary', 'measure_duration', 'measure_duration_seconds', 'alarm_running'];
            let deviceCapabilities = this.getCapabilities();
            let getusageCapability = deviceCapabilities.find((d) => !arrayToFilter.some((atf) => d.startsWith(atf)));

            if (!getusageCapability) {
                this.homey.app.log(`[Device] ${this.getName()} - setUsageCapability => No usage capability found, retrying in 5 seconds`);

                await sleep(this.homey, 5000);
                deviceCapabilities = this.getCapabilities();
                getusageCapability = deviceCapabilities.find((d) => !arrayToFilter.some((atf) => d.startsWith(atf)));
            }

            if (capabilityOptions) {
                this.homey.app.log(`[Device] ${this.getName()} - setCapabilityOption =>`, getusageCapability, capabilityOptions);

                const currentCapabilityOptions = await this.getCapabilityOptions(getusageCapability);
                const mergedCapabilityOptions = { ...currentCapabilityOptions, ...capabilityOptions };

                this.homey.app.log(`[Device] ${this.getName()} - setUsageCapabilityOption =>`, {
                    getusageCapability,
                    capabilityOptions,
                    currentCapabilityOptions,
                    mergedCapabilityOptions
                });

                await this.setCapabilityOptions(getusageCapability, mergedCapabilityOptions);
            }
            this.homey.app.log(`[Device] ${this.getName()} - setUsageCapability =>`, getusageCapability, value, capabilityOptions);

            await this.setCapabilityValueIfChanged(getusageCapability, value);
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - setUsageCapability =>`, error);
            throw error;
        }
    }

    findMonetaryCapability(preferredCapability) {
        const deviceCapabilities = this.getCapabilities();

        // Prefer the capability matching the selected currency; fall back to any monetary capability.
        if (preferredCapability && deviceCapabilities.includes(preferredCapability)) {
            return preferredCapability;
        }

        return deviceCapabilities.find((d) => d.startsWith('measure_monetary'));
    }

    async setMonetaryCapability(value, capabilityOptions = false, monetaryUnit = this.getSettings().monetary_unit) {
        try {
            let getMonetaryCapability = this.findMonetaryCapability(monetaryUnit);

            if (!getMonetaryCapability) {
                this.homey.app.log(`[Device] ${this.getName()} - setMonetaryCapability => No monetary capability found, retrying in 5 seconds`);

                await sleep(this.homey, 5000);
                getMonetaryCapability = this.findMonetaryCapability(monetaryUnit);
            }

            if (!getMonetaryCapability) {
                throw new Error(this.homey.__('errors.noMonetaryCapability'));
            }

            if (capabilityOptions) {
                const currentCapabilityOptions = await this.getCapabilityOptions(getMonetaryCapability);
                const mergedCapabilityOptions = { ...currentCapabilityOptions, ...capabilityOptions };

                this.homey.app.log(`[Device] ${this.getName()} - setMonetaryCapabilityOption =>`, {
                    getMonetaryCapability,
                    capabilityOptions,
                    currentCapabilityOptions,
                    mergedCapabilityOptions
                });

                await this.setCapabilityOptions(getMonetaryCapability, mergedCapabilityOptions);
            }
            this.homey.app.log(`[Device] ${this.getName()} - setMonetaryCapability =>`, getMonetaryCapability, value, capabilityOptions);

            await this.setCapabilityValueIfChanged(getMonetaryCapability, value);
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - setMonetaryCapability =>`, error);
            throw error;
        }
    }

    async checkCapabilities(overrideSettings = false) {
        try {
            const settings = overrideSettings || this.getSettings();
            const driverCapabilities = this.driver.manifest.capabilities.filter((c) => c !== 'measure_monetary');
            const deviceCapabilities = this.getCapabilities();
            const settingsCapabilities = [settings.monetary_unit];
            const combinedCapabilities = [...new Set([...driverCapabilities, ...settingsCapabilities])];

            this.homey.app.log(`[Device] ${this.getName()} - Found capabilities =>`, deviceCapabilities);

            await this.updateCapabilities(combinedCapabilities, deviceCapabilities);
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - checkCapabilities =>`, error);
            throw error;
        }
    }

    async updateCapabilities(driverCapabilities, deviceCapabilities) {
        try {
            const newC = driverCapabilities.filter((d) => !deviceCapabilities.includes(d));
            const oldC = deviceCapabilities.filter((d) => !driverCapabilities.includes(d));

            this.homey.app.debug(`[Device] ${this.getName()} - Capabilities to remove =>`, oldC);
            this.homey.app.debug(`[Device] ${this.getName()} - Capabilities to add =>`, newC);

            // Await each change so callers can rely on the capability list being up to date afterwards.
            for (const c of oldC) {
                this.homey.app.log(`[Device] ${this.getName()} - updateCapabilities => Remove `, c);
                await this.removeCapability(c).catch((e) => this.homey.app.error(`[Device][Error] ${this.getName()} - removeCapability ${c} =>`, e));
            }
            for (const c of newC) {
                this.homey.app.log(`[Device] ${this.getName()} - updateCapabilities => Add `, c);
                await this.addCapability(c).catch((e) => this.homey.app.error(`[Device][Error] ${this.getName()} - addCapability ${c} =>`, e));
            }
        } catch (error) {
            this.homey.app.error(`[Device][Error] ${this.getName()} - updateCapabilities =>`, error);
            throw error;
        }
    }
}
