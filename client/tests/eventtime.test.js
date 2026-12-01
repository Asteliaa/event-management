// Время мероприятия на всех экранах показывается в поясе мероприятия, независимо от пояса браузера (node --test).
// Пояс браузера подменяется переменной TZ в отдельном процессе: форматтеры кэшируются и после смены TZ внутри процесса устарели бы
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const formatUrl = pathToFileURL(join(root, 'utils', 'format.js')).href;
const notificationsUrl = pathToFileURL(join(root, 'utils', 'notifications.js')).href;

// Мероприятие в Минске (UTC+3): 5 декабря 2026, 18:00 по месту проведения
const START = '2026-12-05T15:00:00.000Z';
const TZ_EVENT = 'Europe/Minsk';

// Все экраны вызывают formatEventMoment / eventDateParts / notificationText: результат каждого из них в заданном поясе браузера
function screensIn(browserTz) {
  const code = `
    import { formatEventMoment, eventDateParts } from '${formatUrl}';
    import { notificationText } from '${notificationsUrl}';
    const start = '${START}', tz = '${TZ_EVENT}';
    const n = { type: 'event_rescheduled', event: { title: 'Тест' }, payload: { kind: 'moved', startsAt: start, timezone: tz } };
    console.log(JSON.stringify({
      каталог: formatEventMoment(start, tz),
      карточка: formatEventMoment(start, tz, { date: 'long', zone: false }),
      регистрации: formatEventMoment(start, tz),
      очередь: formatEventMoment(start, tz),
      организатор: formatEventMoment(start, tz, { date: 'short' }),
      админка: formatEventMoment(start, tz, { date: 'short' }),
      уведомление: notificationText(n),
      листок: eventDateParts(start, tz),
    }));`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: browserTz }, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

test('пояс браузера не совпадает с поясом мероприятия: на всех экранах 18:00 и день по месту проведения', () => {
  for (const browserTz of ['America/New_York', 'Asia/Tokyo', 'Europe/Berlin', 'UTC']) {
    const s = screensIn(browserTz);
    for (const [screen, text] of Object.entries(s)) {
      if (screen === 'листок') continue;
      assert.match(String(text), /18:00/, `${screen} (браузер ${browserTz}): ${text}`);
      assert.doesNotMatch(String(text), /(1[0-7]|0\d|19|2\d):\d\d(?!.*18:00)/, `${screen}: лишнее время ${text}`);
    }
    assert.equal(s.листок.day, '5');
    assert.match(s.уведомление, /5 декабря 2026 г\., 18:00/);
  }
});

test('Токио: день по месту мероприятия, а не по браузеру; пояс показан, если отличается', () => {
  // 23:30 в Минске 5 декабря – у браузера в Токио уже 6 декабря
  const code = `
    import { formatEventMoment, eventDateParts } from '${formatUrl}';
    const d = '2026-12-05T20:30:00.000Z';
    console.log(JSON.stringify({ parts: eventDateParts(d, 'Europe/Minsk'), text: formatEventMoment(d, 'Europe/Minsk', { date: 'short' }) }));`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'Asia/Tokyo' }, encoding: 'utf8' });
  const { parts, text } = JSON.parse(res.stdout);
  assert.equal(parts.day, '5');
  assert.match(text, /^5 дек\.?, 23:30 \(GMT\+3\)$/);
});

test('пояс показан только если смещение отличается от браузера', () => {
  const same = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { formatEventMoment } from '${formatUrl}';
    console.log(formatEventMoment('${START}', '${TZ_EVENT}'));`], { env: { ...process.env, TZ: 'Europe/Minsk' }, encoding: 'utf8' });
  assert.equal(same.stdout.trim(), '18:00');
  const other = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { formatEventMoment } from '${formatUrl}';
    console.log(formatEventMoment('${START}', '${TZ_EVENT}'));`], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.equal(other.stdout.trim(), '18:00 (GMT+3)');
});

// Защита от возврата к прямым вызовам: время мероприятия нельзя вывести функциями браузерного времени
function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(jsx?|mjs)$/.test(name) ? [p] : [];
  });
}

test('в клиенте нет прямых вызовов форматирования времени мероприятия, листки даты получают пояс', () => {
  const direct = /format(Date|Short|Time|DateTime)\(\s*[^)]*(startsAt|endsAt|registrationDeadline)/;
  for (const file of sources(root)) {
    const text = readFileSync(file, 'utf8');
    text.split('\n').forEach((line, i) => {
      assert.ok(!direct.test(line), `${file}:${i + 1}: время мероприятия не через formatEventMoment: ${line.trim()}`);
    });
    for (const m of text.matchAll(/<DateBlock\b[^>]*>/g)) {
      assert.match(m[0], /\btz=/, `${file}: DateBlock без пояса: ${m[0]}`);
    }
  }
});
