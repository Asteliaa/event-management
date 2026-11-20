# Интерфейс и API

## Карта экранов клиента

Маршруты из `client/src/App.jsx`. Клиент функциональный; визуальная концепция не утверждена (концепции А/Б/В лежат в файлах проекта `kursovaya/frontend-concepts/` и не применены).

```mermaid
flowchart LR
    Home["/ главная"] --> Cat["/events каталог<br/>поиск, фильтры, сортировка, пагинация"]
    Cat --> Ev["/events/:id карточка<br/>регистрация, форма, лист ожидания,<br/>напоминания, объявления, чат, .ics"]
    Home --> About["/about"]

    subgraph Guest["Только для гостя"]
        Login["/login"]
        Reg["/register"]
    end
    Login --> Forgot["/forgot-password"] --> Reset["/reset-password#token=…"]

    subgraph User["Вошедший пользователь"]
        Notif["/notifications история"]
        Prof["/profile мои регистрации"]
        Prof --> PW["/profile/waitlist"]
        Prof --> PF["/profile/favorites"]
        Prof --> PR["/profile/reminders"]
        Prof --> PS["/profile/settings<br/>пароль, деактивация, удаление"]
    end

    subgraph Org["Организатор и админ"]
        OE["/organizer мои мероприятия<br/>участники, CSV, очередь, статистика"]
        OF["/organizer/events/new, /:id/edit<br/>форма мероприятия и вопросы"]
    end

    subgraph Adm["Администратор (lazy)"]
        AD["/admin статистика"]
        AE["/admin/events, передача"]
        AC["/admin/categories"]
        AU["/admin/users роль, блокировка,<br/>деактивация, удаление"]
    end

    Ev --> Notif
    OE --> OF
    AD --> AE
    AD --> AC
    AD --> AU
```

Скриншоты прежних проверок: `kursovaya/screens/` (каталог, карточка, админка), `kursovaya/k1/screens/`, `kursovaya/k2/screens/`, `kursovaya/k3/screens/`, `kursovaya/mongo-chat/screens/` в файлах проекта.

## REST API v1 по модулям

Базовый адрес `/api/v1`, полная спецификация – `docs/openapi.yaml` (Swagger UI `/api/docs`). Ошибки – `{ "error": { status, code, message, details } }`.

| Модуль | Маршруты | Доступ |
|---|---|---|
| Аутентификация и аккаунт | `/auth/register`, `/auth/login`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/me` (GET, PATCH, DELETE), `/auth/me/password`, `/auth/me/deactivate` | все / пользователь |
| Мое участие | `/auth/me/registrations`, `/auth/me/waitlist`, `/auth/me/favorites[/:id]` | пользователь |
| Каталог | `GET /events`, `/events/:id`, `/events/:id/similar`, `/events/:id/calendar.ics`, `/events/cities` | все |
| Управление мероприятиями | `/events/managed`, `POST /events`, `PATCH`/`DELETE /events/:id`, `/publish`, `/unpublish`, `/cancel`, `/stats` | организатор (свои), админ |
| Вопросы формы (К1) | `/events/:id/questions[/:questionId]`, `/events/:id/questions/order` | чтение – все; изменение – владелец, админ |
| Регистрации | `POST`/`GET /events/:id/registrations[?format=csv]`, `PATCH`/`DELETE /registrations/:id`, `PUT /registrations/:id/answers` | пользователь; список – владелец, админ |
| Лист ожидания (К2) | `/events/:id/waitlist`, `/waitlist/:id`, `/waitlist/:id/answers` | пользователь; очередь – владелец, админ |
| Объявления (К3) | `/events/:id/announcements`, `/announcements/:id` | по видимости; изменение – владелец, админ |
| Напоминания | `/reminders[/:id]` | пользователь |
| Уведомления | `/notifications`, `/notifications/unread-count`, `/notifications/:id`, `/notifications/read-all` | пользователь |
| Категории | `GET /categories`; `POST`/`PATCH`/`DELETE` | все / админ |
| Админ-панель | `/admin/stats`, `/admin/users[/:id]`, `/deactivate`, `/reactivate` | админ |
| Служебное | `/health` (с патчем – `db` и `mongo`, `degraded` без MongoDB) | все |

## События Socket.IO

Подключение с JWT в `auth.token`; проверяются `token_version` и состояние аккаунта.

```mermaid
flowchart LR
    C["Клиент"] -- "event:join / event:leave" --> S["Сервер"]
    C -- "chat:message, chat:typing" --> S
    S -- "chat:message, chat:typing" --> Room["комната event:id"]
    S -- "chat:revoked, chat:readonly" --> C
    S -- "chat:status { available } (патч)" --> C
    S -- "notification:new" --> Personal["личная комната user:id"]
    S -- "event:created / updated / deleted" --> All["все клиенты"]
    S -- "registration:created / cancelled" --> Room
    S -- "announcement:changed { eventId }" --> Room
    S -- "announcement:changed" --> Personal
```

Кроме того, присутствие: `users:online`, `user:connected`, `user:disconnected` (всем) и `room:joined`, `room:left` (комната мероприятия).

Все события, кроме чата, присутствия и индикатора набора, отправляются только после фиксации транзакции и не содержат личных данных и ссылки подключения.
