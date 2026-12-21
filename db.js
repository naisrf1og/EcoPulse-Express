require("dotenv").config({ quiet: true });
const pg = require("pg");
if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL in .env");
pg.types.setTypeParser(1082, (s) => s);
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
});
pool.on("error", (err) => {
  console.error("PostgreSQL pool error:", err.code || err.message);
});
module.exports = pool;
