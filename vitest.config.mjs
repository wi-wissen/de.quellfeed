import { defineConfig } from 'vitest/config'

// One run for the whole repository; each workspace keeps its own environment.
export default defineConfig({
  test: { projects: ['apps/*/vitest.config.mjs', 'packages/*/vitest.config.mjs'] },
})
