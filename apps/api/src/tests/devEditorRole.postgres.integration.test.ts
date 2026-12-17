import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../config/env";
import { closePool, getPool } from "../db/pool";

/**
 * db/dev/editor-role.sql gives teammates a local login that can add and edit rows but
 * cannot delete them, change tables, or touch the migration tracker. Run with RUN_PG_TESTS=1.
 */
const runPgTests = process.env.RUN_PG_TESTS === "1";
const sqlFile = path.join(env.repoRoot, "db", "dev", "editor-role.sql");

function editorUrl(): string {
  const url = new URL(env.databaseUrl);
  url.username = "ai_mentor_editor";
  url.password = "editor_demo";
  return url.toString();
}

describe.skipIf(!runPgTests)("dev editor role", () => {
  let editor: Client;
  const email = `editor-test-${randomUUID()}@example.com`;

  beforeAll(async () => {
    const sql = fs.readFileSync(sqlFile, "utf8");
    await getPool().query(sql);
    await getPool().query(sql); // a second run must not fail (it runs on every docker compose up)
    editor = new Client({ connectionString: editorUrl() });
    await editor.connect();
  });

  afterAll(async () => {
    await editor?.end();
    await getPool().query("DELETE FROM users WHERE email = $1", [email]);
    await closePool();
  });

  it("can read, add and edit rows", async () => {
    await expect(editor.query("SELECT count(*) FROM roles")).resolves.toBeDefined();
    await editor.query(
      "INSERT INTO users (email, login_provider, password_hash) VALUES ($1, 'email', 'x')",
      [email],
    );
    const res = await editor.query("UPDATE users SET password_hash = 'y' WHERE email = $1", [email]);
    expect(res.rowCount).toBe(1);
  });

  it("cannot delete rows", async () => {
    await expect(editor.query("DELETE FROM users WHERE email = $1", [email])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("cannot change or drop tables", async () => {
    await expect(editor.query("DROP TABLE users")).rejects.toThrow(/must be owner|permission denied/);
    await expect(editor.query("ALTER TABLE users ADD COLUMN x int")).rejects.toThrow(
      /must be owner|permission denied/,
    );
    await expect(editor.query("CREATE TABLE editor_made (id int)")).rejects.toThrow(/permission denied/);
  });

  it("cannot touch the migration tracker", async () => {
    await expect(
      editor.query("INSERT INTO schema_migrations (migration_name) VALUES ('999_fake.sql')"),
    ).rejects.toThrow(/permission denied/);
  });
});
