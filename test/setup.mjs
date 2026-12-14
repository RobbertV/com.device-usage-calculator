// The `homey` module only exists on a Homey at runtime. Resolve it to a test mock instead.
import { registerHooks } from 'node:module';

const mockUrl = new URL('./mocks/homey.mjs', import.meta.url).href;

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'homey') {
            return { url: mockUrl, shortCircuit: true };
        }

        return nextResolve(specifier, context);
    }
});
