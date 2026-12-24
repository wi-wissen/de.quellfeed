import { defineConfig } from 'vitest/config'

// Real browsers and a real server, so only on request: `npm run test:extension`.
export default defineConfig({
  test: {
    name: 'extension',
    environment: 'node',
    include: ['tests/*.test.mjs'],
    testTimeout: 60000,
    hookTimeout: 120000,
  },
})
