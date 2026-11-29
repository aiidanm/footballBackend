import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import express from "express";
import UsersRouter from "../Routers/usersRouter.js";
import LeaguesRouter from "../Routers/leaguesRouter.js";

let user;
let currentUser;
let server;
let baseUrl;
let queries;
let insertError;

const client = {
  async query(sql, params) {
    queries.push({ sql, params });
    if (sql.includes("INSERT INTO users")) {
      if (insertError) throw insertError;
      if (sql.includes("DO NOTHING")) {
        user ??= { league_id: null, role: "none", full_name: null, email: params[1], league_name: null };
        return { rows: [] };
      }
      if (user?.league_id != null) return { rows: [] };
      user = { league_id: params[1], full_name: params[2], role: params[3], email: user?.email ?? params[4], league_name: "League" };
      return { rows: [{ uid: params[0], league_id: user.league_id }] };
    }
    if (sql.includes("LEFT JOIN leagues")) return { rows: user ? [user] : [] };
    if (sql.includes("SELECT id, league_name FROM leagues")) {
      return { rows: params[0] === "valid" ? [{ id: "12", league_name: "League" }] : [] };
    }
    if (sql.includes("INSERT INTO leagues")) return { rows: [{ id: "12" }] };
    return { rows: [] };
  },
};

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = currentUser;
    next();
  });
  app.use("/users", UsersRouter(client));
  app.use("/leagues", LeaguesRouter(client));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

async function post(path, body = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("login creates an unassigned user and preserves existing membership", async () => {
  user = undefined;
  queries = [];
  currentUser = { uid: "user-1", email: "verified@example.com" };
  const created = await post("/users/login");
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.user, {
    uid: "user-1", role: "none", league_id: null, playerName: null,
    email: "verified@example.com", league_name: null,
  });
  assert.match(queries[0].sql, /ON CONFLICT \(uid\) DO NOTHING/);
  assert.match(queries[1].sql, /LEFT JOIN leagues/);

  user = { ...user, league_id: "8", role: "admin", league_name: "Existing" };
  const existing = await post("/users/login");
  assert.equal(existing.body.user.league_id, "8");
  assert.equal(existing.body.user.role, "admin");
});

test("login reports a conflicting email", async () => {
  queries = [];
  insertError = { code: "23505", constraint: "league_ids_email_key" };
  try {
    assert.deepEqual(await post("/users/login"), {
      status: 409, body: { error: "Email already associated with another user" },
    });
  } finally {
    insertError = undefined;
  }
});

test("join uses the authenticated UID and preserves existing membership", async () => {
  user = { league_id: null, role: "none", email: "verified@example.com" };
  queries = [];
  const mismatch = await post("/leagues/join", { uid: "other", leagueCode: "valid", playerName: "Player" });
  assert.equal(mismatch.status, 403);
  const joined = await post("/leagues/join", { leagueCode: "valid", playerName: "Player", email: "fake@example.com" });
  assert.deepEqual(joined, { status: 201, body: { message: "registered success", league_id: "12" } });
  const insert = queries.find(({ sql }) => sql.includes("INSERT INTO users"));
  assert.equal(insert.params[0], "user-1");
  assert.equal(insert.params[4], "verified@example.com");
  assert.match(insert.sql, /WHERE users\.league_id IS NULL/);
  const repeated = await post("/leagues/join", { leagueCode: "valid", playerName: "Player" });
  assert.equal(repeated.status, 409);
});

test("league creation assigns an unassigned user and generates a code", async () => {
  user = { league_id: null, role: "none", email: "verified@example.com" };
  queries = [];
  const created = await post("/leagues", { league_name: "League", playerName: "Player" });
  assert.equal(created.status, 201);
  assert.equal(user.role, "admin");
  const leagueInsert = queries.find(({ sql }) => sql.includes("INSERT INTO leagues"));
  assert.match(leagueInsert.params[1], /^[a-f0-9]{32}$/);
  const existing = await post("/leagues", { league_name: "Other", playerName: "Player" });
  assert.equal(existing.status, 409);
  assert.equal(queries.at(-1).sql, "ROLLBACK");
});