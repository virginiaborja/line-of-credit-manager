-- Schema for the Line of Credit Manager
-- Run once before starting the server:
--   mysql -u <user> -p < server/schema.sql

CREATE DATABASE IF NOT EXISTS line_of_credit_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE line_of_credit_db;

CREATE TABLE IF NOT EXISTS organizations (
  orgId        VARCHAR(32)  NOT NULL PRIMARY KEY,
  bankName     VARCHAR(255) NOT NULL,
  openedAt     DATE,
  -- bcrypt hash, 60 chars; VARCHAR(255) leaves room for future algorithms
  password     VARCHAR(255) NOT NULL,
  maxNegativeP DOUBLE       NOT NULL DEFAULT -10000,
  negRateX     DOUBLE       NOT NULL DEFAULT 0.12,
  posRateY     DOUBLE       NOT NULL DEFAULT 0.02,
  balance      DOUBLE       NOT NULL DEFAULT 0,
  lastTs       BIGINT       NOT NULL,
  latitude     DOUBLE       NULL,
  longitude    DOUBLE       NULL
);

-- Widen the password column if this database was created by an earlier
-- version of the project. CREATE TABLE IF NOT EXISTS above leaves an
-- existing table alone, and a bcrypt hash needs all 60 characters --
-- a narrower column makes every login fail. Safe to re-run.
ALTER TABLE organizations MODIFY password VARCHAR(255) NOT NULL;

CREATE TABLE IF NOT EXISTS ledger (
  id      INT AUTO_INCREMENT PRIMARY KEY,
  orgId   VARCHAR(32) NOT NULL,
  ts      BIGINT      NOT NULL,
  kind    ENUM('credit', 'debit', 'interest') NOT NULL,
  amount  DOUBLE      NOT NULL,
  note    VARCHAR(255),
  balance DOUBLE      NOT NULL,
  INDEX idx_ledger_org_ts (orgId, ts),
  CONSTRAINT fk_ledger_org FOREIGN KEY (orgId)
    REFERENCES organizations (orgId) ON DELETE CASCADE
);
