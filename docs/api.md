# API MeetGrid

## REST API v1

Полная документация: `http://localhost:5000/api/docs` ([openapi.yaml](openapi.yaml)). Ошибки – единый формат `{ "error": { status, code, message, details } }`.

| Метод | URL | Описание | Доступ |
|---|---|---|---|
| POST | /auth/register, /auth/login | Регистрация, вход (JWT) | все |
| POST | /auth/password/forgot, /auth/password/reset | Письмо со ссылкой восстановления (ответ одинаков для любого адреса); новый пароль по токену | все |
| GET / PATCH | /auth/me | Профиль | пользователь |
| PUT | /auth/me/password | Смена пароля, ответ – новый токен | пользователь |
| POST | /auth/me/deactivate | Деактивация (пароль) | пользователь |
| DELETE | /auth/me | Удаление с обезличиванием (пароль) | пользователь |
| GET | /auth/me/registrations | Мои регистрации (`when`, `status`) | пользователь |
| GET, PUT, DELETE | /auth/me/favorites[/:id] | Избранное | пользователь |
| GET | /events, /events/:id | Каталог (опубликованные), карточка | все |
| GET | /events/:id/similar, /events/:id/calendar.ics, /events/cities | Похожие, календарь (без ссылки подключения), города | все |
| GET | /events/managed | Мои мероприятия (администратор с `all=true` – все) | организатор, админ |
| POST | /events | Создание (черновик по умолчанию) | организатор, админ |
| PATCH / DELETE | /events/:id | Изменение, перенос ([правила по времени](domain-rules.md#правила-мероприятия-и-участия-по-времени)), передача (`organizer`, только админ); удаление только черновика | владелец, админ |
| POST | /events/:id/publish, /unpublish, /cancel | Публикация (полная проверка), снятие (до начала, если регистраций не было), отмена с причиной (обязательна у идущего) | владелец, админ |
| GET | /events/:id/stats | Статистика мероприятия | владелец, админ |
| POST | /events/:id/check-in | Отметка прихода по токену билета (`token`, `method`: `camera` по умолчанию или `manual`); каждая попытка после ответа записывается в журнал сканов MongoDB | владелец, админ |
| GET | /events/:id/check-in | Сводка для сканера: счетчики и список пришедших | владелец, админ |
| GET | /events/:id/check-in/stats | Журнал сканов (MongoDB): `totals` (`admitted`, `already`, `rejected`), `reasons`, `intervals` по 10 минутам (только `admitted`), `recent` – последние 20 сканов без персональных данных (имя участника – из PostgreSQL). Без MongoDB – `503 CHECKIN_LOG_UNAVAILABLE`; чужой организатор и участник – 403 | владелец, админ |
| GET | /events/:id/questions | Форма регистрации (`formVersion`, вопросы; управляющим – еще скрытые, фиксация, число ответов) | все (черновик – владелец, админ) |
| POST / PATCH / DELETE | /events/:id/questions[/:questionId] | Добавить, изменить (в т. ч. скрыть), удалить незафиксированный вопрос | владелец, админ |
| PUT | /events/:id/questions/order | Порядок действующих вопросов | владелец, админ |
| POST | /events/:id/registrations | Регистрация на мероприятие (`formVersion`, `answers`) | пользователь |
| GET | /events/:id/registrations[?format=csv] | Участники с email | владелец, админ |
| PATCH | /registrations/:id | `comment` (участник), `attended` (владелец мероприятия, админ; с начала) | участник, владелец мероприятия, админ |
| PUT | /registrations/:id/answers | Изменить свои ответы до начала (`formVersion`, `answers`) | участник |
| POST | /events/:id/waitlist | Встать в лист ожидания (`autoPromote: true`, `formVersion`, `answers`) | пользователь |
| GET | /events/:id/waitlist[?status=] | Очередь мероприятия по порядку: email, ответы, `ahead`, `inactive` | владелец, админ |
| GET | /waitlist/:id | Запись очереди с ответами | владелец записи, владелец мероприятия, админ |
| PUT | /waitlist/:id/answers | Изменить свои ответы в очереди | владелец записи |
| DELETE | /waitlist/:id | Выйти из очереди (ответы удаляются) | владелец записи |
| GET | /auth/me/waitlist[?status=] | Мои записи в очереди (по умолчанию ожидающие, `all` – история) | пользователь |
| GET / POST | /events/:id/announcements | Объявления мероприятия (новые сверху; ожидающему – только для листа ожидания); публикация (`kind`, `audience`, `title`, `body`, `links`) | чтение – участник, ожидающий; публикация – владелец, админ |
| GET | /announcements/:id | Одно объявление; удаленное – 410 тем, у кого был доступ, иначе 404 | по видимости |
| PATCH / DELETE | /announcements/:id | Правка `title`, `body`, `links` (тип и аудитория неизменяемы); мягкое удаление без восстановления | владелец мероприятия, админ |
| DELETE | /registrations/:id | Отмена участия до начала; организатору и админу нужна `reason` в теле | участник, владелец мероприятия, админ |
| GET / POST | /reminders | Мои напоминания | пользователь |
| PATCH / DELETE | /reminders/:id | Изменить, удалить | пользователь |
| GET | /notifications, /notifications/unread-count | История уведомлений, число непрочитанных | пользователь |
| PATCH / POST | /notifications/:id, /notifications/read-all | Отметка прочтения | пользователь |
| POST | /assistant/chat | Помощник Грид: `messages` (до 6, по 1–300 символов), `tz`; ответ – `action` (`search`, `clarify`, `offtopic`), `reply`, `options`, `events` (до 3), `filters`, `relaxed`, `source` (`llm`, `rules`). Лимит 10 в минуту на IP и 100 в сутки на пользователя или IP; подробности – [assistant.md](assistant.md) | все |
| GET | /categories | Категории | все |
| POST / PATCH / DELETE | /categories[/:id] | Управление категориями | админ |
| GET | /admin/stats | Статистика | админ |
| GET / PATCH | /admin/users[/:id] | Пользователи (`status`), роль и блокировка | админ |
| POST | /admin/users/:id/deactivate, /reactivate | Деактивация и возврат | админ |
| DELETE | /admin/users/:id | Удаление с обезличиванием | админ |

## События Socket.IO

Подключение – с JWT в `auth.token`; токен проверяется вместе с `token_version` и состоянием аккаунта.

| Событие | Направление | Назначение |
|---|---|---|
| `event:join`, `event:leave` | клиент → сервер | Вход в чат (ответ: история из MongoDB, участники, `readOnly`; `unavailable: true`, если MongoDB недоступна) |
| `chat:message`, `chat:typing` | оба | Сообщение (`{ eventId, text, clientMsgId? }`) и индикатор набора; права проверяются на каждом сообщении; повтор с тем же `clientMsgId` не сохраняется и не рассылается |
| `chat:status` | сервер → клиент | Доступность хранилища чата (`{ available }`): при отказе и восстановлении MongoDB, а также при подключении, пока она недоступна |
| `chat:revoked`, `chat:readonly` | сервер → клиент | Доступ к чату закрыт (отмена участия, передача мероприятия); чат только для чтения (отмена мероприятия) |
| `notification:new` | сервер → клиент | Новое уведомление из истории (личная комната пользователя) |
| `event:created`, `event:updated`, `event:deleted` | сервер → все | Изменения каталога (без ссылки подключения) |
| `checkin:new` | сервер → организаторы мероприятия | Новая отметка прихода (повтор не рассылается); вкладка «Вход» после события перечитывает статистику |
| `registration:created`, `registration:cancelled` | сервер → комната мероприятия и организаторы | Изменение числа участников |
| `announcement:changed` | сервер → комната мероприятия, организаторы, личные комнаты ожидающих | Объявления изменились (только `eventId`, без содержимого): клиент перечитывает список |
