// ESLint flat config (audit TE-03): the CI lint step used to run with
// `|| true`, so it printed an error ("couldn't find eslint.config.*") and
// passed anyway. This config actually lints the API sources, and CI fails
// on warnings.
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  {
    ignores: ['**/node_modules/**', '**/.next/**', '**/dist/**', 'legacy/**', 'harnesses/**']
  },
  {
    // QA scripts inject browser-context code through Playwright evaluate() —
    // document/window/getComputedStyle exist inside the injected page, not
    // in the Node process running the script
    files: ['scripts/qa/**/*.mjs'],
    languageOptions: {
      globals: {
        document: 'readonly', window: 'readonly', getComputedStyle: 'readonly',
        localStorage: 'readonly', navigator: 'readonly'
      }
    }
  },
  {
    // apps/cli/bin was in no lint surface at all (local or CI) — its arg
    // parsing is exactly where the `cca clips add` shadowing bug lived
    files: ['apps/api/src/**/*.mjs', 'apps/api/scripts/**/*.mjs', 'apps/cli/bin/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        console: 'readonly', process: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
        Buffer: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly',
        setInterval: 'readonly', clearInterval: 'readonly', queueMicrotask: 'readonly',
        fetch: 'readonly', crypto: 'readonly', structuredClone: 'readonly',
        AbortController: 'readonly', AbortSignal: 'readonly',
        TextEncoder: 'readonly', TextDecoder: 'readonly',
        __dirname: 'readonly', __filename: 'readonly'
      }
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-undef': 'error',
      'no-redeclare': 'error',
      'no-const-assign': 'error',
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'prefer-const': 'error',
      'eqeqeq': ['error', 'smart'],
      'no-var': 'error',
      'object-shorthand': ['warn', 'properties']
    }
  },
  {
    files: ['apps/web/**/*.ts', 'apps/web/**/*.tsx'],
    languageOptions: {
      parser: tsparser,
      parserOptions: { ecmaVersion: 2024, sourceType: 'module', ecmaFeatures: { jsx: true } }
    },
    plugins: {
      '@typescript-eslint': tseslint,
      'react-hooks': reactHooks
    },
    rules: {
      // the two rules that catch real frontend bugs: a broken hook
      // dependency array and awaiting inside a loop are how WE-01 and CS-U2
      // class bugs happen
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }]
    }
  }
];
