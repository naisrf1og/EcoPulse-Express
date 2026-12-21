# Шпаргалка по коду EcoPulse-Express (для защиты)

Короткая карта ключевых мест в проекте с точными путями и номерами строк.

---

## 1. Загрузка событий на фронтенде (`fetch`, `async/await`, `res.ok`)

- **`frontend/api.js` (строки 42–85)** — Универсальная функция `api()` выполняет `fetch()` с `async/await` (строка 58), подставляет `Authorization: Bearer <token>` (строка 45) и проверяет `res.ok` (строка 81), возвращая единый объект `{ ok, status, data, error }`.
- **`frontend/app.js` (строки 130–147)** — Функция `loadPublic()` показывает индикаторы загрузки, а затем через `Promise.all()` параллельно загружает `/api/reports`, `/api/stats`, `/api/events?upcoming_only=true`, `/api/stats/insights` и `/api/rewards`.

## 2. Отправка формы отчёта (frontend → backend, `POST /api/reports`, `req.body`)

- **`frontend/app.js` (строки 379–394)** — Обработчик `submit` у `#reportForm` собирает поля формы в объект, приводит `lat`/`lng`/`severity` к числам и отправляет JSON-запрос через `api("/api/reports", { body: f })`.
- **`server.js` (строки 672–703)** — Обработчик `POST /api/reports` валидирует `body` схемой Zod `report`, проверяет дубликаты в радиусе 100 м (код `409`) и сохраняет запись в таблицу `reports`, подставляя `owner_id` из проверенного JWT (`me.id`).

## 3. Основные маршруты для мероприятий (`events`)

- **`server.js` (строки 213–222)** — `GET /api/events` выбирает мероприятия из PostgreSQL с подсчётом `registered_count` и `spots_left` и применяет фильтрацию (`filterRows`).
- **`server.js` (строки 250–268)** — `POST /api/events` доступен только администратору (`"admin"`), проверяет тело запроса схемой Zod `event` и вставляет новое мероприятие (код `201`).
- **`server.js` (строки 269–277)** — `DELETE /api/events/:id` доступен только администратору, блокирует строку (`FOR UPDATE`), проверяет отсутствие зарегистрированных волонтёров (иначе `409`) и удаляет запись (код `204`).

## 4. Примеры `req.params`, `req.query` и `req.body`

- **`server.js` (строки 59–69)** — Внутри обёртки `route()` проверяются все числовые `req.params` (строки 59–60), после чего в обработчик передаются `body: req.body ?? {}`, `id: Number(req.params.id)`, `params: req.params` и `q: req.query`.
- **`req.params`:** `DELETE /api/events/:id` (`server.js`, строки 269–276) использует `id` из URL-пути, а `DELETE /api/events/:id/registrations/:vid` (строки 371–380) использует `id` и `params.vid`.
- **`req.query`:** `GET /api/events` (`server.js`, строки 213–222) читает `q.upcoming_only`, `q.city`, `q.q`, `q.skip`, `q.limit`.
- **`req.body`:** `POST /api/events` (строка 253) и `POST /api/reports` (строка 676) передают JSON-тело запроса в `event.parse(body)` и `report.parse(body)`.

## 5. Валидация данных с Zod (включая парные `lat`/`lng`)

- **`server.js` (строки 157–161)** — Функция `checkCoords` требует, чтобы `lat` и `lng` передавались только вместе (`(o.lat == null) === (o.lng == null)`), иначе возвращается ошибка валидации `400`.
- **`server.js` (строки 162–180)** — Схемы `event` (проверка будущей даты `event_date`, `capacity` от 1 до 500) и `report` (список категорий `category`, `severity` 1–5) обе подключают `.refine(checkCoords, coordMsg)`.
- **`server.js` (строки 86–95)** — Схема `signup` проверяет `email`, `username` (регулярное выражение с поддержкой `.` и `-`) и надёжность `password` (минимум 8 символов, буквы + цифры, до 72 байт).

## 6. Защита от SQL-инъекций (параметризованные запросы `$1, $2`)

- **`server.js` (строки 32–33)** — Вспомогательные функции `all` и `one` всегда передают значения отдельно от SQL-текста: `c.query(sql, values)`.
- **`server.js` (строки 256–264)** — Вставка мероприятия `INSERT INTO events(...) VALUES($1,$2,$3,$4,$5,$6,$7,$8)` передаёт все поля через плейсхолдеры.
- **`server.js` (строки 690–700)** — Вставка отчёта `INSERT INTO reports(...) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)` использует параметры `$1..$9`, включая `me.id`.

## 7. Регистрация пользователя и хеширование пароля (`bcrypt`)

- **`frontend/auth.js` (строки 77–95)** — Форма `#authForm` проверяет поля на клиенте (`validateAuth`, строка 63 совпадает с регулярным выражением сервера) и отправляет `POST /auth/register` с JSON-телом.
- **`server.js` (строки 96–115)** — Маршрут `POST /auth/register` хеширует пароль через `await bcrypt.hash(u.password, 12)` (строка 106), сохраняет хеш в `users.hashed_password` и начисляет 10 приветственных EcoCoin.

## 8. Вход и работа с JWT (`jwt.sign`, `jwt.verify`)

- **`server.js` (строки 116–133)** — Маршрут `POST /auth/login` сравнивает пароль через `bcrypt.compare()` (строка 125) и выдаёт HS256-токен через `jwt.sign({ sub: String(u.id) }, key, { expiresIn: "24h" })` (строка 130).
- **`server.js` (строки 39–47)** — В защищённых маршрутах обёртка `route()` извлекает `Bearer`-токен и проверяет подпись через `jwt.verify(..., key, { algorithms: ["HS256"] })`, возвращая `401` при ошибке.
- **`frontend/api.js` (строки 13–14, 45)** — Клиент хранит JWT в `localStorage` под ключом `ecopulse-token` и добавляет его в заголовок `Authorization: Bearer ...` каждого запроса.

## 9. Проверка роли администратора и Admin Dashboard

- **Backend — `server.js` (строки 48–57):** После проверки JWT сервер читает пользователя из таблицы `users` и при `access === "admin"` проверяет `me.role === "admin"`, иначе возвращает `403 Administrator privileges required`.
- **Frontend — `frontend/index.html` (строки 37, 263–288):** Ссылка `#navAdmin` и секция `#admin` (таблицы `#adminReportRows`, `#adminEventRows`, `#userRows` и форма `#adminEventForm`).
- **Frontend — `frontend/app.js` (строки 195–201, 767–817):** `renderVisibility()` показывает `#navAdmin` и `#admin` только при `isAdmin()`; `renderAdminDashboard()` заполняет таблицы заявок и мероприятий, а обработчики на строках 795–817 выполняют удаление заявок, удаление и добавление событий (`POST /api/events`, `DELETE /api/events/:id`).

## 10. Примеры `PRIMARY KEY` и `FOREIGN KEY` в `database/schema.sql`

- **`PRIMARY KEY`:** `users` — `id serial PRIMARY KEY` (строка 3), `events` — `id serial PRIMARY KEY` (строка 12), `reports` — `id serial PRIMARY KEY` (строка 18); составной ключ `PRIMARY KEY(event_id, volunteer_id)` в `registrations` (строка 26) и `PRIMARY KEY(report_id, user_id)` в `confirmations` (строка 27).
- **`FOREIGN KEY` (`REFERENCES`):** `volunteers.user_id REFERENCES users` (строка 9), `reports.owner_id REFERENCES users` (строка 18), `reports.assigned_volunteer_id REFERENCES volunteers ON DELETE SET NULL` (строка 24), `registrations.event_id REFERENCES events` и `volunteer_id REFERENCES volunteers ON DELETE CASCADE` (строка 26).
