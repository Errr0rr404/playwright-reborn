import { test as base, expect, type TestInfo } from '@playwright/test';
import { forgetPage, pageFor, rememberPage } from './context';

type Attacher = { attach(name: string, options: { body: Buffer; contentType: string }): Promise<void> };

// Counts the steps started in each attempt, so a step shot names its step even
// when two steps share a title.
const stepCounts = new WeakMap<TestInfo, number>();

async function shot(name: string, testInfo?: TestInfo, target?: Attacher): Promise<void> {
  let info = testInfo;
  if (!info) {
    try {
      info = test.info();
    } catch {
      return;
    }
  }
  const page = pageFor(info);
  if (!page) return;
  try {
    const body = await page.screenshot({ timeout: 5_000 });
    // Attaching through the step (Playwright 1.51+) ties the image to that step
    // in the reporter; older versions fall back to the test.
    await (target || info).attach(name, { body, contentType: 'image/png' });
  } catch {
    // A closed page should not hide the test result.
  }
}

function screenshotMode(): string {
  return process.env.REBORN_SCREENSHOTS || 'failure';
}

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    rememberPage(testInfo, page);
    try {
      await use(page);
      const mode = screenshotMode();
      const failed = testInfo.status === 'failed' || testInfo.status === 'timedOut' || testInfo.status === 'interrupted'
        || (testInfo.status === 'passed' && testInfo.expectedStatus === 'failed');
      if ((mode === 'last' || mode === 'steps') && !failed) await shot('reborn:last', testInfo);
      if ((mode === 'failure' || mode === 'last' || mode === 'steps') && failed) await shot('reborn:failure', testInfo);
    } finally {
      forgetPage(testInfo);
    }
  },
});

export { expect };

export async function step<T>(title: string, body: () => Promise<T> | T): Promise<T> {
  const testInfo = test.info();
  return test.step(title, async (stepInfo?: Partial<Attacher>) => {
    const index = (stepCounts.get(testInfo) || 0) + 1;
    stepCounts.set(testInfo, index);
    const name = `reborn:step#${index}:${title}`;
    const target = stepInfo && typeof stepInfo.attach === 'function' ? stepInfo as Attacher : undefined;
    try {
      const value = await body();
      if (screenshotMode() === 'steps') await shot(name, testInfo, target);
      return value;
    } catch (error) {
      if (screenshotMode() === 'steps') await shot(name, testInfo, target);
      throw error;
    }
  });
}
