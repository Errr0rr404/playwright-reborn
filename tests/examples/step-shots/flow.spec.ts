import { expect, step, test } from '../../../dist/fixture.js';

const page = (title: string, body: string) => `
  <main style="font-family: system-ui, sans-serif; background:#f4f1ea; color:#1c1915; padding:40px; min-height:100vh; font-size:48px">
    <style>input { font-size: 40px; }</style>
    <h1>${title}</h1>${body}
  </main>`;

test.describe('checkout flow', () => {
  test('pays for a cart with repeated steps', async ({ page: browser }) => {
    await step('open the cart', async () => {
      await browser.setContent(page('Cart', '<p id="count">2 items</p>'));
      await expect(browser.locator('#count')).toHaveText('2 items');
    });
    await step('fill the form', async () => {
      await browser.setContent(page('Details', '<label>Name <input id="name"></label>'));
      await step('enter the name', async () => {
        await browser.locator('#name').fill('Sample Person');
      });
      await step('check the summary', async () => {
        await expect(browser.locator('#name')).toHaveValue('Sample Person');
      });
    });
    await step('open the cart', async () => {
      await browser.setContent(page('Cart again', '<p id="count">2 items, ready to pay</p>'));
    });
    await step('pay', async () => {
      await browser.setContent(page('Paid', '<p>Thank you.</p>'));
    });
  });

  test('reads the receipt', async ({ page: browser }) => {
    await step('open the receipt', async () => {
      await browser.setContent(page('Receipt', '<p id="total">$14</p>'));
    });
    await step('read the total', async () => {
      await expect(browser.locator('#total')).toHaveText('$14');
    });
  });
});
