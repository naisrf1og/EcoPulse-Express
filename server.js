const pool = require("./db"),
  express = require("express"),
  jwt = require("jsonwebtoken"),
  bcrypt = require("bcryptjs"),
  { z } = require("zod");
const app = express(),
  key = process.env.SECRET_KEY;
if (!key || key.length < 32)
  throw Error("Set a random SECRET_KEY of at least 32 characters");
app.disable("x-powered-by");
app.use(express.static(__dirname + "/frontend"));
app.use(
  (req, res, next) => {
    res.set("X-Request-ID", crypto.randomUUID());
    next();
  },
  express.json({ limit: "100kb" }),
  express.urlencoded({ extended: false, limit: "100kb" }),
);
function check(ok, status = 400, message = "Invalid input") {
  if (!ok) throw Object.assign(Error(message), { http: status });
}
const found = (v) => {
  check(v, 404, "Not found");
  return v;
};
const fields = "id,email,username,role,created_at";
// Every handler uses one connection. Commit before sending the response.
function route(method, path, access, handler, status = 200) {
  app[method](path, async (req, res) => {
    const c = await pool.connect();
    const all = async (sql, ...values) => (await c.query(sql, values)).rows;
    const one = async (...args) => (await all(...args))[0];
    try {
      await c.query("BEGIN");
      let me;
      if (access) {
        let uid;
        try {
          uid = jwt.verify(
            (req.headers.authorization || "").replace(/^Bearer /, ""),
            key,
            { algorithms: ["HS256"] },
          ).sub;
        } catch {
          check(false, 401, "Please log in");
        }
        check(
          /^\d+$/.test(String(uid || "")) && +uid >= 1 && +uid <= 2147483647,
          401,
          "Please log in",
        );
        me = await one(
          "select " +
            fields +
            " from users where id=$1" +
            (method === "get" ? "" : " for update"),
          uid,
        );
        check(me, 401, "Please log in");
        if (access === "admin")
          check(me.role === "admin", 403, "Administrator privileges required");
      }
      for (const value of Object.values(req.params))
        check(/^\d+$/.test(value) && +value >= 1 && +value <= 2147483647);
      const data = await handler({
        one,
        all,
        me,
        body: req.body ?? {},
        id: Number(req.params.id),
        params: req.params,
        q: req.query,
      });
      await c.query("COMMIT");
      if (status === 204) res.status(204).end();
      else res.status(status).json(data);
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  });
}
const get = (p, a, h) => route("get", p, a, h),
  post = (p, a, h, status) => route("post", p, a, h, status),
  patch = (p, a, h) => route("patch", p, a, h),
  del = (p, a, h) => route("delete", p, a, h, 204);
const text = (min, max) => z.string().trim().min(min).max(max);
const signup = z.object({
  email: z.email().max(254),
  username: text(3, 40).regex(/^[\p{L}\d_.-]+$/u),
  password: z
    .string()
    .min(8)
    .regex(/\p{L}/u)
    .regex(/\d/)
    .refine((s) => Buffer.byteLength(s) <= 72),
});
post(
  "/auth/register",
  null,
  async ({ one, body }) => {
    const u = signup.parse(body);
    const user = await one(
      "insert into users(email,username,hashed_password) values($1,$2,$3) returning " +
        fields,
      u.email,
      u.username,
      await bcrypt.hash(u.password, 12),
    );
    await one(
      "insert into coins(user_id,reason,ref_id,amount) values($1,'welcome',0,10)",
      user.id,
    );
    return user;
  },
  201,
);
post("/auth/login", null, async ({ one, body }) => {
  const u = await one(
    "select id,hashed_password from users where lower(username)=lower($1) or lower(email)=lower($1)",
    text(1, 254).parse(body.username),
  );
  check(
    u &&
      typeof body.password === "string" &&
      Buffer.byteLength(body.password) <= 72 &&
      (await bcrypt.compare(body.password, u.hashed_password)),
    401,
    "Incorrect username or password",
  );
  return {
    access_token: jwt.sign({ sub: String(u.id) }, key, { expiresIn: "24h" }),
    token_type: "bearer",
  };
});
get("/auth/me", "user", ({ me }) => me);
get("/api/health", null, ({ one }) => one("select 'ok' as status"));
get("/api/users", "admin", ({ all }) =>
  all("select " + fields + " from users order by id"),
);
patch("/api/users/:id/role", "admin", async ({ one, id, body, me }) => {
  check(id !== me.id, 409, "Cannot change your own role");
  return found(
    await one(
      "update users set role=$1 where id=$2 returning " + fields,
      z.enum(["admin", "user"]).parse(body.role),
      id,
    ),
  );
});
const location = { city: text(2, 100), country: text(2, 100) };
const card = {
  ...location,
  title: text(3, 120),
  description: text(5, 1000),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
};
const checkCoords = (o) => (o.lat == null) === (o.lng == null);
const coordMsg = {
  message: "Both lat and lng must be provided together",
  path: ["lat"],
};
const event = z
  .object({
    ...card,
    event_date: z.iso
      .date()
      .refine(
        (d) => d >= new Date().toISOString().slice(0, 10),
        "Date is in the past",
      ),
    capacity: z.int().min(1).max(500),
  })
  .refine(checkCoords, coordMsg);
const report = z
  .object({
    ...card,
    category: z.enum(["Air", "Water", "Waste", "Green space", "Other"]),
    severity: z.int().min(1).max(5).default(2),
  })
  .refine(checkCoords, coordMsg);
const person = z.object({
  ...location,
  name: text(2, 80),
  skills: text(0, 300).default(""),
});
const E = "/api/events",
  R = "/api/reports",
  V = "/api/volunteers";
const eventSQL =
  "select e.*,count(r.volunteer_id)::int registered_count,capacity-count(r.volunteer_id)::int spots_left from events e left join registrations r on e.id=r.event_id ";
function filterRows(rows, q) {
  const { skip, limit } = z
    .object({
      skip: z.coerce.number().int().nonnegative().default(0),
      limit: z.coerce.number().int().min(1).max(1000).default(1000),
    })
    .parse(q);
  return rows
    .filter(
      (r) =>
        ["city", "country", "status", "category"].every(
          (k) =>
            !q[k] || String(r[k]).toLowerCase() === String(q[k]).toLowerCase(),
        ) &&
        (!q.q ||
          (r.title + " " + r.description)
            .toLowerCase()
            .includes(String(q.q).toLowerCase())) &&
        (q.available_only !== "true" || r.spots_left > 0),
    )
    .slice(skip, q.limit === undefined ? undefined : skip + limit);
}
get(E, null, async ({ all, q }) =>
  filterRows(
    await all(
      eventSQL +
        "where not $1::boolean or event_date>=current_date group by e.id order by event_date,e.id",
      q.upcoming_only === "true",
    ),
    q,
  ),
);
get(E + "/:id", null, async ({ one, id }) =>
  found(await one(eventSQL + "where e.id=$1 group by e.id", id)),
);
patch(E + "/:id", "admin", async ({ one, id, body }) => {
  const old = found(
    await one("select * from events where id=$1 for update", id),
  );
  const e = event.parse({ ...old, ...body });
  check(
    (await one("select count(*) n from registrations where event_id=$1", id))
      .n <= e.capacity,
    409,
    "Capacity below registration count",
  );
  return one(
    "update events set title=$1,description=$2,city=$3,country=$4,event_date=$5,capacity=$6,lat=$7,lng=$8 where id=$9 returning *",
    e.title,
    e.description,
    e.city,
    e.country,
    e.event_date,
    e.capacity,
    e.lat,
    e.lng,
    id,
  );
});
post(
  E,
  "admin",
  ({ one, body }) => {
    const e = event.parse(body);
    return one(
      "insert into events(title,description,city,country,event_date,capacity,lat,lng) values($1,$2,$3,$4,$5,$6,$7,$8) returning *",
      e.title,
      e.description,
      e.city,
      e.country,
      e.event_date,
      e.capacity,
      e.lat,
      e.lng,
    );
  },
  201,
);
del(E + "/:id", "admin", async ({ one, id }) => {
  found(await one("select id from events where id=$1 for update", id));
  check(
    !(await one("select 1 from registrations where event_id=$1", id)),
    409,
    "Event has registered volunteers. Unregister them first.",
  );
  await one("delete from events where id=$1", id);
});
const volunteerSQL =
  "select v.*,array(select event_id from registrations where volunteer_id=v.id) events,array(select id from reports where assigned_volunteer_id=v.id and status='In Progress') active_reports from volunteers v ";
get(V, "user", ({ all, q }) =>
  all(volunteerSQL + "where $1::text is null or lower(city)=lower($1)", q.city),
);
get(
  V + "/me",
  "user",
  async ({ one, me }) =>
    (await one(volunteerSQL + "where user_id=$1", me.id)) || null,
);
get(V + "/:id", "user", async ({ one, id }) =>
  found(await one(volunteerSQL + "where id=$1", id)),
);
post(
  V,
  "user",
  ({ one, me, body }) => {
    const v = person.parse(body);
    return one(
      "insert into volunteers(name,city,country,skills,user_id) values($1,$2,$3,$4,$5) returning *",
      v.name,
      v.city,
      v.country,
      v.skills,
      me.id,
    );
  },
  201,
);
async function owned(one, id, me) {
  const v = found(
    await one("select * from volunteers where id=$1 for update", id),
  );
  check(v.user_id === me.id || me.role === "admin", 403, "Not your profile");
  return v;
}
patch(V + "/:id", "user", async ({ one, me, id, body }) => {
  const v = person.parse({ ...(await owned(one, id, me)), ...body });
  return one(
    "update volunteers set name=$1,city=$2,country=$3,skills=$4 where id=$5 returning *",
    v.name,
    v.city,
    v.country,
    v.skills,
    id,
  );
});
del(V + "/:id", "user", async ({ one, id, me }) => {
  await owned(one, id, me);
  check(
    !(await one(
      "select 1 from reports where assigned_volunteer_id=$1 and status='In Progress'",
      id,
    )),
    409,
    "Active assignments",
  );
  await one("delete from volunteers where id=$1", id);
});
get(E + "/:id/volunteers", "user", ({ all, id }) =>
  all(
    "select v.* from volunteers v join registrations r on v.id=r.volunteer_id where event_id=$1",
    id,
  ),
);
post(
  E + "/:id/registrations",
  "user",
  async ({ one, me, id, body }) => {
    const v = await owned(one, z.int().positive().parse(body.volunteer_id), me);
    const e = found(
      await one(
        "select *,event_date>=current_date as upcoming from events where id=$1 for update",
        id,
      ),
    );
    check(
      e.upcoming &&
        e.capacity >
          (
            await one(
              "select count(*) as n from registrations where event_id=$1",
              id,
            )
          ).n,
      409,
      "Event unavailable or full",
    );
    return one("insert into registrations values($1,$2) returning *", id, v.id);
  },
  201,
);
del(E + "/:id/registrations/:vid", "user", async ({ one, id, params, me }) => {
  await owned(one, +params.vid, me);
  found(
    await one(
      "delete from registrations where event_id=$1 and volunteer_id=$2 returning *",
      id,
      params.vid,
    ),
  );
});
const EARN = {
  welcome: 10,
  confirm: 2,
  report_verified: 20,
  detail_bonus: 10,
  report_resolved: 30,
  volunteer_fix: 50,
  game_per_answer: 2,
};
const GAME = {
  1: "plastic",
  2: "plastic",
  3: "plastic",
  4: "paper",
  5: "paper",
  6: "paper",
  7: "glass",
  8: "glass",
  9: "organic",
  10: "organic",
  11: "organic",
  12: "hazardous",
  13: "hazardous",
  14: "hazardous",
  15: "paper",
  16: "glass",
};
const todayStr = () =>
  new Date(Date.now() + 5 * 36e5).toISOString().slice(0, 10);
const hav = (a, b, c, d) => {
  const R = 6371000,
    p1 = (a * Math.PI) / 180,
    p2 = (c * Math.PI) / 180,
    dp = p2 - p1,
    dl = ((d - b) * Math.PI) / 180;
  const x =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
function insights(city, reports, vols, regs) {
  const rs = reports.filter(
      (r) => !city || r.city.toLowerCase() === city.toLowerCase(),
    ),
    act = rs.filter((r) => r.status !== "Resolved");
  const by_category = {};
  ["Waste", "Air", "Water", "Green space", "Other"].forEach(
    (c) =>
      (by_category[c] = {
        total: rs.filter((r) => r.category === c).length,
        open: act.filter((r) => r.category === c).length,
      }),
  );
  const by_severity = {};
  [1, 2, 3, 4, 5].forEach(
    (n) => (by_severity[n] = act.filter((r) => r.severity === n).length),
  );
  const load = act.reduce((a, r) => a + r.severity, 0),
    res = rs.filter((r) => r.status === "Resolved");
  const hrs = res
    .filter((r) => r.resolved_at)
    .map((r) => (new Date(r.resolved_at) - new Date(r.created_at)) / 36e5);
  const avg = hrs.length
      ? Math.round((hrs.reduce((a, b) => a + b, 0) / hrs.length) * 10) / 10
      : null,
    rate = rs.length ? Math.round((res.length / rs.length) * 1000) / 1000 : 0;
  const speed =
    avg == null
      ? 0.5
      : Math.max(0, Math.min(1, 1 - (avg - 24) / (14 * 24 - 24)));
  const eco = Math.round(
    100 *
      (0.45 * (rs.length ? rate : 1) +
        0.35 * (1 - Math.min(1, load / 40)) +
        0.2 * speed),
  );
  const cells = {};
  act
    .filter((r) => r.lat != null)
    .forEach((r) => {
      const k = Math.round(r.lat / 0.01) + ":" + Math.round(r.lng / 0.01);
      const c = (cells[k] = cells[k] || {
        lat: 0,
        lng: 0,
        ids: [],
        sev: 0,
        cats: {},
      });
      c.lat += r.lat;
      c.lng += r.lng;
      c.ids.push(r.id);
      c.sev += r.severity;
      c.cats[r.category] = (c.cats[r.category] || 0) + 1;
    });
  const hotspots = Object.values(cells)
    .map((c) => ({
      lat: c.lat / c.ids.length,
      lng: c.lng / c.ids.length,
      count: c.ids.length,
      open: c.ids.length,
      severity_sum: c.sev,
      top_category: Object.keys(c.cats).sort(
        (a, b) => c.cats[b] - c.cats[a],
      )[0],
      report_ids: c.ids,
    }))
    .sort((a, b) => b.severity_sum - a.severity_sum || b.count - a.count)
    .slice(0, 6);
  const leaderboard = vols
    .filter((v) => !city || v.city.toLowerCase() === city.toLowerCase())
    .map((v) => {
      const r = reports.filter(
          (x) => x.assigned_volunteer_id === v.id && x.status === "Resolved",
        ).length,
        a = reports.filter(
          (x) => x.assigned_volunteer_id === v.id && x.status === "In Progress",
        ).length,
        e = regs.filter((x) => x.volunteer_id === v.id).length;
      return {
        volunteer_id: v.id,
        name: v.name,
        city: v.city,
        resolved: r,
        events: e,
        active: a,
        points: 10 * r + 4 * e + 2 * a,
      };
    })
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
    .slice(0, 8);
  return {
    city: city || null,
    eco_index: eco,
    resolution_rate: rate,
    avg_resolution_hours: avg,
    open_severity_load: load,
    by_category,
    by_severity,
    hotspots,
    leaderboard,
  };
}
function impact(me, vols, reports, confs, regs) {
  const v = vols.find((x) => x.user_id === me.id),
    rep = reports.filter((r) => r.owner_id === me.id).length,
    own = reports.filter(
      (r) => r.owner_id === me.id && r.status === "Resolved",
    ).length,
    cf = confs.filter((c) => c.user_id === me.id).length;
  const tr = v
      ? reports.filter(
          (r) => r.assigned_volunteer_id === v.id && r.status === "Resolved",
        ).length
      : 0,
    ev = v ? regs.filter((r) => r.volunteer_id === v.id).length : 0;
  const pts = rep * 5 + cf * 2 + own * 3 + tr * 10 + ev * 4,
    L = [
      [0, "seed"],
      [10, "sprout"],
      [30, "sapling"],
      [70, "tree"],
      [150, "forest"],
    ];
  let i = 0;
  L.forEach((l, k) => {
    if (pts >= l[0]) i = k;
  });
  const nx = L[i + 1] ? L[i + 1][0] : null;
  const b = [
    ["first_seed", rep, 1],
    ["sharp_eye", cf, 5],
    ["voice_heard", own, 1],
    ["guardian", rep, 5],
    ["team_player", ev, 1],
    ["fixer", tr, 1],
    ["forest_keeper", tr, 5],
  ];
  return {
    points: pts,
    level: i,
    level_code: L[i][1],
    next_level_points: nx,
    level_progress: nx ? (pts - L[i][0]) / (nx - L[i][0]) : 1,
    stats: {
      reports: rep,
      own_resolved: own,
      confirmations: cf,
      tasks_resolved: tr,
      events: ev,
      is_volunteer: !!v,
    },
    badges: b.map(([code, val, t]) => ({
      code,
      value: Math.min(val, t),
      target: t,
      earned: val >= t,
    })),
  };
}
function candidates(r, vols, reports) {
  const kw =
    {
      Waste: ["clean", "waste", "recycl"],
      Air: ["air", "sensor"],
      Water: ["water", "river", "lake"],
      "Green space": ["plant", "tree"],
      Other: [],
    }[r.category] || [];
  return vols
    .filter((v) => v.city.toLowerCase() === r.city.toLowerCase())
    .map((v) => {
      const a = reports.filter(
        (x) => x.assigned_volunteer_id === v.id && x.status === "In Progress",
      ).length;
      return {
        id: v.id,
        name: v.name,
        city: v.city,
        skills: v.skills || "",
        active_reports: a,
        resolved_reports: reports.filter(
          (x) => x.assigned_volunteer_id === v.id && x.status === "Resolved",
        ).length,
        skill_match: kw.some((w) => (v.skills || "").toLowerCase().includes(w)),
        available: a < 3,
      };
    })
    .sort(
      (x, y) =>
        y.available - x.available ||
        y.skill_match - x.skill_match ||
        x.active_reports - y.active_reports,
    );
}
const reportSQL =
  "select r.*,(select count(*)::int from confirmations where report_id=r.id) confirmations from reports r ";
function score(r) {
  return {
    ...r,
    priority:
      r.status === "Resolved"
        ? 0
        : Math.round(
            (12 * r.severity +
              6 * r.confirmations +
              1.2 * Math.min(30, (Date.now() - r.created_at) / 86400000)) *
              10,
          ) / 10,
  };
}
async function nearby(all, lat, lng, radius, category) {
  return (
    await all(
      reportSQL +
        "where r.lat is not null and status!='Resolved' and ($1::text is null or category=$1)",
      category,
    )
  )
    .map((r) => ({
      ...score(r),
      distance_m: Math.round(hav(lat, lng, r.lat, r.lng)),
    }))
    .filter((r) => r.distance_m <= radius)
    .sort((a, b) => a.distance_m - b.distance_m);
}
get(R, null, async ({ all, q }) => {
  const rows = (await all(reportSQL + "order by r.id desc")).map(score);
  if (z.enum(["newest", "priority"]).optional().parse(q.sort) === "priority")
    rows.sort((a, b) => b.priority - a.priority);
  return filterRows(rows, q);
});
get(R + "/nearby", null, ({ all, q }) =>
  nearby(
    all,
    z.coerce.number().min(-90).max(90).parse(q.lat),
    z.coerce.number().min(-180).max(180).parse(q.lng),
    z.coerce
      .number()
      .positive()
      .max(50000)
      .parse(q.radius ?? 100),
    q.category,
  ),
);
get(R + "/confirmed-by-me", "user", async ({ all, me }) =>
  (
    await all("select report_id from confirmations where user_id=$1", me.id)
  ).map((x) => x.report_id),
);
get(R + "/:id", null, async ({ one, id }) =>
  score(found(await one(reportSQL + "where id=$1", id))),
);
post(
  R,
  "user",
  async ({ all, one, body, me }) => {
    const r = report.parse(body);
    if (r.lat != null && r.lng != null) {
      await one("select pg_advisory_xact_lock(hashtext($1))", r.category);
      const duplicate = (await nearby(all, r.lat, r.lng, 100, r.category))[0];
      if (duplicate)
        check(
          false,
          409,
          "Similar report #" +
            duplicate.id +
            " is already open nearby. Confirm it instead.",
        );
    }
    return one(
      "insert into reports(title,description,city,country,category,severity,lat,lng,owner_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *",
      r.title,
      r.description,
      r.city,
      r.country,
      r.category,
      r.severity,
      r.lat,
      r.lng,
      me.id,
    );
  },
  201,
);
async function locked({ one, id }, edit = false, me) {
  const r = found(
    await one("select * from reports where id=$1 for update", id),
  );
  if (edit)
    check(me.id === r.owner_id || me.role === "admin", 403, "Not your report");
  return r;
}
patch(R + "/:id", "user", async (ctx) => {
  const { body, id, one, me } = ctx,
    old = await locked(ctx, true, me),
    r = report.parse({ ...old, ...body });
  return one(
    "update reports set title=$1,description=$2,category=$3,severity=$4,lat=$5,lng=$6,city=$7,country=$8 where id=$9 returning *",
    r.title,
    r.description,
    r.category,
    r.severity,
    r.lat,
    r.lng,
    r.city,
    r.country,
    id,
  );
});
del(R + "/:id", "user", async (ctx) => {
  const r = await locked(ctx, true, ctx.me);
  check(r.status !== "In Progress", 409, "Report in progress");
  await ctx.one("delete from reports where id=$1", r.id);
});
get(R + "/:id/candidates", "admin", async ({ one, id, all }) =>
  candidates(
    found(await one("select * from reports where id=$1", id)),
    await all("select * from volunteers"),
    await all("select * from reports"),
  ),
);
post(R + "/:id/assign", "admin", async (ctx) => {
  const { one, id, body } = ctx,
    r = await locked(ctx);
  const v = found(
    await one(
      "select * from volunteers where id=$1 for update",
      z.int().positive().parse(body.volunteer_id),
    ),
  );
  check(
    r.status === "Open" && r.city.toLowerCase() === v.city.toLowerCase(),
    409,
    "Open report and matching city required",
  );
  check(
    (
      await one(
        "select count(*) n from reports where status='In Progress' and assigned_volunteer_id=$1",
        v.id,
      )
    ).n < 3,
    409,
    "Volunteer busy",
  );
  return one(
    "update reports set status='In Progress',assigned_volunteer_id=$1 where id=$2 returning *",
    v.id,
    id,
  );
});
const award = (one, uid, reason, ref, amount = EARN[reason]) =>
  one(
    "insert into coins(user_id,reason,ref_id,amount) values($1,$2,$3,$4) on conflict do nothing",
    uid,
    reason,
    ref,
    amount,
  );
patch(R + "/:id/resolve", "user", async (ctx) => {
  const { one, me, id } = ctx,
    r = await locked(ctx);
  check(r.status === "In Progress", 409, "Assign first");
  const v = found(
    await one("select * from volunteers where id=$1", r.assigned_volunteer_id),
  );
  check(
    me.role === "admin" || v.user_id === me.id,
    403,
    "Assigned volunteer only",
  );
  await award(one, r.owner_id, "report_resolved", id);
  await award(one, v.user_id, "volunteer_fix", id);
  return one(
    "update reports set status='Resolved',resolved_at=now() where id=$1 returning *",
    id,
  );
});
patch(R + "/:id/reopen", "admin", async (ctx) => {
  await locked(ctx);
  return ctx.one(
    "update reports set status='Open',resolved_at=null,assigned_volunteer_id=null where id=$1 returning *",
    ctx.id,
  );
});
post(R + "/:id/confirm", "user", async (ctx) => {
  const { one, id, me } = ctx,
    r = await locked(ctx);
  check(
    r.owner_id !== me.id && r.status !== "Resolved",
    400,
    "Cannot confirm this report",
  );
  await one("insert into confirmations values($1,$2)", id, me.id);
  if (
    (
      await one(
        "select count(*) n from coins where user_id=$1 and reason='confirm' and created_at>=current_date",
        me.id,
      )
    ).n < 10
  )
    await award(one, me.id, "confirm", id);
  const out = await one(reportSQL + "where id=$1", id);
  if (out.confirmations >= 2) {
    await award(one, r.owner_id, "report_verified", id);
    if (r.lat != null && r.description.length >= 80)
      await award(one, r.owner_id, "detail_bonus", id);
  }
  return score(out);
});
del(R + "/:id/confirm", "user", async ({ one, id, me }) =>
  found(
    await one(
      "delete from confirmations where report_id=$1 and user_id=$2 returning *",
      id,
      me.id,
    ),
  ),
);
get("/api/stats", null, async ({ all, one }) => {
  const by = { Open: 0, "In Progress": 0, Resolved: 0 };
  const rows = await all("select status from reports");
  for (const r of rows) by[r.status]++;
  return {
    reports_total: rows.length,
    reports_by_status: by,
    ...(await one(
      "select (select count(*)::int from volunteers) volunteers_total,(select count(*)::int from events) events_total,(select count(*)::int from registrations) registrations_total",
    )),
  };
});
get("/api/stats/insights", null, async ({ all, q }) =>
  insights(
    z.string().optional().parse(q.city),
    await all("select * from reports"),
    await all("select * from volunteers"),
    await all("select * from registrations"),
  ),
);
get("/api/me/impact", "user", async ({ all, me }) =>
  impact(
    me,
    await all("select * from volunteers where user_id=$1", me.id),
    await all("select * from reports"),
    await all("select * from confirmations where user_id=$1", me.id),
    await all("select * from registrations"),
  ),
);
const balance = async (one, id) =>
  (
    await one(
      "select coalesce(sum(amount),0)::int b from coins where user_id=$1",
      id,
    )
  ).b;
get("/api/rewards", null, ({ all }) =>
  all("select * from rewards where active order by cost"),
);
const reward = z.object({
  title: text(2, 120),
  partner: text(2, 120),
  description: text(2, 1000),
  code: text(1, 50).regex(/^[a-z0-9_]+$/),
  cost: z.int().positive(),
  stock: z.int().nonnegative().nullish(),
  active: z.boolean().default(true),
});
post(
  "/api/rewards",
  "admin",
  ({ one, body }) => {
    const r = reward.parse(body);
    return one(
      "insert into rewards(title,partner,description,code,cost,stock,active) values($1,$2,$3,$4,$5,$6,$7) returning *",
      r.title,
      r.partner,
      r.description,
      r.code,
      r.cost,
      r.stock,
      r.active,
    );
  },
  201,
);
patch("/api/rewards/:id", "admin", async ({ one, id, body }) => {
  const r = reward.parse({
    ...found(await one("select * from rewards where id=$1 for update", id)),
    ...body,
  });
  return one(
    "update rewards set title=$1,partner=$2,description=$3,cost=$4,stock=$5,active=$6 where id=$7 returning *",
    r.title,
    r.partner,
    r.description,
    r.cost,
    r.stock,
    r.active,
    id,
  );
});
post("/api/rewards/:id/redeem", "user", async ({ one, id, me }) => {
  const r = found(
    await one("select * from rewards where active and id=$1 for update", id),
  );
  check(r.stock !== 0, 409, "Out of stock");
  check((await balance(one, me.id)) >= r.cost, 400, "Not enough EcoCoins");
  const red = await one(
    "insert into redemptions(user_id,reward_id,code,cost) values($1,$2,$3,$4) returning *",
    me.id,
    id,
    "ECO-" + crypto.randomUUID().slice(0, 13),
    r.cost,
  );
  await award(one, me.id, "redeem", red.id, -r.cost);
  await one("update rewards set stock=stock-1 where id=$1 and stock is not null", id);
  return { ...red, balance: await balance(one, me.id) };
});
get("/api/wallet", "user", async ({ one, all, me }) => {
  return {
    balance: await balance(one, me.id),
    earned_total: (
      await one(
        "select coalesce(sum(amount),0)::int n from coins where user_id=$1 and amount>0",
        me.id,
      )
    ).n,
    transactions: await all(
      "select * from coins where user_id=$1 order by id desc limit 30",
      me.id,
    ),
    redemptions: await all(
      "select d.*,r.code reward_code,r.title reward_title,r.partner from redemptions d join rewards r on r.id=d.reward_id where d.user_id=$1 order by d.id desc",
      me.id,
    ),
    game_played_today: !!(await one(
      "select 1 from rounds where user_id=$1 and day=$2 and score is not null",
      me.id,
      todayStr(),
    )),
    earn_rules: EARN,
    verify_threshold: 2,
    detail_min_chars: 80,
    confirm_daily_cap: 10,
  };
});
const bins = [...new Set(Object.values(GAME))];
post("/api/game/start", "user", async ({ one, me }) => {
  const r = await one(
    "insert into rounds(user_id,day,items) values($1,$2,array(select i from generate_series(1,16) i order by random() limit 8)) on conflict(user_id,day) do update set day=excluded.day returning *",
    me.id,
    todayStr(),
  );
  return { ...r, round_id: r.id, bins, finished: r.score !== null };
});
post("/api/game/submit", "user", async ({ one, me, body }) => {
  const r = found(
    await one(
      "select * from rounds where user_id=$1 and day=$2 for update",
      me.id,
      todayStr(),
    ),
  );
  check(r.score === null, 409, "Already played today");
  const a = body.answers;
  check(
    a &&
      Object.keys(a).length === 8 &&
      r.items.every((i) => bins.includes(a[i])),
  );
  const results = r.items.map((i) => ({
      item_id: i,
      answer: a[i],
      correct: GAME[i],
      ok: a[i] === GAME[i],
    })),
    score = results.filter((x) => x.ok).length;
  await one("update rounds set score=$1 where id=$2", score, r.id);
  if (score) await award(one, me.id, "game", r.id, score * 2);
  return {
    results,
    score,
    total: 8,
    coins: score * 2,
    balance: await balance(one, me.id),
  };
});
app.get("/docs", (req, res) => {
  res.status(200).json({
    name: "EcoPulse Express API",
    version: "1.0.0",
    description:
      "REST API for environmental issue reporting, volunteer coordination, eco events, EcoCoins, and the daily sorting game.",
    authentication:
      "Protected routes require Authorization: Bearer <JWT> obtained from POST /auth/login.",
    endpoints: [
      { method: "GET", path: "/api/health", auth: "public", status: [200], description: "Check API and database connectivity" },
      { method: "GET", path: "/api/events", auth: "public", status: [200], description: "List events (supports upcoming_only, city, q, skip, limit)" },
      { method: "GET", path: "/api/events/:id", auth: "public", status: [200, 400, 404], description: "Get a single event" },
      { method: "POST", path: "/api/events", auth: "admin", status: [201, 400, 401, 403, 409], description: "Create a new event" },
      { method: "PATCH", path: "/api/events/:id", auth: "admin", status: [200, 400, 401, 403, 404, 409], description: "Update an event" },
      { method: "DELETE", path: "/api/events/:id", auth: "admin", status: [204, 400, 401, 403, 404, 409], description: "Delete an event with no registrations" },
      { method: "GET", path: "/api/reports", auth: "public", status: [200], description: "List environmental reports (supports sort, status, category, city, q)" },
      { method: "POST", path: "/api/reports", auth: "user", status: [201, 400, 401, 409], description: "Submit a new environmental report" },
      { method: "DELETE", path: "/api/reports/:id", auth: "owner/admin", status: [204, 400, 401, 403, 404, 409], description: "Delete a report not in progress" },
      { method: "POST", path: "/auth/register", auth: "public", status: [201, 400, 409], description: "Register a new user account" },
      { method: "POST", path: "/auth/login", auth: "public", status: [200, 400, 401], description: "Authenticate and receive a JWT" },
      { method: "GET", path: "/auth/me", auth: "user", status: [200, 401], description: "Get the current authenticated user" },
      { method: "GET", path: "/api/users", auth: "admin", status: [200, 401, 403], description: "List all users (admin)" },
      { method: "PATCH", path: "/api/users/:id/role", auth: "admin", status: [200, 400, 401, 403, 404, 409], description: "Change a user role (admin)" },
      { method: "GET", path: "/api/stats", auth: "public", status: [200], description: "Aggregate platform statistics" },
      { method: "GET", path: "/api/stats/insights", auth: "public", status: [200], description: "City Eco Index, hotspots, and leaderboard" },
      { method: "GET", path: "/api/rewards", auth: "public", status: [200], description: "List active EcoCoin rewards" },
      { method: "GET", path: "/api/wallet", auth: "user", status: [200, 401], description: "Get EcoCoin balance, transactions, and redemptions" },
      { method: "POST", path: "/api/game/start", auth: "user", status: [200, 401], description: "Start today's recycling sorting round" },
      { method: "POST", path: "/api/game/submit", auth: "user", status: [200, 400, 401, 409], description: "Submit answers for today's round" }
    ]
  });
});
app.use((req, res) => res.status(404).json({ detail: "Not found" }));
app.use((e, req, res, next) => {
  let status = e.http,
    detail = e.message;
  if (e instanceof z.ZodError) {
    const i = e.issues[0];
    status = 400;
    detail = i.path.join(".") + " " + i.message;
  } else if (e.code === "23505") {
    status = 409;
    detail =
      e.constraint === "email_unique"
        ? "This email is already registered."
        : e.constraint === "username_unique"
          ? "This username is already registered."
          : "Already exists";
  } else if (e.code === "23503") {
    status = 409;
    detail = "Related records exist";
  } else if (e.type === "entity.too.large") {
    status = 413;
    detail = "Payload too large";
  } else if (
    e.code === "ECONNREFUSED" ||
    e.code === "57P01" ||
    e.code === "53300" ||
    e.code === "ETIMEDOUT"
  ) {
    console.error(res.get("X-Request-ID"), e.code);
    status = 503;
    detail = "Service temporarily unavailable";
  } else if (
    e.code?.startsWith("22") ||
    e.code === "23514" ||
    e.type === "entity.parse.failed"
  ) {
    status = 400;
    detail = "Invalid input";
  } else if (!status) {
    console.error(res.get("X-Request-ID"), e.code || e.name);
    status = 500;
    detail = "Internal server error";
  }
  res.status(status).json({ detail, error: detail });
});
if (require.main === module)
  app.listen(process.env.PORT || 3000, () =>
    console.log("EcoPulse http://localhost:" + (process.env.PORT || 3000)),
  );
module.exports = app;
