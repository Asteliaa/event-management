const { test, expect } = require('@playwright/test');
const { organizerToken, createEvent, register, registerFor, asUser, auth, api, unwrap } = require('../helpers');

test('организатор создаёт и публикует мероприятие, отмечает участника по QR, повторная отметка помечена как уже сделанная', async ({ browser }) => {
  const orgToken = await organizerToken();
  const ctx = await browser.newContext();
  await asUser(ctx, orgToken);
  const page = await ctx.newPage();
  await page.goto('/organizer/events/new');
  const title = `E2E организатор ${Date.now()}`;
  await page.getByRole('textbox', { name: /^Название/ }).fill(title);
  await page.getByLabel(/Часовой пояс/).selectOption('Europe/Minsk');
  const day = new Date(Date.now() + 48 * 3600e3);
  const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00`;
  await page.getByLabel('Начало').fill(local(day));
  await page.getByLabel('Окончание').fill(local(new Date(day.getTime() + 2 * 3600e3)));
  await page.getByLabel('Город').fill('Минск');
  await page.getByLabel('Место проведения').fill('Коворкинг');
  await page.getByRole('button', { name: /Опубликовать/ }).click();
  await expect(page).not.toHaveURL(/\/events\/new/, { timeout: 15_000 });

  const http = await api();
  let ev;
  await expect.poll(async () => {
    const mine = await unwrap(await http.get('/api/v1/events/managed?limit=100', { headers: auth(orgToken) }));
    ev = (Array.isArray(mine) ? mine : mine.data).find((e) => e.title === title);
    return Boolean(ev);
  }, { timeout: 15_000 }).toBe(true);
  expect(ev, 'мероприятие создано').toBeTruthy();
  expect(ev.status).toBe('published');

  // отметка на входе открывается за 2 часа до начала: для неё берётся мероприятие, которое начнётся через час
  const soon = await createEvent(orgToken, { capacity: 5 }, 60);
  const guest = await register('Гость Входа');
  const reg = await registerFor(guest.token, soon.id);
  const ticket = await unwrap(await http.get(`/api/v1/registrations/${reg.id}/ticket`, { headers: auth(guest.token) }));

  const first = await http.post(`/api/v1/events/${soon.id}/check-in`, { headers: auth(orgToken), data: { token: ticket.token } });
  expect(first.ok()).toBeTruthy();
  const again = await http.post(`/api/v1/events/${soon.id}/check-in`, { headers: auth(orgToken), data: { token: ticket.token } });
  expect(again.ok()).toBeTruthy();
  expect((await unwrap(again)).alreadyCheckedIn).toBe(true);

  await page.goto(`/organizer/events/${soon.id}/scanner`);
  await expect(page.getByRole('heading', { name: /Сканер/ })).toBeVisible();
  await ctx.close();
});
