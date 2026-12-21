require("dotenv").config({ quiet: true });
const pg = require("pg");
if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL in .env");
pg.types.setTypeParser(1082, (s) => s);
module.exports = new pg.Pool({ connectionString: process.env.DATABASE_URL });
