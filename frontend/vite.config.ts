import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  server: {
    port: 3000,
    // Tests read these as text. Named one by one: the folder above also holds data/ with secrets.
    fs: { allow: ['.', '../DESIGN.md', '../docs/guide/src/data'] },
    proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:8000', ws: true } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Read as text by src/test/design.test.ts; other styles stay out of the tests.
    css: { include: [/index\.css/] },
  },
})
