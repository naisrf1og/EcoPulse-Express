# EcoPulse — Express + PostgreSQL

EcoPulse is a full-stack environmental community platform where residents can report local ecological issues (waste, air, water, green spaces), confirm issues reported by neighbours, volunteer for cleanups and events, earn EcoCoins, play a daily recycling sorting game, and monitor their city's Eco Index on a live 3D map.

Express 5 serves both the REST API and the vanilla HTML/CSS/JavaScript frontend from a single port (`http://localhost:3000`). No React, Vue, Firebase, Python, or separate frontend server is required.

---

## Team Members & Contributions

| # | Member | Role | Actual Contributions |
|---|---|---|---|
| 1 | Erlan Bayan | Gamification & UI Developer | My Garden, EcoCoin wallet and points system, reward shop, sorting mini-game, leaderboard, badges, and UI animations. |
| 2 | Nurkeldi Nuray | Events & Admin Developer | Events section and cards, volunteer profiles and event registrations, Admin Panel, event management (create/delete), and user role management (User/Admin). |
| 3 | Ushkempir Aruzhan | Frontend Developer | Header and navigation, Hero section, mobile menu, KZ/RU/EN localization (`i18n.js`), geolocation and interactive map, report submission form, and frontend validation. |
| 4 | Abzhapparova Mukhlissa | Frontend & Data Developer | Reports list and cards, server data loading, text search, category/status filtering, priority sorting, and city eco-statistics visualization.
 |
| 5 | Aliakbar Abdurrakhman | Backend & Database Developer | Backend architecture (Node.js + Express in `server.js`), PostgreSQL database design and setup (`schema.sql`, `seed.sql`, `setup.js`), REST API and CRUD routes, Zod validation, authentication (JWT, bcrypt), error handling, and `.env` configuration. |

---
Note on GitHub Contributions

During the development of EcoPulse, our team frequently met in person and worked together using a single laptop. As a result, some changes were committed under one team member’s GitHub account, and the commit history may not fully reflect each member’s individual contribution. The table above describes the responsibilities and actual contributions of each team member.

## Fixes & Improvements Table

| Area | Issue Found | Fix Applied | File(s) Changed |
|---|---|---|---|
| API Documentation | Footer `Developer API ↗` link pointed to `/docs`, which returned `404` on Express. | Added `GET /docs` returning a structured JSON overview of all API routes, auth rules, and HTTP status codes. | [server.js](server.js) |
| Input Validation | Providing only `lat` or only `lng` fell through to a Postgres `CHECK` constraint error (`23514` generic `400`). | Added Zod `.refine()` validation to both `event` and `report` schemas requiring `lat` and `lng` together. | [server.js](server.js) |
| Frontend Loading State | Events and reports grids appeared blank while `fetch()` ran on initial load. | Added visible loading placeholder states (`loadingReports`, `loadingEvents`) in HTML and `loadPublic()`. | [frontend/index.html](frontend/index.html), [frontend/app.js](frontend/app.js), [frontend/i18n.js](frontend/i18n.js) |
| Admin Dashboard | `#admin` only showed Users & Roles; submissions and event CRUD were scattered across other sections. | Expanded `#admin` with a **Submitted reports** table (with delete), an inline **Add new event** form (`POST /api/events`), and a **Manage events** table (with delete), while keeping existing sections intact. | [frontend/index.html](frontend/index.html), [frontend/app.js](frontend/app.js), [frontend/i18n.js](frontend/i18n.js) |
| Reward Icon Mismatch | Seeded reward code `'tree'` did not match `plant_tree` key in `REWARD_ICON`. | Added `tree: "🌳"` to `REWARD_ICON`. | [frontend/app.js](frontend/app.js) |
| Username Validation Mismatch | Client regex rejected `.` and `-` even though server regex allowed them. | Aligned `frontend/auth.js` regex with `server.js` (`/^[\\p{L}\\p{N}_.-]+$/u`). | [frontend/auth.js](frontend/auth.js) |

---

## Requirements

- **Node.js** 22 or newer (LTS) with `npm`
- **PostgreSQL** 15 or newer (running locally on port `5432`, or accessible via `DATABASE_URL`)
- Internet connection *(optional — only needed for MapLibre / OpenFreeMap 3D map tiles and Google Fonts; all core features work without it)*

---

## Installation & Startup Instructions

1. **Create a new empty PostgreSQL database** named `ecopulse_express`:
   ```sql
   CREATE DATABASE ecopulse_express;
   ```
   *(Run in pgAdmin Query Tool or via `psql -U postgres -c "CREATE DATABASE ecopulse_express;"`.)*

2. **Install dependencies**:
   ```powershell
   npm ci
   ```

3. **Generate local `.env` configuration** (safe random `SECRET_KEY` and `ADMIN_PASSWORD`):
   ```powershell
   npm run configure
   ```
   Open `.env` and replace `CHANGE_ME` in `DATABASE_URL` with your local PostgreSQL password:
   ```env
   DATABASE_URL=postgresql://postgres:<YOUR_PASSWORD>@localhost:5432/ecopulse_express
   SECRET_KEY=<generated-64-hex-chars>
   ADMIN_EMAIL=admin@example.com
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=<generated-password>
   PORT=3000
   ```
   - URL-encode special characters in your password (e.g., `@` → `%40`).
   - **Never commit `.env` to Git.** It is already excluded by `.gitignore`.

4. **Initialize the database (one time on an empty database)**:
   ```powershell
   npm run setup
   ```
   This applies `database/schema.sql`, `database/seed.sql` (10 events + 5 rewards), and creates the administrator account from `ADMIN_USERNAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

5. **Start the server**:
   ```powershell
   npm start
   ```
   Open `http://localhost:3000`.

6. **Run the automated integration tests**:
   ```powershell
   npm test
   ```
   The test suite creates a disposable PostgreSQL schema, runs `schema.sql` and `seed.sql`, tests auth, roles, all 5 required routes, stats, and the daily game, then drops the temporary schema without touching real data.

---

## API Documentation

Base URL: `http://localhost:3000`
All responses are JSON (except successful `DELETE`, which returns `204 No Content`). Protected routes require `Authorization: Bearer <JWT>`.

### Five Required Assessment Routes

| Method | Endpoint | Auth | Description | Status Codes |
|---|---|---|---|---|
| `GET` | `/api/events` | Public | List all events with `registered_count` and `spots_left`. Supports `?upcoming_only=true`, `?city=`, `?q=`, `?skip=`, `?limit=`. | `200` |
| `POST` | `/api/events` | Admin | Create a new eco event. Validated with Zod (title, description, city, country, future `event_date`, capacity 1–500, optional paired `lat`/`lng`). | `201`, `400`, `401`, `403`, `409` |
| `DELETE` | `/api/events/:id` | Admin | Delete an event by numeric ID (fails with `409` if volunteers are registered). | `204`, `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/reports` | User | Submit a new environmental report. `owner_id` is taken from the verified JWT. Checks duplicate within 100m & same category (`409`). | `201`, `400`, `401`, `409` |
| `GET` | `/api/reports` | Public | List all environmental reports with confirmation count and computed `priority`. Supports `?sort=newest\|priority`, `?status=`, `?category=`, `?city=`, `?q=`. | `200` |

### Additional Key Routes

| Method | Endpoint | Auth | Description | Status Codes |
|---|---|---|---|---|
| `GET` | `/api/health` | Public | API and database health check (`{"status":"ok"}`). | `200` |
| `GET` | `/docs` | Public | JSON overview of API routes and auth requirements. | `200` |
| `POST` | `/auth/register` | Public | Register a new user account (bcrypt-hashed password + 10 welcome EcoCoins). | `201`, `400`, `409` |
| `POST` | `/auth/login` | Public | Authenticate by username/email and password; returns HS256 JWT (`24h` expiry). | `200`, `400`, `401` |
| `GET` | `/auth/me` | User | Return the authenticated user's profile. | `200`, `401` |
| `GET` | `/api/users` | Admin | List all users. | `200`, `401`, `403` |
| `PATCH` | `/api/users/:id/role` | Admin | Update a user's role (`user` / `admin`). | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/api/reports/:id` | Owner / Admin | Delete a report not currently `In Progress`. | `204`, `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/reports/:id/confirm` | User | Confirm another user's report (`+1`). | `200`, `400`, `401`, `404`, `409` |
| `POST` | `/api/volunteers` | User | Create volunteer profile for the logged-in user. | `201`, `400`, `401`, `409` |
| `POST` | `/api/events/:id/registrations` | User | Register a volunteer for an upcoming event. | `201`, `400`, `401`, `404`, `409` |
| `GET` | `/api/stats` | Public | Aggregate totals for reports, volunteers, events, and registrations. | `200` |
| `GET` | `/api/stats/insights` | Public | City Eco Index, category/severity breakdown, hotspots, and leaderboard. | `200` |
| `GET` | `/api/rewards` | Public | Active EcoCoin rewards catalog. | `200` |
| `GET` | `/api/wallet` | User | User EcoCoin balance, transaction history, and redemption codes. | `200`, `401` |
| `POST` | `/api/game/start` | User | Start the daily 8-item recycling sorting round. | `200`, `401` |
| `POST` | `/api/game/submit` | User | Submit sorting answers (once per day) and earn EcoCoins. | `200`, `400`, `401`, `409` |

---

## Database Schema (`database/schema.sql`)

All user inputs are passed to PostgreSQL via parameterized queries (`$1, $2, ...`) using `pg`.

| Table | Fields |
|---|---|
| `users` | `id` (PK), `username`, `email`, `hashed_password`, `role` (`'user'\|'admin'`), `created_at` |
| `volunteers` | `id` (PK), `user_id` (FK → `users`, unique), `name`, `city`, `country`, `skills`, `created_at` |
| `events` | `id` (PK), `title`, `description`, `city`, `country`, `event_date`, `capacity` (1–500), `lat`, `lng`, `created_at` |
| `reports` | `id` (PK), `owner_id` (FK → `users`), `title`, `description`, `category`, `city`, `country`, `severity` (1–5), `lat`, `lng`, `status` (`'Open'\|'In Progress'\|'Resolved'`), `assigned_volunteer_id` (FK → `volunteers`), `created_at`, `resolved_at` |
| `registrations` | `event_id` (PK, FK → `events`), `volunteer_id` (PK, FK → `volunteers` ON DELETE CASCADE) |
| `confirmations` | `report_id` (PK, FK → `reports` ON DELETE CASCADE), `user_id` (PK, FK → `users`) |
| `coins` | `id` (PK), `user_id` (FK → `users`), `reason`, `ref_id`, `amount`, `created_at` |
| `rounds` | `id` (PK), `user_id` (FK → `users`), `day`, `items` (`int[]`), `score` |
| `rewards` | `id` (PK), `code` (unique), `title`, `partner`, `description`, `cost`, `stock`, `active` |
| `redemptions` | `id` (PK), `user_id` (FK → `users`), `reward_id` (FK → `rewards`), `code` (unique), `cost`, `created_at` |

### Seed Data (`database/seed.sql`)
- **10 real environmental events** across Kazakhstan (Almaty, Astana, Shymkent, Karaganda, Taraz, Aktau) with dynamic `current_date + N` dates.
- **5 active EcoCoin rewards** (`eco_lecture`, `coffee_own_cup`, `bike_30`, `eco_bag`, `tree`).

---

## Project Structure

```text
EcoPulse-Express/
├── server.js              # Express 5 app, auth/RBAC middleware, Zod schemas, REST API, /docs
├── db.js                  # PostgreSQL Pool configuration reading DATABASE_URL from .env
├── setup.js               # One-time DB bootstrap (schema.sql + seed.sql + admin account)
├── configure.js           # Generates .env with random SECRET_KEY and ADMIN_PASSWORD
├── test.js                # Integration test suite using a disposable PostgreSQL schema
├── database/
│   ├── schema.sql         # 10 normalized tables with constraints and indexes
│   └── seed.sql           # 10 events + 5 rewards
├── frontend/
│   ├── index.html         # Semantic HTML5 layout, 3D map, forms, Admin dashboard
│   ├── style.css          # Dark eco theme, glassmorphism controls, responsive tables
│   ├── api.js             # fetch() + async/await client with Bearer JWT and error formatting
│   ├── app.js             # UI rendering, search/filter, forms, Admin dashboard, game, wallet
│   ├── auth.js            # Registration/login/logout modal and session hydration
│   ├── map3d.js           # MapLibre GL JS 3D buildings, issue columns, heatmap, hotspots
│   ├── i18n.js            # EN / RU / KK localization dictionary
│   └── config.js          # Optional API_BASE override
├── docs/
│   ├── presentation.pdf   # 6-slide defense presentation
│   └── defense_guide.md   # 5-minute script, live demo steps, 20+ Q&As, code walkthrough
├── .env.example           # Placeholder environment variables (safe to commit)
└── .gitignore             # Excludes .env, node_modules/, *.log
```

---
## Security Notes

- Passwords hashed with `bcryptjs` (cost factor 12).
- Stateless authentication with HS256 JWT (`24h` expiration) signed by `SECRET_KEY` from `.env`.
- Every SQL query uses `$1, $2, ...` placeholders to prevent SQL injection.
- Dynamic HTML rendering escapes user text with `safe()` to prevent XSS.
- Server-side `owner_id` enforcement prevents spoofing report ownership.
- `.env` and `node_modules/` are excluded in `.gitignore`.
