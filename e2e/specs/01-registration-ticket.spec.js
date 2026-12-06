const { test, expect } = require('@playwright/test');
const { organizerToken, createEvent, unique, PASSWORD } = require('../helpers');

test('регистрация, выход, вход, запись, билет и файл .ics', async ({ page }) => {
  const ev = await createEvent(await organizerToken(), { capacity: 50 });
  const email = `${unique('e2e')}@example.test`;

  await page.goto('/register');
  await page.getByLabel('Имя и фамилия').fill('Тест Участник');
  await page.getByLabel('Почта').fill(email);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Зарегистрироваться' }).click();
  await expect(page).toHaveURL(/\/profile/);

  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.goto('/login');
  await page.getByLabel('Почта').fill(email);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).toHaveURL(/\/profile/);

  await page.goto(`/events/${ev.id}`);
  await page.getByRole('button', { name: 'Записаться' }).click();
  await expect(page.getByText('Вы записаны')).toBeVisible();

  await page.getByRole('link', { name: /Открыть билет/ }).click();
  await expect(page.getByAltText('QR-код билета')).toBeVisible();

  await page.goto(`/events/${ev.id}`);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: /Добавить в календарь/ }).first().click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.ics$/);
});
