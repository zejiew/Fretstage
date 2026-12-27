import { alphaTab } from '@coderline/alphatab-vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    alphaTab(),
    cloudflare({
      viteEnvironment: { name: 'worker' },
    }),
  ],
  environments: {
    worker: {
      build: {
        sourcemap: true,
      },
    },
  },
});
