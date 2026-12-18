import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'virtual:pwa-register': fileURLToPath(
        new URL('./src/pwa/virtualPwaStub.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'jsdom',
  },
});
