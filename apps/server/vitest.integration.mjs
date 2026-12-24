import { defineConfig } from 'vitest/config'

// Not called vitest.config.mjs on purpose: these tests start real servers, so they only run
// when asked for (`npm run test:server`) and not with every `npm test`.
export default defineConfig({
  test: {
    name: 'server',
    environment: 'node',
    include: ['tests/*.test.mjs'],
    testTimeout: 30000,
    hookTimeout: 120000,
  },
})
