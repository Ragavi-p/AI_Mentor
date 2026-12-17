-- LOCAL DEVELOPMENT ONLY. Run by the "dev-editor" service on every `docker compose up`.
-- Never run this on staging or production: the password below is public in the repo.
--
-- Shared teammate login for a local database:
--   user ai_mentor_editor / password editor_demo
--   postgres://ai_mentor_editor:editor_demo@localhost:5432/ai_mentor
-- It can read, add and edit rows. It cannot delete rows, change or drop tables,
-- or touch the migration tracker. Schema changes go through migrations (ask Sanjay).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_mentor_editor') THEN
    CREATE ROLE ai_mentor_editor LOGIN PASSWORD 'editor_demo';
  END IF;
END
$$;

GRANT CONNECT ON DATABASE ai_mentor TO ai_mentor_editor;
GRANT USAGE ON SCHEMA public TO ai_mentor_editor;
REVOKE CREATE ON SCHEMA public FROM ai_mentor_editor;

-- Tables made so far, plus their id sequences (needed to add rows).
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO ai_mentor_editor;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ai_mentor_editor;
REVOKE INSERT, UPDATE ON schema_migrations FROM ai_mentor_editor;

-- Tables later migrations make get the same rights (this file also re-runs on every start).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO ai_mentor_editor;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ai_mentor_editor;
