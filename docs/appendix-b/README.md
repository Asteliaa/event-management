# Приложение Б. Примеры запросов и ответов API

Ответы сняты с работающего стека Docker Compose (nginx, два экземпляра backend, PostgreSQL, MongoDB, Redis)
на демо-данных `scripts/seed.js` 2026-12-05. Каждый ответ – фактический ответ сервера,
заголовок `X-Instance` показывает экземпляр backend, обработавший запрос.
Исходные данные в машинном виде – [examples.json](examples.json); скрипт съемки описан в конце.

Длинные значения сокращены: SVG QR-кода, массивы длиннее трех элементов. JWT и токены билетов не приводятся даже частично – вместо них заглушка `<… – значение не приводится>`.
Остальные поля приведены без изменений.

## Демо-данные (сценарии защиты)

| Учетная запись | Роль | Пароль |
|---|---|---|
| admin@demo.meetgrid.local | администратор | значение `SEED_ADMIN_PASSWORD` |
| organizer@demo.meetgrid.local | организатор | пароль из `SEED_DEMO_PASSWORD` |
| anna@demo.meetgrid.local, ivan@…, olga@… | участники | пароль из `SEED_DEMO_PASSWORD` |

- «День открытых дверей MeetGrid (сегодня)» – начинается в день запуска seed, окно чек-ина открыто;
  зарегистрированы Анна, Иван и Ольга; в чате шесть сообщений.
- «Разбор резюме один на один» – мест 2, оба заняты, Ольга в листе ожидания.
- «Конференция разработчиков DevDay 2026» – чат с историей.

## Корректные запросы

| № | Сценарий | Запрос | Код |
|---|---|---|---|
| A01 | Регистрация пользователя | `POST /api/v1/auth/register` | 201 |
| A02 | Вход участника | `POST /api/v1/auth/login` | 200 |
| A03 | Профиль текущего пользователя | `GET /api/v1/auth/me` | 200 |
| A04 | Каталог мероприятий (первые 2) | `GET /api/v1/events?limit=2` | 200 |
| A05 | Карточка мероприятия | `GET /api/v1/events/16` | 200 |
| A06 | Создание мероприятия организатором (черновик) | `POST /api/v1/events` | 201 |
| A07 | Изменение мероприятия | `PATCH /api/v1/events/17` | 200 |
| A08 | Публикация мероприятия | `POST /api/v1/events/17/publish` | 200 |
| A09 | Регистрация участника на мероприятие | `POST /api/v1/events/17/registrations` | 201 |
| A10 | Напоминание за 60 минут | `POST /api/v1/reminders` | 201 |
| A11 | Лист ожидания заполненного мероприятия | `POST /api/v1/events/14/waitlist` | 201 |
| A12 | Билет участника (QR) | `GET /api/v1/registrations/18/ticket` | 200 |
| A13 | Чек-ин по билету (сканер организатора) | `POST /api/v1/events/16/check-in` | 200 |
| A14 | Повторный чек-ин того же билета (идемпотентность) | `POST /api/v1/events/16/check-in` | 200 |
| A15 | Сводка чек-ина | `GET /api/v1/events/16/check-in` | 200 |
| A16 | Файл календаря .ics | `GET /api/v1/events/16/calendar.ics` | 200 |
| A17 | Отмена регистрации | `DELETE /api/v1/registrations/21` | 200 |
| A18 | Готовность экземпляра | `GET /api/v1/ready` | 200 |

## Некорректные данные

| № | Сценарий | Запрос | Код |
|---|---|---|---|
| B01 | Пустые поля при регистрации | `POST /api/v1/auth/register` | 422 |
| B02 | Слишком длинная строка (название 151 символ) | `POST /api/v1/events` | 422 |
| B03 | Слишком длинное имя пользователя | `POST /api/v1/auth/register` | 422 |
| B04 | Некорректный email | `POST /api/v1/auth/register` | 422 |
| B05 | Просроченный JWT | `GET /api/v1/auth/me` | 401 |
| B06 | Запрос без токена | `POST /api/v1/events` | 401 |
| B07 | Неверный пароль | `POST /api/v1/auth/login` | 401 |
| B08 | Окончание раньше начала | `POST /api/v1/events` | 422 |
| B09 | Поддельный билет | `POST /api/v1/events/16/check-in` | 422 |
| B10 | Чек-ин от участника (нет прав) | `POST /api/v1/events/16/check-in` | 403 |
| B11 | Регистрация на заполненное мероприятие | `POST /api/v1/events/14/registrations` | 409 |
| B12 | Несуществующее мероприятие | `GET /api/v1/events/999999` | 404 |

Формат ошибки единый: `{ "error": { "status", "code", "message", "details"? } }`; ошибки проверки (422)
перечисляют поля в `details`.

## Подробно

### A01. Регистрация пользователя

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/auth/register",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "name": "Мария Новикова",
    "email": "maria.1796498737713@demo.meetgrid.local",
    "password": "Maria12345"
  }
}
```

Ответ сервера:

```json
{
  "status": 201,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "user": {
      "role": "user",
      "blocked": false,
      "status": "active",
      "emailReminders": true,
      "id": "7",
      "name": "Мария Новикова",
      "email": "maria.1796498737713@demo.meetgrid.local",
      "updatedAt": "2026-12-05T19:25:37.863Z",
      "createdAt": "2026-12-05T19:25:37.863Z"
    },
    "token": "<JWT – значение не приводится>"
  }
}
```

### A02. Вход участника

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/auth/login",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "email": "anna@demo.meetgrid.local",
    "password": "<SEED_DEMO_PASSWORD>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "user": {
      "id": "3",
      "name": "Анна Петрова",
      "email": "anna@demo.meetgrid.local",
      "role": "user",
      "city": "Минск",
      "blocked": false,
      "status": "active",
      "emailReminders": true,
      "createdAt": "2026-12-05T19:24:28.865Z",
      "updatedAt": "2026-12-05T19:24:28.865Z"
    },
    "token": "<JWT – значение не приводится>"
  }
}
```

### A03. Профиль текущего пользователя

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/auth/me",
  "headers": {
    "Authorization": "Bearer <JWT>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "id": "3",
    "name": "Анна Петрова",
    "email": "anna@demo.meetgrid.local",
    "role": "user",
    "city": "Минск",
    "blocked": false,
    "status": "active",
    "emailReminders": true,
    "createdAt": "2026-12-05T19:24:28.865Z",
    "updatedAt": "2026-12-05T19:24:28.865Z"
  }
}
```

### A04. Каталог мероприятий (первые 2)

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/events?limit=2"
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "data": [
      {
        "id": "3",
        "title": "PostgreSQL на практике: схема данных и индексы",
        "description": "Как проектировать таблицы и связи, где нужны ограничения и транзакции и как ускорить запросы индексами.",
        "type": "webinar",
        "status": "published",
        "timezone": "Europe/Minsk",
        "registrationOpen": true,
        "scheduleVersion": 1,
        "formVersion": 1,
        "publishedAt": "2026-12-05T19:24:28.881Z",
        "category": {
          "id": "1",
          "name": "IT и разработка",
          "slug": "it-i-razrabotka",
          "color": "#6366f1"
        },
        "organizer": "2",
        "startsAt": "2026-12-06T15:00:00.000Z",
        "endsAt": "2026-12-06T17:00:00.000Z",
        "coverUrl": "",
        "capacity": 200,
        "seatsTaken": 2,
        "location": {
          "online": true
        },
        "tags": [
          "postgresql",
          "sql",
          "backend"
        ],
        "createdAt": "2026-12-05T19:24:28.881Z",
        "updatedAt": "2026-12-05T19:24:28.897Z",
        "seatsLeft": 198,
        "isPast": false,
        "phase": "upcoming",
        "registrationAvailable": true,
        "waitlistOpen": false
      },
      {
        "id": "2",
        "title": "Вебинар: React 19 и серверные компоненты",
        "description": "Разбираем новые возможности React 19: Actions, useOptimistic, серверные компоненты. Живое программирование и ответы на вопросы.",
        "type": "webinar",
        "status": "published",
        "timezone": "Europe/Minsk",
        "registrationOpen": true,
        "scheduleVersion": 1,
        "formVersion": 1,
        "publishedAt": "2026-12-05T19:24:28.881Z",
        "category": {
          "id": "1",
          "name": "IT и разработка",
          "slug": "it-i-razrabotka",
          "color": "#6366f1"
        },
        "organizer": "1",
        "startsAt": "2026-12-08T16:00:00.000Z",
        "endsAt": "2026-12-08T18:00:00.000Z",
        "coverUrl": "",
        "capacity": 500,
        "seatsTaken": 2,
        "location": {
          "online": true
        },
        "tags": [
          "react",
          "frontend",
          "javascript"
        ],
        "createdAt": "2026-12-05T19:24:28.881Z",
        "updatedAt": "2026-12-05T19:24:28.881Z",
        "seatsLeft": 498,
        "isPast": false,
        "phase": "upcoming",
        "registrationAvailable": true,
        "waitlistOpen": false
      }
    ],
    "meta": {
      "page": 1,
      "limit": 2,
      "total": 13,
      "pages": 7
    }
  }
}
```

### A05. Карточка мероприятия

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/events/16"
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "id": "16",
    "title": "День открытых дверей MeetGrid (сегодня)",
    "description": "Демо. Мероприятие идет сегодня: на нем показывается вход по QR-билетам, живой счетчик пришедших и чат.",
    "type": "meeting",
    "status": "published",
    "timezone": "Europe/Minsk",
    "registrationOpen": true,
    "scheduleVersion": 1,
    "formVersion": 1,
    "publishedAt": "2026-12-05T19:24:29.149Z",
    "category": {
      "id": "1",
      "name": "IT и разработка",
      "slug": "it-i-razrabotka",
      "color": "#6366f1"
    },
    "organizer": {
      "id": "2",
      "name": "Мария Организатор"
    },
    "startsAt": "2026-12-05T18:54:29.149Z",
    "endsAt": "2026-12-05T23:24:29.149Z",
    "coverUrl": "",
    "capacity": 50,
    "seatsTaken": 3,
    "location": {
      "city": "Минск",
      "venue": "Кальварийская ул., 1, холл",
      "online": false
    },
    "tags": [
      "демо",
      "чек-ин"
    ],
    "createdAt": "2026-12-05T19:24:29.149Z",
    "updatedAt": "2026-12-05T19:24:29.167Z",
    "seatsLeft": 47,
    "isPast": true,
    "phase": "live",
    "registrationAvailable": false,
    "waitlistOpen": false,
    "canManage": false
  }
}
```

### A06. Создание мероприятия организатором (черновик)

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "title": "Митап по тестированию API",
    "type": "meeting",
    "timezone": "Europe/Minsk",
    "description": "Практика контрактного тестирования.",
    "startsAt": "2026-12-12T15:00:00.000Z",
    "endsAt": "2026-12-12T17:00:00.000Z",
    "capacity": 30,
    "location": {
      "city": "Минск",
      "venue": "Коворкинг, зал 2"
    },
    "tags": [
      "тестирование"
    ]
  }
}
```

Ответ сервера:

```json
{
  "status": 201,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "id": "17",
    "title": "Митап по тестированию API",
    "description": "Практика контрактного тестирования.",
    "type": "meeting",
    "status": "draft",
    "timezone": "Europe/Minsk",
    "registrationOpen": true,
    "scheduleVersion": 1,
    "formVersion": 1,
    "organizer": {
      "id": "2",
      "name": "Мария Организатор"
    },
    "startsAt": "2026-12-12T15:00:00.000Z",
    "endsAt": "2026-12-12T17:00:00.000Z",
    "coverUrl": "",
    "capacity": 30,
    "seatsTaken": 0,
    "location": {
      "city": "Минск",
      "venue": "Коворкинг, зал 2",
      "online": false
    },
    "tags": [
      "тестирование"
    ],
    "createdAt": "2026-12-05T19:25:38.193Z",
    "updatedAt": "2026-12-05T19:25:38.193Z",
    "seatsLeft": 30,
    "isPast": false,
    "phase": "upcoming",
    "registrationAvailable": false,
    "waitlistOpen": false
  }
}
```

### A07. Изменение мероприятия

Запрос:

```json
{
  "method": "PATCH",
  "url": "/api/v1/events/17",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "capacity": 40
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "id": "17",
    "title": "Митап по тестированию API",
    "description": "Практика контрактного тестирования.",
    "type": "meeting",
    "status": "draft",
    "timezone": "Europe/Minsk",
    "registrationOpen": true,
    "scheduleVersion": 1,
    "formVersion": 1,
    "organizer": {
      "id": "2",
      "name": "Мария Организатор"
    },
    "startsAt": "2026-12-12T15:00:00.000Z",
    "endsAt": "2026-12-12T17:00:00.000Z",
    "coverUrl": "",
    "capacity": 40,
    "seatsTaken": 0,
    "location": {
      "city": "Минск",
      "venue": "Коворкинг, зал 2",
      "online": false
    },
    "tags": [
      "тестирование"
    ],
    "createdAt": "2026-12-05T19:25:38.193Z",
    "updatedAt": "2026-12-05T19:25:38.218Z",
    "seatsLeft": 40,
    "isPast": false,
    "phase": "upcoming",
    "registrationAvailable": false,
    "waitlistOpen": false
  }
}
```

### A08. Публикация мероприятия

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/17/publish",
  "headers": {
    "Authorization": "Bearer <JWT>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "id": "17",
    "title": "Митап по тестированию API",
    "description": "Практика контрактного тестирования.",
    "type": "meeting",
    "status": "published",
    "timezone": "Europe/Minsk",
    "registrationOpen": true,
    "scheduleVersion": 1,
    "formVersion": 1,
    "publishedAt": "2026-12-05T19:25:38.242Z",
    "organizer": {
      "id": "2",
      "name": "Мария Организатор"
    },
    "startsAt": "2026-12-12T15:00:00.000Z",
    "endsAt": "2026-12-12T17:00:00.000Z",
    "coverUrl": "",
    "capacity": 40,
    "seatsTaken": 0,
    "location": {
      "city": "Минск",
      "venue": "Коворкинг, зал 2",
      "online": false
    },
    "tags": [
      "тестирование"
    ],
    "createdAt": "2026-12-05T19:25:38.193Z",
    "updatedAt": "2026-12-05T19:25:38.242Z",
    "seatsLeft": 40,
    "isPast": false,
    "phase": "upcoming",
    "registrationAvailable": true,
    "waitlistOpen": false
  }
}
```

### A09. Регистрация участника на мероприятие

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/17/registrations",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {}
}
```

Ответ сервера:

```json
{
  "status": 201,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "id": "21",
    "event": "17",
    "user": "7",
    "status": "registered",
    "comment": "",
    "attended": false,
    "createdAt": "2026-12-05T19:25:38.278Z",
    "updatedAt": "2026-12-05T19:25:38.278Z",
    "answers": [],
    "autoReminder": {
      "id": "16",
      "user": "7",
      "registration": "21",
      "event": "17",
      "offsetMinutes": 1440,
      "remindAt": "2026-12-11T15:00:00.000Z",
      "kind": "auto",
      "status": "pending",
      "scheduleVersion": 1,
      "createdAt": "2026-12-05T19:25:38.287Z",
      "updatedAt": "2026-12-05T19:25:38.287Z"
    }
  }
}
```

### A10. Напоминание за 60 минут

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/reminders",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "event": "17",
    "offsetMinutes": 60
  }
}
```

Ответ сервера:

```json
{
  "status": 201,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "id": "17",
    "user": "7",
    "registration": "21",
    "event": {
      "id": "17",
      "title": "Митап по тестированию API",
      "type": "meeting",
      "status": "published",
      "timezone": "Europe/Minsk",
      "startsAt": "2026-12-12T15:00:00.000Z",
      "endsAt": "2026-12-12T17:00:00.000Z",
      "coverUrl": "",
      "location": {
        "city": "Минск",
        "venue": "Коворкинг, зал 2",
        "online": false
      },
      "isPast": false,
      "phase": "upcoming"
    },
    "offsetMinutes": 60,
    "remindAt": "2026-12-12T14:00:00.000Z",
    "kind": "custom",
    "status": "pending",
    "scheduleVersion": 1,
    "createdAt": "2026-12-05T19:25:38.323Z",
    "updatedAt": "2026-12-05T19:25:38.323Z"
  }
}
```

### A11. Лист ожидания заполненного мероприятия

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/14/waitlist",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "autoPromote": true
  }
}
```

Ответ сервера:

```json
{
  "status": 201,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "id": "2",
    "event": "14",
    "user": "7",
    "status": "waiting",
    "consentAt": "2026-12-05T19:25:38.356Z",
    "joinedAt": "2026-12-05T19:25:38.356Z",
    "answers": [],
    "ahead": 1
  }
}
```

### A12. Билет участника (QR)

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/registrations/18/ticket",
  "headers": {
    "Authorization": "Bearer <JWT>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "registration": "18",
    "event": {
      "id": "16",
      "title": "День открытых дверей MeetGrid (сегодня)",
      "startsAt": "2026-12-05T18:54:29.149Z",
      "endsAt": "2026-12-05T23:24:29.149Z",
      "timezone": "Europe/Minsk"
    },
    "token": "<токен билета EH1.… – значение не приводится>",
    "qr": "<svg xmlns=\"http://www.w3.org/2000/svg\" …(SVG сокращен, 2816 символов)",
    "expiresAt": "2026-12-05T23:24:29.149Z",
    "attended": false,
    "checkedInAt": null
  }
}
```

### A13. Чек-ин по билету (сканер организатора)

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/16/check-in",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "token": "<токен билета EH1.… – значение не приводится>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "status": "checkedIn",
    "alreadyCheckedIn": false,
    "checkedInAt": "2026-12-05T19:25:38.449Z",
    "registration": "18",
    "participant": {
      "id": "3",
      "name": "Анна Петрова"
    },
    "arrived": 1,
    "registered": 3
  }
}
```

### A14. Повторный чек-ин того же билета (идемпотентность)

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/16/check-in",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "token": "<токен билета EH1.… – значение не приводится>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "status": "alreadyCheckedIn",
    "alreadyCheckedIn": true,
    "checkedInAt": "2026-12-05T19:25:38.449Z",
    "registration": "18",
    "participant": {
      "id": "3",
      "name": "Анна Петрова"
    },
    "arrived": 1,
    "registered": 3
  }
}
```

### A15. Сводка чек-ина

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/events/16/check-in",
  "headers": {
    "Authorization": "Bearer <JWT>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "event": {
      "id": "16",
      "title": "День открытых дверей MeetGrid (сегодня)",
      "startsAt": "2026-12-05T18:54:29.149Z",
      "endsAt": "2026-12-05T23:24:29.149Z",
      "status": "published"
    },
    "window": {
      "opensAt": "2026-12-05T16:54:29.149Z",
      "closesAt": "2026-12-05T23:24:29.149Z"
    },
    "arrived": 1,
    "registered": 3,
    "list": [
      {
        "registration": "18",
        "participant": {
          "id": "3",
          "name": "Анна Петрова"
        },
        "checkedInAt": "2026-12-05T19:25:38.449Z"
      }
    ]
  }
}
```

### A16. Файл календаря .ics

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/events/16/calendar.ics"
}
```

Ответ сервера:

```text
HTTP 200
content-type: text/calendar; charset=utf-8
x-instance: d9dc22de4673
content-disposition: attachment; filename="event-16.ics"

BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//MeetGrid//RU
CALSCALE:GREGORIAN
METHOD:PUBLISH
BEGIN:VEVENT
UID:event-16@meetgrid
DTSTAMP:20261205T192538Z
DTSTART:20261205T185429Z
DTEND:20261205T232429Z
SUMMARY:День открытых дверей MeetGrid (сегодня)
DESCRIPTION:Демо. Мероприятие идет сегодня: на 
 нем показывается вход по QR-билетам\, живо
 й счетчик пришедших и чат.\n\nКарточка мер
 оприятия: http://localhost:8088/events/16
URL:http://localhost:8088/events/16
LOCATION:Минск\, Кальварийская ул.\, 1\, холл
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-P1D
DESCRIPTION:Завтра: День открытых дверей MeetGrid (
 сегодня)
END:VALARM
END:VEVENT
END:VCALENDAR
```

### A17. Отмена регистрации

Запрос:

```json
{
  "method": "DELETE",
  "url": "/api/v1/registrations/21",
  "headers": {
    "Authorization": "Bearer <JWT>"
  }
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "id": "21",
    "event": {
      "id": "17",
      "title": "Митап по тестированию API",
      "type": "meeting",
      "status": "published",
      "timezone": "Europe/Minsk",
      "organizer": "2",
      "startsAt": "2026-12-12T15:00:00.000Z",
      "endsAt": "2026-12-12T17:00:00.000Z",
      "coverUrl": "",
      "capacity": 40,
      "seatsTaken": 0,
      "location": {
        "city": "Минск",
        "venue": "Коворкинг, зал 2",
        "online": false
      },
      "seatsLeft": 40,
      "isPast": false,
      "phase": "upcoming"
    },
    "user": "7",
    "status": "cancelled",
    "comment": "",
    "cancelledAt": "2026-12-05T19:25:38.551Z",
    "cancelledBy": "user",
    "attended": false,
    "createdAt": "2026-12-05T19:25:38.278Z",
    "updatedAt": "2026-12-05T19:25:38.551Z"
  }
}
```

### A18. Готовность экземпляра

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/ready"
}
```

Ответ сервера:

```json
{
  "status": 200,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "status": "ok",
    "db": "up",
    "mongo": "up",
    "redis": "up",
    "instance": "d9dc22de4673",
    "uptime": 79
  }
}
```

### B01. Пустые поля при регистрации

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/auth/register",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "name": "",
    "email": "",
    "password": ""
  }
}
```

Ответ сервера:

```json
{
  "status": 422,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "error": {
      "status": 422,
      "code": "VALIDATION_ERROR",
      "message": "Ошибка валидации данных",
      "details": [
        {
          "field": "body.name",
          "message": "Имя не короче 2 символов"
        },
        {
          "field": "body.email",
          "message": "Некорректный email"
        },
        {
          "field": "body.password",
          "message": "Пароль не короче 8 символов"
        },
        "…ещё 2"
      ]
    }
  }
}
```

### B02. Слишком длинная строка (название 151 символ)

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "title": "ТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТТ",
    "type": "meeting",
    "timezone": "Europe/Minsk"
  }
}
```

Ответ сервера:

```json
{
  "status": 422,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "error": {
      "status": 422,
      "code": "VALIDATION_ERROR",
      "message": "Ошибка валидации данных",
      "details": [
        {
          "field": "body.title",
          "message": "String must contain at most 150 character(s)"
        }
      ]
    }
  }
}
```

### B03. Слишком длинное имя пользователя

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/auth/register",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "name": "ИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИИ",
    "email": "long.1796498737713@demo.meetgrid.local",
    "password": "Maria12345"
  }
}
```

Ответ сервера:

```json
{
  "status": 422,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "error": {
      "status": 422,
      "code": "VALIDATION_ERROR",
      "message": "Ошибка валидации данных",
      "details": [
        {
          "field": "body.name",
          "message": "String must contain at most 80 character(s)"
        }
      ]
    }
  }
}
```

### B04. Некорректный email

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/auth/register",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "name": "Мария",
    "email": "maria-at-example",
    "password": "Maria12345"
  }
}
```

Ответ сервера:

```json
{
  "status": 422,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "error": {
      "status": 422,
      "code": "VALIDATION_ERROR",
      "message": "Ошибка валидации данных",
      "details": [
        {
          "field": "body.email",
          "message": "Некорректный email"
        }
      ]
    }
  }
}
```

### B05. Просроченный JWT

Токен подписан верным секретом, срок истек час назад.

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/auth/me",
  "headers": {
    "Authorization": "Bearer <JWT>"
  }
}
```

Ответ сервера:

```json
{
  "status": 401,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "error": {
      "status": 401,
      "code": "UNAUTHORIZED",
      "message": "Недействительный или просроченный токен"
    }
  }
}
```

### B06. Запрос без токена

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "title": "Без входа",
    "type": "meeting",
    "timezone": "Europe/Minsk"
  }
}
```

Ответ сервера:

```json
{
  "status": 401,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "error": {
      "status": 401,
      "code": "UNAUTHORIZED",
      "message": "Требуется авторизация: заголовок Authorization: Bearer <token>"
    }
  }
}
```

### B07. Неверный пароль

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/auth/login",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "email": "anna@demo.meetgrid.local",
    "password": "wrong-pass"
  }
}
```

Ответ сервера:

```json
{
  "status": 401,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "error": {
      "status": 401,
      "code": "UNAUTHORIZED",
      "message": "Неверный email или пароль"
    }
  }
}
```

### B08. Окончание раньше начала

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "title": "Неверные даты",
    "type": "meeting",
    "timezone": "Europe/Minsk",
    "startsAt": "2026-12-12T15:00:00.000Z",
    "endsAt": "2026-12-12T14:00:00.000Z"
  }
}
```

Ответ сервера:

```json
{
  "status": 422,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "error": {
      "status": 422,
      "code": "VALIDATION_ERROR",
      "message": "Ошибка валидации данных",
      "details": [
        {
          "field": "body.endsAt",
          "message": "Окончание должно быть позже начала"
        }
      ]
    }
  }
}
```

### B09. Поддельный билет

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/16/check-in",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "token": "EH1.abc.def…(токен билета сокращен)"
  }
}
```

Ответ сервера:

```json
{
  "status": 422,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "error": {
      "status": 422,
      "code": "TICKET_INVALID",
      "message": "Билет недействителен: подпись не совпадает"
    }
  }
}
```

### B10. Чек-ин от участника (нет прав)

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/16/check-in",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {
    "token": "<токен билета EH1.… – значение не приводится>"
  }
}
```

Ответ сервера:

```json
{
  "status": 403,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "error": {
      "status": 403,
      "code": "FORBIDDEN",
      "message": "Отмечать приход может только организатор мероприятия или администратор"
    }
  }
}
```

### B11. Регистрация на заполненное мероприятие

Запрос:

```json
{
  "method": "POST",
  "url": "/api/v1/events/14/registrations",
  "headers": {
    "Authorization": "Bearer <JWT>",
    "Content-Type": "application/json"
  },
  "body": {}
}
```

Ответ сервера:

```json
{
  "status": 409,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "65e951958cfb"
  },
  "body": {
    "error": {
      "status": 409,
      "code": "ALREADY_WAITING",
      "message": "Вы в листе ожидания: место будет занято автоматически, когда освободится"
    }
  }
}
```

### B12. Несуществующее мероприятие

Запрос:

```json
{
  "method": "GET",
  "url": "/api/v1/events/999999"
}
```

Ответ сервера:

```json
{
  "status": 404,
  "headers": {
    "content-type": "application/json; charset=utf-8",
    "x-instance": "d9dc22de4673"
  },
  "body": {
    "error": {
      "status": 404,
      "code": "NOT_FOUND",
      "message": "Мероприятие не найдено"
    }
  }
}
```

## Как повторить

1. `docker compose up -d --build`, затем `docker compose run --rm migrate node scripts/seed.js --reset`.
2. Выполнить запросы из таблиц (например, curl или Postman) в том же порядке: A06–A09 создают мероприятие,
   на которое ссылаются следующие шаги; для B05 токен подписывается секретом `JWT_SECRET` со сроком в прошлом.
