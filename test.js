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
