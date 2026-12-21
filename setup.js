const db = require("./db"),
  fs = require("node:fs"),
  bcrypt = require("bcryptjs");
async function setup() {
  const { ADMIN_USERNAME: u, ADMIN_EMAIL: e, ADMIN_PASSWORD: p } = process.env;
  if (!u || !e || !p || p.length < 10 || Buffer.byteLength(p) > 72)
    throw Error("Set admin details and a password (10–72 bytes) in .env");
  const c = await db.connect();
  try {
    if (
      (await c.query("select to_regclass('public.users') as existing")).rows[0]
        .existing
    )
      throw Error(
        "Use a NEW empty database. Existing tables were left untouched.",
      );
    await c.query("BEGIN");
    for (const file of ["schema", "seed"])
      await c.query(
        fs
          .readFileSync(__dirname + "/database/" + file + ".sql", "utf8")
          .replace(/^BEGIN;|COMMIT;$/gm, ""),
      );
    await c.query(
      "insert into users(username,email,hashed_password,role) values($1,$2,$3,'admin')",
      [u, e, await bcrypt.hash(p, 12)],
    );
    await c.query("COMMIT");
    console.log("Ready: administrator and 10 events");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
setup()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
