// routes/leagueRoutes.js
import express from "express";
import { randomBytes } from "node:crypto";
const router = express.Router();

const LeaguesRouter = (client) => {
  router.post("/", async (req, res) => {
    const { uid, playerName, league_name } = req.body;
    const authenticatedUid = req.user?.uid;

    if (!authenticatedUid || !playerName || !league_name) {
      return res.status(400).json({
        error: "Missing authenticated user, playerName, or league_name",
      });
    }

    if (uid && uid !== authenticatedUid) {
      return res
        .status(403)
        .json({ error: "UID does not match authenticated user" });
    }

    try {
      await client.query("BEGIN");

      const leagueResult = await client.query(
        `
        INSERT INTO leagues (league_name, join_code)
        VALUES ($1, $2)
        RETURNING id;
      `,
        [league_name, randomBytes(16).toString("hex")],
      );
      const newLeagueId = leagueResult.rows[0].id;

      const userResult = await client.query(
        `INSERT INTO users (uid, league_id, full_name, role, email)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (uid) DO UPDATE
        SET league_id = EXCLUDED.league_id, full_name = EXCLUDED.full_name, role = EXCLUDED.role
        WHERE users.league_id IS NULL
        RETURNING uid`,
        [
          authenticatedUid,
          newLeagueId,
          playerName,
          "admin",
          req.user.email || null,
        ],
      );

      if (userResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({ error: "User already belongs to a league" });
      }

      await client.query("COMMIT");
      res.status(201).json({
        message: "League registered successfully",
        league_id: newLeagueId,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Error registering league:", err.stack);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  router.post("/join", async (req, res) => {
    const { uid, leagueCode, playerName } = req.body;
    const authenticatedUid = req.user?.uid;
    if (!authenticatedUid || !leagueCode || !playerName) {
      return res.status(400).json({ error: "missing data in request" });
    }
    if (uid && uid !== authenticatedUid) {
      return res
        .status(403)
        .json({ error: "UID does not match authenticated user" });
    }
    try {
      await client.query("BEGIN");

      const leagueCheck = await client.query(
        `
      SELECT id, league_name FROM leagues WHERE join_code = $1
      `,
        [leagueCode],
      );

      if (leagueCheck.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "league code not found" });
      }
      const leagueId = leagueCheck.rows[0].id;

      const leaguejoin = await client.query(
        `
      INSERT INTO users  (uid, league_id, full_name, role, email)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (uid) DO UPDATE
      SET league_id = EXCLUDED.league_id, full_name = EXCLUDED.full_name, role = EXCLUDED.role
      WHERE users.league_id IS NULL
      RETURNING league_id;
      `,
        [
          authenticatedUid,
          leagueId,
          playerName,
          "player",
          req.user.email ?? null,
        ],
      );

      if (leaguejoin.rows.length === 0) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({ error: "User already belongs to a league" });
      }

      const leagueIdAfter = leaguejoin.rows[0].league_id;
      await client.query("COMMIT");
      res
        .status(201)
        .json({ message: "registered success", league_id: leagueIdAfter });
    } catch (e) {
      await client.query("ROLLBACK");
      console.error("error in joining league");
      res.status(500).json({ error: "server backend error" });
    }
  });

  router.post("/leagueCode", async (req, res) => {
    const { uid, leagueId } = req.body;
    console.log(req.body);
    if (!uid || !leagueId) {
      return res.status(400).json({ error: "missing data in request" });
    }
    try {
      await client.query("BEGIN");

      const leagueCheck = await client.query(
        `
      SELECT join_code FROM leagues WHERE id = $1
      `,
        [leagueId],
      );

      if (leagueCheck.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "league id not found" });
      }

      let leagueCode = leagueCheck.rows[0].join_code;

      await client.query("COMMIT");
      res
        .status(201)
        .json({ message: "league code success", league_code: leagueCode });
    } catch (e) {}
  });
  return router;
};

export default LeaguesRouter;
