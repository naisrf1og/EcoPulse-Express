# EcoPulse — Final Assessment Defense Guide

Use this guide to prepare for the Fundamentals of Web Technologies defense. Every explanation matches the actual source code in this repository.

---

## 1. 5-Minute Presentation Script

### Slide 1 — Title & Overview (~30 seconds)
> "Hello everyone. Today we are presenting **EcoPulse**, a full-stack community environmental platform built with **Node.js, Express 5, PostgreSQL**, and **vanilla HTML, CSS, and JavaScript**. Our goal is to help residents report local eco-issues, verify what neighbours see, and coordinate volunteer cleanups."

### Slide 2 — Problem & Solution (~45 seconds)
> "Residents often notice litter, illegal dumping, air pollution, or damaged green spaces, but have no simple, transparent way to track whether issues get fixed. EcoPulse turns concern into measurable action: users pin issues on a live 3D city map, neighbours confirm urgent problems to raise their priority, volunteers join cleanup events, and contributors earn EcoCoins redeemable for local rewards."

### Slide 3 — System Architecture (~60 seconds)
> "EcoPulse runs on a single Express 5 server that serves both our REST API and the static frontend from port 3000. We use **PostgreSQL** via the `pg` connection pool in `db.js`. Credentials live strictly in `.env`, which is ignored by Git. Every request enters a reusable `route()` wrapper in `server.js` that opens a database transaction, checks JWT authentication and admin/user role permissions, validates numeric IDs, executes parameterized SQL queries, commits on success, or rolls back on error."

### Slide 4 — Database & Core API (~60 seconds)
> "Our relational database in `database/schema.sql` contains 10 normalized tables with foreign keys, unique indexes, and `CHECK` constraints—including `users`, `volunteers`, `events`, `reports`, `registrations`, `confirmations`, `coins`, `rounds`, `rewards`, and `redemptions`. `database/seed.sql` populates 10 real environmental events across Kazakhstan and 5 EcoCoin rewards.
>
> All five required API routes are implemented and validated with Zod:
> - `GET /api/events` returns events with live `registered_count` and `spots_left`.
> - `POST /api/events` lets admins create validated events.
> - `DELETE /api/events/:id` lets admins delete events without registrations.
> - `POST /api/reports` lets authenticated users submit reports, taking `owner_id` from the JWT.
> - `GET /api/reports` returns reports with confirmation counts and a calculated priority score."

### Slide 5 — Frontend & Admin Dashboard (~45 seconds)
> "On the frontend, `api.js` wraps `fetch()` with `async/await`, attaches the Bearer JWT token, and handles timeouts and error messages uniformly. We show explicit loading states while data fetches, and a retry banner if the server is unreachable. Users can search, filter by status/category, sort by priority, and submit JSON forms. When logged in as an admin, the **Admin** section displays submitted reports, an inline form to add new events, delete controls for both events and reports, and user role management."

### Slide 6 — Testing, Security & Fixes (~60 seconds)
> "For security, we hash passwords with `bcryptjs` (cost 12), sign HS256 JWT tokens, parameterize every SQL query to prevent SQL injection, and escape rendered HTML with `safe()` to prevent XSS. During our audit before the defense, we fixed the broken `/docs` link, added visible loading states, expanded the admin dashboard to consolidate submissions and event management, added paired `lat`/`lng` Zod validation, aligned username validation between client and server, and fixed the `'tree'` reward icon key.
>
> Now we'd like to show a quick live demonstration."

---

## 2. Live Demonstration Sequence (~3–4 minutes)

1. **Check Health & API Docs**:
   - Open `http://localhost:3000/api/health` → shows `{"status":"ok"}`.
   - Open `http://localhost:3000/docs` → shows JSON API documentation.
2. **Homepage & Initial Load**:
   - Open `http://localhost:3000`.
   - Show the **Events** grid loaded from PostgreSQL (`GET /api/events`, 10 seeded events).
   - Point out the **3D Map** (if online), **City Pulse Eco Index**, **Daily Sorting Game**, and **EcoCoin Cashback**.
3. **Search & Filter**:
   - Scroll to **Reported issues** (`#reports`).
   - Type a keyword in `#fSearch` or change **Category** (`#fCategory`) / **Status** (`#fStatus`).
4. **Register / Submit a Report (as regular user)**:
   - Click **Sign up**, register a demo user (or log in).
   - Fill out **Report an environmental issue** (`#reportForm`) and submit (`POST /api/reports`).
   - Show the report appearing in `#reports` immediately and earning progress in My Garden.
5. **Admin Dashboard Demo**:
   - Log out and log in using the admin account (`ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env`).
   - Click **Admin** in the top navigation bar.
   - Show the submitted report in **Submitted reports** (`#adminReportRows`).
   - Use **Add new event** (`#adminEventForm`) to create a new event (`POST /api/events`). Show it appearing in both `#adminEventRows` and `#eventGrid`.
   - Delete that event (`DELETE /api/events/:id`) and confirm it disappears.
6. **Persistence Proof**:
   - Stop the server (`Ctrl+C`) and restart (`npm start`).
   - Refresh `http://localhost:3000` and show that the submitted report is still there from PostgreSQL.
7. **Automated Test Suite (optional if asked)**:
   - Run `npm test` in a terminal to show the integration tests passing inside a disposable schema.

---

## 3. Likely Lecturer Questions & Answers (22 Q&As)

**1. What tech stack does your project use?**
Node.js + Express 5 on the backend, PostgreSQL (`pg`) for the database, Zod for validation, `bcryptjs` for password hashing, `jsonwebtoken` for JWT auth, and vanilla HTML5, CSS3, and ES6+ JavaScript on the frontend (with MapLibre GL JS for the optional 3D map).

**2. Why did you choose PostgreSQL instead of JSON files or SQLite?**
PostgreSQL supports strong relational integrity (`FOREIGN KEY`, `UNIQUE`, `CHECK` constraints), concurrent multi-user transactions (`BEGIN` / `COMMIT` / `ROLLBACK`), row-level locking (`FOR UPDATE`), and advisory locks (`pg_advisory_xact_lock`) for preventing duplicate nearby reports.

**3. How do you prevent SQL injection?**
Every SQL query that accepts user input uses parameterized placeholders (`$1, $2, ...`) via the `pg` library. Look at `route()` in `server.js`: `const all = async (sql, ...values) => (await c.query(sql, values)).rows;`. User input is never concatenated into SQL strings.

**4. How do you prevent XSS (Cross-Site Scripting)?**
In `frontend/app.js`, all user-provided strings inserted into HTML templates pass through `safe()`, which escapes `&`, `<`, `>`, `"`, and `'`.

**5. How is password security handled?**
Passwords are never stored in plain text. During `/auth/register` and `setup.js`, `bcrypt.hash(password, 12)` creates a salted bcrypt hash stored in `users.hashed_password`. During login, `bcrypt.compare()` verifies the password safely.

**6. How does authentication and authorization work?**
On `/auth/login`, the server issues an HS256 JWT (`sub: user.id`, `expiresIn: "24h"`). `frontend/api.js` stores it in `localStorage` under `ecopulse-token` and sends `Authorization: Bearer <token>`. On protected routes, `route()` verifies the JWT, loads the user from PostgreSQL, returns `401` if unauthenticated, and returns `403` if `access === "admin"` and `me.role !== "admin"`.

**7. Can a regular user fake `owner_id` when submitting a report?**
No. In `POST /api/reports`, the Zod schema strips/ignores any `owner_id` sent in the request body, and the SQL `INSERT` always uses `me.id` from the verified JWT.

**8. Can a regular user register with `role: "admin"`?**
No. The `signup` Zod schema only accepts `email`, `username`, and `password`. The database column `role` defaults to `'user'`.

**9. How does server-side validation work?**
We use **Zod** schemas (`signup`, `event`, `report`, `person`, `reward`) in `server.js`. Invalid types, missing fields, short strings, past event dates, out-of-range capacities/coordinates, or mismatched `lat`/`lng` throw a `ZodError`, which our global error handler converts into HTTP `400 Bad Request` with a clear JSON message.

**10. What happens if someone calls `DELETE /api/events/abc` or `DELETE /api/events/99999`?**
For `/api/events/abc`, the regex check in `route()` (`check(/^\d+$/.test(value) && +value <= 2147483647)`) throws `400 Invalid input`. For `/api/events/99999`, `found()` sees no matching row and throws `404 Not found`.

**11. What happens if an admin tries to delete an event that already has registered volunteers?**
The server checks `registrations` while holding a `FOR UPDATE` row lock on the event. If registrations exist, it returns `409 Conflict` with `"Event has registered volunteers. Unregister them first."`.

**12. Why does every route handler run inside `BEGIN` / `COMMIT` / `ROLLBACK`?**
So multi-step operations (like creating a user and awarding welcome coins, or redeeming a reward and deducting stock + balance) are atomic. If any query fails, the entire transaction rolls back and no partial data is left behind.

**13. How do you prevent duplicate environmental reports in the same place?**
In `POST /api/reports`, if `lat` and `lng` are provided, the server acquires a transaction-scoped advisory lock on the category (`pg_advisory_xact_lock`), computes distances using the Haversine formula (`hav()`), and rejects open reports of the same category within 100 meters with `409 Conflict`.

**14. Where are database credentials stored?**
In `.env`, which is listed in `.gitignore` and never committed to Git. `.env.example` contains only safe placeholder values. `db.js` loads `.env` via `dotenv` and reads `process.env.DATABASE_URL`.

**15. How does the frontend load data asynchronously?**
In `frontend/api.js`, `api()` uses `fetch()` with `async/await` and an `AbortController` timeout (60s). `loadPublic()` in `frontend/app.js` uses `Promise.all()` to fetch reports, stats, events, insights, and rewards in parallel.

**16. How do you handle loading and error states in the frontend?**
Before fetching, `#reportList` and `#eventGrid` display localized loading messages (`loadingReports`, `loadingEvents`). If a request fails, `#loadError` appears with a **Retry** button, and form errors appear inline below the form or via toast notification.

**17. How does the search and filter feature work?**
`#reportFilters` listens for `input` events and calls `renderReports()`, which filters `state.reports` by status, category, search query (title, description, city), proximity (`nearMe` via `/api/reports/nearby`), and ownership (`onlyMine`), then sorts by priority, confirmations, or newest.

**18. How does data persistence work when the server restarts?**
All state is stored in PostgreSQL tables, not in memory. Restarting `node server.js` reconnects to the same `DATABASE_URL`, so all events, reports, users, volunteers, and EcoCoins remain intact.

**19. What is the difference between `400`, `401`, `403`, `404`, and `409` in your API?**
- `400 Bad Request`: invalid or missing input / malformed ID.
- `401 Unauthorized`: missing or invalid JWT token.
- `403 Forbidden`: logged in, but lacks required role/ownership (e.g., non-admin creating an event).
- `404 Not Found`: resource ID does not exist.
- `409 Conflict`: business rule or uniqueness conflict (duplicate email, duplicate nearby report, deleting event with volunteers).

**20. How does `npm test` avoid destroying real database records?**
`test.js` creates a brand-new temporary PostgreSQL schema (`test_<uuid>`), sets `search_path` to it, runs `schema.sql` and `seed.sql`, tests the Express app against it, and drops the temporary schema with `CASCADE` in `t.after()`.

**21. How is the Eco Index calculated?**
In `insights()` (`server.js`): `45%` resolution rate + `35%` inverse open severity load + `20%` resolution speed (normalized from 24 hours to 14 days), rounded to 0–100.

**22. How does the project handle `GET /docs` and static files?**
`app.use(express.static(__dirname + "/frontend"))` serves HTML/CSS/JS directly from Express. `app.get("/docs", ...)` returns a structured JSON catalog of API endpoints so the footer link works without a 404.

---

## 4. Actual Code Walkthrough & File Map

| Concept | File | What to Show |
|---|---|---|
| Express setup & `route()` transaction wrapper | `server.js` | Lines 1–85 (`BEGIN`/`COMMIT`/`ROLLBACK`, JWT verification, RBAC, ID regex check) |
| Zod validation & paired `lat`/`lng` | `server.js` | Lines 149–180 (`checkCoords`, `event`, `report` schemas) |
| `GET /api/events`, `POST /api/events`, `DELETE /api/events/:id` | `server.js` | Around lines 204–275 |
| `GET /api/reports`, `POST /api/reports` | `server.js` | Around lines 636–705 (duplicate check + `owner_id` from `me.id`) |
| `GET /docs` API overview | `server.js` | Right before the 404 handler at the bottom of `server.js` |
| Global error handler | `server.js` | Last ~35 lines (`ZodError` → `400`, `23505`/`23503` → `409`, `22*`/`23514` → `400`) |
| PostgreSQL connection pool | `db.js` | `new pg.Pool({ connectionString: process.env.DATABASE_URL })` |
| Schema & constraints | `database/schema.sql` | 10 normalized tables with `CHECK`, `UNIQUE`, and `FOREIGN KEY` constraints |
| Seed data (10 events + 5 rewards) | `database/seed.sql` | Dynamic `current_date + N` dates so seeded events stay upcoming |
| Bootstrap script | `setup.js` | Safe one-time setup that aborts if `public.users` already exists |
| `fetch()` + `async/await` API client | `frontend/api.js` | `api()` attaches Bearer token, timeout, unified `{ok, status, data, error}` |
| Admin Dashboard (submissions + event CRUD + users) | `frontend/index.html` & `frontend/app.js` | `#admin`, `#adminReportRows`, `#adminEventForm`, `#adminEventRows`, `renderAdminDashboard()` |
| Search/filter & loading states | `frontend/app.js` | `loadPublic()`, `renderReports()`, `#reportFilters` |
| Auth modal & username regex | `frontend/auth.js` | `validateAuth()`, `/auth/register`, `/auth/login`, `/auth/me` |
