import express from "express";
import { getUserLeagueData } from "../utils.js";

const UsersRouter = (client) => {
  const router = express.Router();

  router.post("/login", async (req, res) => {
    const uid = req.user?.uid;

    if (!uid) {
      return res.status(401).json({ error: "No authenticated user found" });
    }

    try {
      await client.query(
        `INSERT INTO users (uid, league_id, role, email)
         VALUES ($1, NULL, 'none', $2)
         ON CONFLICT (uid) DO NOTHING`,
        [uid, req.user.email ?? null],
      );

      const dbData = await getUserLeagueData(client, uid);
      return res.status(200).json({
        message: "Login successful",
        user: {
          uid,
          role: dbData.role,
          league_id: dbData.league_id,
          playerName: dbData.full_name ?? null,
          email: dbData.email ?? null,
          league_name: dbData.league_name ?? null,
        },
      });
    } catch (error) {
      if (error.code === "23505" && error.constraint === "league_ids_email_key") {
        return res.status(409).json({ error: "Email already associated with another user" });
      }
      console.error("Error in /users/login:", error);
      return res.status(500).json({ error: "Internal server error during login" });
    }
  });

  return router;
};

export default UsersRouter;