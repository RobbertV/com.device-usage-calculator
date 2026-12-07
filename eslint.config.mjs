import js from '@eslint/js';
import globals from 'globals';
import prettier from 'eslint-config-prettier';
import homeyApp from 'eslint-plugin-homey-app';

export default [
    {
        ignores: ['.homeybuild/**', 'node_modules/**']
    },
    js.configs.recommended,
    homeyApp.configs['flat/recommended'],
    {
        files: ['**/*.mjs'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: globals.node
        }
    },
    {
        // Homey widget API files are CommonJS.
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'commonjs',
            globals: globals.node
        }
    },
    {
        // Tests run in plain Node, not in the Homey app lifecycle.
        files: ['test/**'],
        rules: {
            'homey-app/global-timers': 'off'
        }
    },
    // Formatting is handled by Prettier (.prettierrc); keep it last so it switches off conflicting rules.
    prettier
];
