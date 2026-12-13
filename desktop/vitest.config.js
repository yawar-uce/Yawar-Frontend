import { defineConfig } from 'vitest/config';

export default defineConfig({
  // src/ is the main process; shell/ holds the pages of the shell (the offline screen) and the logic they share with the tests.
  test: { name: 'desktop', include: ['src/**/*.test.js', 'shell/**/*.test.js'], environment: 'node' },
});
