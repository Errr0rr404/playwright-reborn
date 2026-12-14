import { defineConfig, devices } from '@playwright/test';

// A small sample for step thumbnails and videos: run `npm run build`, then
// `npx playwright test -c tests/examples/step-shots`. The report lands in
// tests/examples/step-shots/reborn-report/.
const gpu = process.platform === 'darwin'
  ? { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] }
  : {};

export default defineConfig({
  testDir: '.',
  timeout: 15_000,
  forbidOnly: true,
  reporter: [
    ['list'],
    ['../../../dist/index.js', {
      outputFolder: 'reborn-report',
      open: 'never',
      inline: true,
      screenshots: 'steps',
      steps: 'user',
      // REBORN_INLINE_VIDEOS=0 links the videos as files beside the report instead.
      inlineVideos: process.env.REBORN_INLINE_VIDEOS !== '0',
    }],
  ],
  use: {
    video: 'on',
    screenshot: 'off',
    launchOptions: { ...gpu, executablePath: process.env.REBORN_BROWSER_EXECUTABLE || undefined },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
