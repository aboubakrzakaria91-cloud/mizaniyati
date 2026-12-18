// `npm run lint`: catches names used but never imported or declared (a missing import only fails at runtime,
// on the one path that uses it) and unused leftovers. The app is plain JavaScript, so this is its type check.
import globals from 'globals';

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-redeclare': 'error',
  'no-dupe-keys': 'error',
  'no-unreachable': 'error',
  eqeqeq: ['error', 'smart'],
};

export default [
  { ignores: ['dist/', 'build/', 'docs/', 'android/', 'lab/', 'node_modules/', '.claude/', '.data/'] },
  {
    files: ['src/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser } },
    rules,
  },
  {
    files: ['scripts/**/*.mjs', 'test/**/*.mjs', 'server/**/*.js', 'api/**/*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } },
    rules,
  },
];
