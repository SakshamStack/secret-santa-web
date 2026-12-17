import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
      '@lambda': path.resolve(__dirname, 'lambda'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
});
