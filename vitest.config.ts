import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Integration tests may talk to cloud databases over the internet.
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
