const { test, expect } = require('@playwright/test');
const { register, asUser } = require('../helpers');

test('вход по QR: компьютер показывает код, телефон подтверждает, открывается кабинет', async ({ browser }) => {
  const user = await register('QR Пользователь');
  const desktop = await browser.newContext();
  const dpage = await desktop.newPage();
  await dpage.goto('/login');
  const showQr = dpage.getByRole('button', { name: /QR-код/ });
  const available = await showQr.waitFor({ timeout: 5000 }).then(() => true, () => false);
  test.skip(!available, 'Вход по QR работает только при Redis на сервере');

  const started = dpage.waitForResponse((r) => r.url().includes('/auth/qr/start'));
  await showQr.click();
  const body = await (await started).json();
  const id = (body.data || body).id;
  await expect(dpage.getByAltText('QR-код для входа')).toBeVisible();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await asUser(phone, user.token);
  const ppage = await phone.newPage();
  await ppage.goto(`/qr-login/${id}`);
  await ppage.getByRole('button', { name: 'Подтвердить вход' }).click();
  await expect(ppage.getByText(/Вход подтвержден/)).toBeVisible();

  await expect(dpage).toHaveURL(/\/profile/, { timeout: 15_000 });
  await desktop.close(); await phone.close();
});
