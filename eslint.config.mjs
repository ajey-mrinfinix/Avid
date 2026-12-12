import js from '@eslint/js'
import tsParser from '@typescript-eslint/parser'
import globals from 'globals'

export default [
  { ignores: ['**/dist/**', '**/node_modules/**', 'artifacts/**', '**/.runtime/**'] },
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    ...js.configs.recommended,
    languageOptions: { globals: { ...globals.browser, ...globals.node, chrome: 'readonly', Office: 'readonly', Word: 'readonly' } },
    rules: {
      ...js.configs.recommended.rules,
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tsParser },
    rules: {
      // TypeScript checks declarations, JSX references and browser types for these files.
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-redeclare': 'off',
    },
  },
]
