// Opens the sample report over file:// in headless Chromium and checks step
// thumbnails, the enlarge dialog, and video playback. Usage:
//   node tests/examples/step-shots/check-report.mjs [report.html] [screenshot dir]
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const report = path.resolve(process.argv[2] || path.join(here, 'reborn-report/index.html'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : '';
const gpu = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
const problems = [];
const check = (ok, message) => { if (!ok) problems.push(message); };
// Full-page captures in Chromium draw the off-screen fixed skip link; hide it only in the picture.
const CAPTURE_STYLE = '.skip { display: none; }';

const browser = await chromium.launch({
  headless: true,
  args: gpu,
  ignoreDefaultArgs: ['--enable-unsafe-swiftshader'],
  executablePath: process.env.REBORN_BROWSER_EXECUTABLE || undefined,
});
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width > 800 ? 900 : 844 } });
    const url = pathToFileURL(report).href;
    const data = await page.goto(url).then(() => page.evaluate(() => JSON.parse(document.getElementById('reborn-data').textContent)));
    for (const test of data.tests) {
      await page.goto(`${url}#tests/${encodeURIComponent(test.id)}`);
      await page.locator('.subtab[data-pane="steps"]').click();
      const attempt = test.attempts[0];
      const expected = attempt.attachments.filter((item) => item.role === 'step').length;
      const thumbs = page.locator('.step .step-shot');
      check(await thumbs.count() === expected, `${width}: ${test.title}: ${await thumbs.count()} thumbnails, expected ${expected}`);
      check(await page.locator('.step:not(.with-shot) .step-shot').count() === 0, `${width}: ${test.title}: thumbnail on a step without a screenshot`);
      if (expected) {
        await thumbs.first().click();
        const dialog = page.locator('dialog[open] img');
        check(await dialog.count() === 1, `${width}: ${test.title}: clicking a thumbnail did not enlarge it`);
        if (shots && test === data.tests[0]) await page.screenshot({ path: path.join(shots, `enlarged-${width}.png`) });
        await page.keyboard.press('Escape');
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        if (shots && test === data.tests[0]) await page.screenshot({ path: path.join(shots, `steps-${width}.png`), fullPage: true, style: CAPTURE_STYLE });
      }
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: ${test.title}: page scrolls sideways`);
    }
    await page.goto(`${url}#files`);
    const videos = page.locator('#panel-files video');
    await page.waitForTimeout(500);
    const states = await videos.evaluateAll((list) => list.map((video) => video.readyState));
    check(states.length === data.tests.length, `${width}: ${states.length} videos on the Files page, expected ${data.tests.length}`);
    check(states.every((state) => state > 0), `${width}: video readyState ${states.join(',')}`);
    check(await page.locator('#panel-files .file-link', { hasText: 'Download video' }).count() === states.length, `${width}: a video has no download link`);
    check(!(await page.locator('#panel-files').innerText()).includes('Not available'), `${width}: a row says Not available`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: Files page scrolls sideways`);
    if (shots) await page.screenshot({ path: path.join(shots, `files-${width}.png`), fullPage: true, style: CAPTURE_STYLE });
    if (width === 1440) {
      const renderer = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl');
        const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
        return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'none';
      });
      console.log(`renderer: ${renderer}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('report check passed');
