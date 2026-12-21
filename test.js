// Run API tests inside a disposable PostgreSQL schema, never against real rows.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
require("dotenv").config({ quiet: true });
const { Client } = require("pg");
test("EcoPulse: authentication, events, reports, permissions and daily points", async (t) => {
  const schema = "test_" + crypto.randomUUID().replaceAll("-", "");
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    await c.query("DROP SCHEMA " + schema + " CASCADE");
    await c.end();
  });
  await c.query("SET search_path TO " + schema);
  for (const name of ["schema", "seed"])
    await c.query(fs.readFileSync("database/" + name + ".sql", "utf8"));
  process.env.PGOPTIONS = "-c search_path=" + schema;
  const db = require("./db");
  t.after(() => db.end());
  assert.equal(
    (await db.query("select current_schema() as s")).rows[0].s,
    schema,
  );
  const server = require("./server").listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  async function call(method, path, status, token, body) {
    const r = await fetch("http://127.0.0.1:" + server.address().port + path, {
      method,
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
    const data = await r.text();
    assert.equal(r.status, status, method + " " + path + " " + r.status);
    return data ? JSON.parse(data) : null;
  }
  const login = { username: "demo", password: crypto.randomUUID() + "A1" };
  const user = await call("POST", "/auth/register", 201, null, {
    ...login,
    email: "test@example.com",
    role: "admin",
  });
  assert.equal(user.role, "user");
  const token = (await call("POST", "/auth/login", 200, null, login))
    .access_token;
  const e = "/api/events",
    r = "/api/reports";
  assert.equal((await call("GET", e, 200)).length, 10);
  const card = {
    title: "Clean park",
    description: "Collect litter",
    city: "Almaty",
    country: "Kazakhstan",
  };
  await call("POST", r, 401, null, {});
  await call("POST", r, 400, token, {});
  const report = await call("POST", r, 201, token, {
    ...card,
    category: "Waste",
    owner_id: 100,
  });
  assert.equal(report.owner_id, user.id);
  assert.equal((await call("GET", r, 200))[0].title, card.title);
  await call("POST", e, 403, token, {});
  await c.query("update users set role='admin' where id=$1", [user.id]);
  await call("POST", e, 400, token, {});
  const event = await call("POST", e, 201, token, {
    ...card,
    event_date: "2099-04-20",
    capacity: 20,
  });
  assert.equal((await call("GET", e, 200)).length, 11);
  await call("DELETE", e + "/" + event.id, 204, token);
  await call("DELETE", e + "/" + event.id, 404, token);
  for (const p of ["stats", "stats/insights", "me/impact", "wallet", "rewards"])
    await call("GET", "/api/" + p, 200, token);
  const g = await call("POST", "/api/game/start", 200, token);
  const answers = Object.fromEntries(g.items.map((i) => [i, "paper"]));
  await call("POST", "/api/game/submit", 200, token, { answers });
  await call("POST", "/api/game/submit", 409, token, { answers });
});

test("EcoPulse: health/docs, validation edge cases, ID checks, duplicate and registration conflicts", async (t) => {
  const schema = "test_" + crypto.randomUUID().replaceAll("-", "");
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    await c.query("DROP SCHEMA " + schema + " CASCADE");
    await c.end();
  });
  await c.query("SET search_path TO " + schema);
  for (const name of ["schema", "seed"])
    await c.query(fs.readFileSync("database/" + name + ".sql", "utf8"));
  process.env.PGOPTIONS = "-c search_path=" + schema;
  delete require.cache[require.resolve("./db")];
  delete require.cache[require.resolve("./server")];
  const db = require("./db");
  t.after(() => db.end());
  const server = require("./server").listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  async function call(method, path, status, token, body) {
    const headers = { "content-type": "application/json" };
    if (token) headers.authorization = "Bearer " + token;
    const r = await fetch("http://127.0.0.1:" + server.address().port + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.text();
    assert.equal(r.status, status, method + " " + path + " " + r.status);
    return data ? JSON.parse(data) : null;
  }

  // Health & API docs
  const health = await call("GET", "/api/health", 200);
  assert.equal(health.status, "ok");
  const docs = await call("GET", "/docs", 200);
  assert.ok(Array.isArray(docs.endpoints) && docs.endpoints.length >= 5);

  // Register & promote temp user to admin inside disposable schema
  const login = { username: "edge_admin", password: crypto.randomUUID() + "A1" };
  const user = await call("POST", "/auth/register", 201, null, {
    ...login,
    email: "edge@example.com",
  });
  await c.query("update users set role='admin' where id=$1", [user.id]);
  const token = (await call("POST", "/auth/login", 200, null, login))
    .access_token;

  // Tampered JWT & invalid ID checks
  await call("GET", "/auth/me", 401, "invalid.jwt.token");
  await call("DELETE", "/api/events/abc", 400, token);
  await call("DELETE", "/api/events/0", 400, token);

  // Validation edge cases: past date & unpaired lat/lng
  const baseCard = {
    title: "Edge Test Item",
    description: "Testing validation edge cases carefully.",
    city: "Almaty",
    country: "Kazakhstan",
  };
  await call("POST", "/api/events", 400, token, {
    ...baseCard,
    event_date: "2020-01-01",
    capacity: 10,
  });
  await call("POST", "/api/events", 400, token, {
    ...baseCard,
    event_date: "2099-05-01",
    capacity: 10,
    lat: 43.25,
  });
  await call("POST", "/api/reports", 400, token, {
    ...baseCard,
    category: "Waste",
    lat: 43.25,
  });

  // Duplicate nearby report within 100m
  await call("POST", "/api/reports", 201, token, {
    ...baseCard,
    category: "Waste",
    lat: 43.25,
    lng: 76.95,
  });
  await call("POST", "/api/reports", 409, token, {
    ...baseCard,
    title: "Duplicate Nearby",
    category: "Waste",
    lat: 43.2501,
    lng: 76.9501,
  });

  // Volunteer registration blocks event delete (409), unregistering allows delete (204)
  const ev = await call("POST", "/api/events", 201, token, {
    ...baseCard,
    event_date: "2099-06-01",
    capacity: 5,
  });
  const vol = await call("POST", "/api/volunteers", 201, token, {
    name: "Edge Volunteer",
    city: "Almaty",
    country: "Kazakhstan",
  });
  await call("POST", `/api/events/${ev.id}/registrations`, 201, token, {
    volunteer_id: vol.id,
  });
  await call("DELETE", `/api/events/${ev.id}`, 409, token);
  await call(
    "DELETE",
    `/api/events/${ev.id}/registrations/${vol.id}`,
    204,
    token,
  );
  await call("DELETE", `/api/events/${ev.id}`, 204, token);

  assert.ok(db);
});
