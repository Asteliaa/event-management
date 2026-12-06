const { test, expect } = require('@playwright/test');
const { organizerToken, createEvent, register, registerFor, asUser, auth, api } = require('../helpers');

test('места закончились: очередь, освобождение места, автозапись', async ({ browser }) => {
  const ev = await createEvent(await organizerToken(), { capacity: 1 });
  const first = await register('Первый Участник');
  const second = await register('Второй Участник');
  const reg = await registerFor(first.token, ev.id);

  const ctx = await browser.newContext();
  await asUser(ctx, second.token);
  const page = await ctx.newPage();
  await page.goto(`/events/${ev.id}`);
  await expect(page.getByText('Все места заняты')).toBeVisible();
  await page.getByLabel(/автоматически/).check();
  await page.getByRole('button', { name: 'Встать в очередь' }).click();
  await expect(page.getByText('Вы в листе ожидания').first()).toBeVisible();
  await expect(page.getByText('Вы первый в очереди')).toBeVisible();

  // первый участник отказывается: место достаётся ожидающему автоматически
  const http = await api();
  const res = await http.delete(`/api/v1/registrations/${reg.id}`, { headers: auth(first.token) });
  expect(res.ok()).toBeTruthy();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Вы записаны')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await ctx.close();
});
