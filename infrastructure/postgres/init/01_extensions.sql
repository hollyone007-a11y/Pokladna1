-- =============================================================================
-- 01_extensions.sql — Run once on first container start
-- =============================================================================

-- Cryptographic functions (used for token hashing at DB layer)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- UUID generation (cuid() used at app layer, but uuid useful for migrations)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Full-text search dictionaries
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Query performance stats
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- =============================================================================
-- Immutable audit log enforcement
-- Prevent UPDATE and DELETE on the logs table.
-- =============================================================================
CREATE OR REPLACE FUNCTION prevent_log_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'logs table is append-only. UPDATE and DELETE are not allowed.';
END;
$$;

-- Trigger is created after Prisma migration runs and the table exists.
-- Run manually or via a migration:
-- CREATE TRIGGER enforce_log_immutability
--   BEFORE UPDATE OR DELETE ON logs
--   FOR EACH ROW EXECUTE FUNCTION prevent_log_mutation();
