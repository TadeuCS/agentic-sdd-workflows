import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const target = process.env.API_TARGET ?? 'http://127.0.0.1:8080';
const proxy = { '/api': { target, changeOrigin: true }, '/healthz': { target, changeOrigin: true } };

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**', 'mock/**'],
      exclude: ['src/main.tsx', 'mock/main.ts', '**/*.d.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
