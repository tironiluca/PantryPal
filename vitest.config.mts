/// <reference types="vitest" />
import { defineConfig } from 'vite';
import angular from '@analogjs/vite-plugin-angular';

// West of Greenwich a bare date such as "2026-03-23" is the day before to `new Date()`. In UTC, where
// CI runs, that mistake cannot show, so the tests run in Los Angeles unless a zone is given.
process.env['TZ'] ??= 'America/Los_Angeles';

export default defineConfig(() => ({
  plugins: [angular()],
  test: {
    globals: true,
    setupFiles: ['src/test-setup.ts'],
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      // Only report on files actually exercised by a test. Scanning every
      // source file (including untested ones) for a 0%-coverage baseline
      // trips up the coverage tool's parser on some Angular class-field
      // syntax, so we skip that broader "all files" scan.
      all: false,
      thresholds: {
        statements: Number(process.env['COVERAGE_THRESHOLD'] ?? 80),
        branches: Number(process.env['COVERAGE_THRESHOLD'] ?? 80),
        functions: Number(process.env['COVERAGE_THRESHOLD'] ?? 80),
        lines: Number(process.env['COVERAGE_THRESHOLD'] ?? 80),
      },
    },
  },
}));
