import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'state-storage': ['dexie', 'zustand'],
          'media-dsp': ['mp4-muxer', 'soundtouchjs', '@breezystack/lamejs'],
          'ui-icons': ['lucide-react'],
        },
      },
    },
  },
});
