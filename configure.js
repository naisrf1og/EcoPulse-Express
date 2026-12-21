// One-time local configuration. Never overwrite existing credentials.
const fs = require("node:fs");
const random = () => require("node:crypto").randomBytes(32).toString("hex");
const config = fs
  .readFileSync(".env.example", "utf8")
  .replace("SECRET_KEY=", "SECRET_KEY=" + random())
  .replace("ADMIN_PASSWORD=", "ADMIN_PASSWORD=" + random().slice(0, 20));
fs.writeFileSync(".env", config, { flag: "wx", mode: 0o600 });
console.log(
  "Set DATABASE_URL in .env. Your generated admin password is in ADMIN_PASSWORD.",
);
