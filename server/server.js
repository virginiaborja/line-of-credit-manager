// server.js 
// MySQL version for Line of Credit Manager

import "dotenv/config";
import express from "express";
import cors from "cors";
import mysql from "mysql2/promise";
import bcrypt from "bcrypt";

const app = express();
app.use(cors());
app.use(express.json());

const BCRYPT_ROUNDS = 12;

// =============== MySQL Connection ===============
// Credentials come from .env (see .env.example). Never hard-code them.
for (const key of ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"]) {
  if (process.env[key] === undefined) {
    console.error(`Missing ${key} in environment. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}

const db = await mysql.createConnection({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

console.log(`✅ Connected to MySQL Database: ${process.env.DB_NAME}`);

// =============== ROUTES ===============

// (1) Create new organization
app.post("/api/org", async (req, res) => {
  try {
    const { password } = req.body ?? {};
    if (typeof password !== "string" || password.length < 4) {
      return res
        .status(400)
        .json({ error: "A password of at least 4 characters is required." });
    }

    const orgId = "org_" + Math.random().toString(36).slice(2, 10);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const sql = `
      INSERT INTO organizations
      (orgId, bankName, openedAt, password, maxNegativeP, negRateX, posRateY, balance, lastTs)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    await db.execute(sql, [
      orgId,
      "Sample Bank",
      new Date().toISOString().split("T")[0],
      passwordHash,
      -10000.0,
      0.12,
      0.02,
      0.0,
      Date.now(),
    ]);
    console.log("✅ Organization created:", orgId);
    res.json({ orgId });
  } catch (err) {
    console.error("❌ Error creating org:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// (1b) Log in to an organization. The password is verified here, on the
// server, against the stored bcrypt hash -- the client never sees it.
app.post("/api/org/:orgId/login", async (req, res) => {
  try {
    const { orgId } = req.params;
    const { password } = req.body ?? {};
    if (typeof password !== "string") {
      return res.status(400).json({ error: "Password is required." });
    }

    const [rows] = await db.execute(
      "SELECT password FROM organizations WHERE orgId=?",
      [orgId]
    );

    // Same response for an unknown org and a wrong password, so this
    // endpoint can't be used to enumerate organization IDs.
    if (rows.length === 0) {
      return res.status(401).json({ error: "Invalid organization ID or password." });
    }

    const ok = await bcrypt.compare(password, rows[0].password);
    if (!ok) {
      return res.status(401).json({ error: "Invalid organization ID or password." });
    }

    res.json({ ok: true, orgId });
  } catch (err) {
    console.error("❌ Login error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// (1c) Change an organization's password (verifies the current one first)
app.post("/api/org/:orgId/password", async (req, res) => {
  try {
    const { orgId } = req.params;
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      return res
        .status(400)
        .json({ error: "currentPassword and newPassword are required." });
    }
    if (newPassword.length < 4) {
      return res
        .status(400)
        .json({ error: "New password must be at least 4 characters." });
    }

    const [rows] = await db.execute(
      "SELECT password FROM organizations WHERE orgId=?",
      [orgId]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    const ok = await bcrypt.compare(currentPassword, rows[0].password);
    if (!ok) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await db.execute("UPDATE organizations SET password=? WHERE orgId=?", [
      passwordHash,
      orgId,
    ]);

    res.json({ ok: true });
  } catch (err) {
    console.error("❌ Error changing password:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// (2) Sync (save) records
app.post("/api/org/:orgId/records", async (req, res) => {
  try {
    const { orgId } = req.params;
    const { meta, state, ledger } = req.body;

    // Update organization info
    const updateSql = `
      UPDATE organizations
      SET bankName=?, openedAt=?, maxNegativeP=?, negRateX=?, posRateY=?, balance=?, lastTs=?
      WHERE orgId=?
    `;
    await db.execute(updateSql, [
      meta.bankName,
      meta.openedAt,
      meta.maxNegativeP,
      meta.negRateX,
      meta.posRateY,
      state.balance,
      state.lastTs,
      orgId,
    ]);

    // Replace old ledger data
    await db.execute("DELETE FROM ledger WHERE orgId=?", [orgId]);

    for (const t of ledger) {
      await db.execute(
        `INSERT INTO ledger (orgId, ts, kind, amount, note, balance)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [orgId, t.ts, t.kind, t.amount, t.note, t.balance]
      );
    }

    console.log("✅ Synced records for:", orgId);
    res.json({ ok: true });
  } catch (err) {
    console.error("❌ Sync error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// (3) Retrieve existing organization
app.get("/api/org/:orgId", async (req, res) => {
  try {
    const orgId = req.params.orgId;
    const [orgRows] = await db.execute(
      "SELECT * FROM organizations WHERE orgId=?",
      [orgId]
    );
    if (orgRows.length === 0)
      return res.status(404).json({ error: "Organization not found" });

    const [ledgerRows] = await db.execute(
      "SELECT * FROM ledger WHERE orgId=? ORDER BY ts ASC",
      [orgId]
    );

    const org = orgRows[0];
    delete org.password; // never send the password hash to the client
    org.ledger = ledgerRows;
    res.json(org);
  } catch (err) {
    console.error("❌ Error retrieving org:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ---------- (NEW) Get all organizations ----------
app.get("/api/orgs", async (req, res) => {
  try {
    const [rows] = await db.execute(
      "SELECT orgId, bankName, balance, latitude, longitude FROM organizations"
    );
    res.json(rows);
  } catch (err) {
    console.error("❌ Error fetching org list:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ---------- (NEW) Update org coordinates ----------
app.post("/api/org/:orgId/location", async (req, res) => {
  try {
    const { orgId } = req.params;
    const { latitude, longitude } = req.body;

    await db.execute(
      "UPDATE organizations SET latitude=?, longitude=? WHERE orgId=?",
      [latitude, longitude, orgId]
    );

    res.json({ ok: true });
  } catch (err) {
    console.error("❌ Error updating coordinates:", err.message);
    res.status(500).json({ error: err.message });
  }
});


// =============== START SERVER ===============
const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () =>
  console.log(`🚀 Server running at http://localhost:${PORT}`)
);
