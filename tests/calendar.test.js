// «Добавить в календарь»: GET /events/:id/calendar.ics по RFC 5545
const request = require('supertest');
const app = require('../src/app');
const { escapeText, fold } = require('../src/utils/ics');
const { useTestDB, createEvent, createOrganizer } = require('./helpers');

useTestDB();

const api = '/api/v1/events';
const SECRET = 'https://meet.example.com/secret-room-777';
const ics = (id) => request(app).get(`${api}/${id}/calendar.ics`);

// Строки файла после «разворачивания» переносов (CRLF + пробел)
const unfold = (text) => text.replace(/\r\n /g, '').split('\r\n');
const prop = (lines, name) => lines.filter((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));

describe('calendar.ics', () => {
    it('формат: CRLF, обязательные свойства, время в UTC, ссылка на карточку и напоминание за сутки', async () => {
        const startsAt = new Date('2030-03-10T07:30:00.000Z');
        const event = await createEvent({
            title: 'Конференция DevDay', description: 'Доклады о веб-разработке', startsAt,
            endsAt: new Date('2030-03-10T15:00:00.000Z'), location: { city: 'Минск', venue: 'Кальварийская 1' }
        });
        const res = await ics(event.id);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch('text/calendar');
        expect(res.headers['content-disposition']).toMatch(`event-${event.id}.ics`);
        expect(res.text.endsWith('\r\n')).toBe(true);
        expect(res.text.replace(/\r\n/g, '')).not.toMatch(/\n/);   // только CRLF
        const lines = unfold(res.text);
        expect(lines[0]).toBe('BEGIN:VCALENDAR');
        expect(lines).toEqual(expect.arrayContaining([
            'VERSION:2.0', 'BEGIN:VEVENT', 'END:VEVENT', 'END:VCALENDAR',
            `UID:event-${event.id}@meetgrid`,
            'DTSTART:20300310T073000Z', 'DTEND:20300310T150000Z',
            'SUMMARY:Конференция DevDay',
            'LOCATION:Минск\\, Кальварийская 1',
            'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'END:VALARM'
        ]));
        expect(prop(lines, 'DTSTAMP')[0]).toMatch(/^DTSTAMP:\d{8}T\d{6}Z$/);
        expect(prop(lines, 'DESCRIPTION')[0]).toContain(`/events/${event.id}`);
        expect(prop(lines, 'DESCRIPTION')[0]).toContain('Доклады о веб-разработке');
        // длина каждой физической строки – не больше 75 байт
        for (const line of res.text.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    });

    it('экранирование спецсимволов: \\ ; , и переводы строк', async () => {
        const event = await createEvent({
            title: 'Вебинар; часть 1, вводная \\ обзор', description: 'Строка 1\nСтрока 2',
            location: { city: 'Минск', venue: 'Зал А; вход с торца' }
        });
        const lines = unfold((await ics(event.id)).text);
        expect(prop(lines, 'SUMMARY')[0]).toBe('SUMMARY:Вебинар\\; часть 1\\, вводная \\\\ обзор');
        expect(prop(lines, 'DESCRIPTION')[0]).toMatch(/^DESCRIPTION:Строка 1\\nСтрока 2\\n\\nКарточка/);
        expect(prop(lines, 'LOCATION')[0]).toBe('LOCATION:Минск\\, Зал А\\; вход с торца');
        expect(escapeText('a\r\nb')).toBe('a\\nb');
        // перенос не разрывает многобайтовый символ
        const folded = fold(`SUMMARY:${'Ж'.repeat(60)}`);
        for (const part of folded.split('\r\n')) expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(75);
        expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'Ж'.repeat(60)}`);
    });

    it('онлайн-мероприятие: нет ссылки подключения и нет LOCATION', async () => {
        const event = await createEvent({ title: 'Онлайн-встреча', location: { online: true, url: SECRET } });
        const res = await ics(event.id);
        expect(res.status).toBe(200);
        expect(res.text).not.toContain('secret-room');
        expect(prop(unfold(res.text), 'LOCATION')).toEqual([]);
    });

    it('404 для черновика (и для владельца), 404 для отмененного', async () => {
        const organizer = await createOrganizer();
        const draft = await createEvent({ status: 'draft', organizerId: organizer.id });
        expect((await ics(draft.id)).status).toBe(404);
        expect((await ics(draft.id).set('Authorization', organizer.auth)).status).toBe(404);
        const cancelled = await createEvent({ status: 'cancelled' });
        expect((await ics(cancelled.id)).status).toBe(404);
    });
});
