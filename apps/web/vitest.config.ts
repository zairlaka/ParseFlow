import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['components/**/*.test.tsx', 'lib/**/*.test.ts', 'app/**/*.test.tsx'],
    setupFiles: ['./test/setup.ts'],
  },
});
