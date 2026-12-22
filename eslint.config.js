// @ts-check
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

// Baseline config. Rules that the existing code breaks widely are warnings for now, so lint
// can run in CI without blocking while they are paid down (see IMPLEMENTATION_PLAN.md A5).
module.exports = tseslint.config(
  {
    files: ['src/**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'pp', style: 'camelCase' }],
      '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'pp', style: 'kebab-case' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@angular-eslint/prefer-inject': 'warn',
      // The Angular 22 migration marked every component that relied on the old default as Eager.
      // Several still change plain fields after async work, so OnPush needs signals there first.
      '@angular-eslint/prefer-on-push-component-change-detection': 'warn',
      '@angular-eslint/component-class-suffix': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['src/**/*.spec.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    files: ['src/**/*.html'],
    // The accessibility set errors on clickable elements that a keyboard cannot reach or
    // trigger (U8). Use a <button>, or a card's `.list-card__open` button, instead.
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
  },
);
