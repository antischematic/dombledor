import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './packages',
  outputDir: './test-results',
  reporter: [['list']],
});