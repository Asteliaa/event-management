const { test, expect } = require('@playwright/test');
const { organizerToken, createEvent, register, registerFor, asUser } = require('../helpers');

test('чат: сообщение видно другому участнику сразу, незаписанный писать не может', async ({ browser }) => {
  const ev = await createEvent(await organizerToken(), { capacity: 10 });
  const a = await register('Чат Первый');
  const b = await register('Чат Второй');
  const c = await register('Чат Посторонний');
  await registerFor(a.token, ev.id);
  await registerFor(b.token, ev.id);

  const pages = [];
  for (const u of [a, b, c]) {
    const ctx = await browser.newContext();
    await asUser(ctx, u.token);
    const p = await ctx.newPage();
    await p.goto(`/events/${ev.id}`);
    pages.push(p);
  }
  const [pa, pb, pc] = pages;
  const text = `Привет из e2e ${Date.now()}`;
  await expect(pa.getByLabel('Сообщение')).toBeEnabled({ timeout: 15_000 });
  await expect(pb.getByLabel('Сообщение')).toBeEnabled({ timeout: 15_000 });
  await pa.getByLabel('Сообщение').fill(text);
  await pa.getByRole('button', { name: 'Отправить' }).click();
  await expect(pb.getByText(text)).toBeVisible({ timeout: 10_000 });

  await expect(pc.getByText('Чат участников откроется после регистрации')).toBeVisible();
  await expect(pc.getByLabel('Сообщение')).toHaveCount(0);
});
