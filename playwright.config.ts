import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './src',
  outputDir: './test-results',
  reporter: [['list']],
});