import { defineConfig } from 'vitest/config';

export default defineConfig({
  // shell/ is the code that runs inside the app next to the web app, scripts/ the build, test/ the checks of the Android project.
  test: { name: 'mobile', include: ['shell/**/*.test.js', 'scripts/**/*.test.mjs', 'test/**/*.test.js'], environment: 'node' },
});
