const { test, expect } = require('@playwright/test');
const { adminToken, register, asUser, auth, api, unwrap } = require('../helpers');

test('администратор меняет роль и деактивирует пользователя', async ({ browser }) => {
  const user = await register('Админ Цель');
  const ctx = await browser.newContext();
  await asUser(ctx, await adminToken());
  const page = await ctx.newPage();
  await page.goto('/admin/users');
  await page.getByLabel('Поиск').fill(user.email);
  const row = page.getByRole('row', { name: new RegExp(user.email) });
  await expect(row).toBeVisible();
  await row.getByLabel('Роль').selectOption('organizer');
  await expect(row.getByLabel('Роль')).toHaveValue('organizer');
  await row.getByRole('button', { name: 'Деактивировать' }).click();
  await expect(page.getByRole('row', { name: new RegExp(user.email) }).getByText(/Деактивирован/).first()).toBeVisible();

  const http = await api();
  const me = await http.get('/api/v1/auth/me', { headers: auth(user.token) });
  expect(me.ok()).toBeFalsy();
  await ctx.close();
});
