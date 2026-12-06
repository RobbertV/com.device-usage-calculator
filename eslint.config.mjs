import js from '@eslint/js';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

export default [
    {
        ignores: ['.homeybuild/**', 'node_modules/**']
    },
    js.configs.recommended,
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
    // Formatting is handled by Prettier (.prettierrc); keep it last so it switches off conflicting rules.
    prettier
];
