-- Vantor ERP — local/dev database bootstrap. Run as a PostgreSQL superuser.
-- Variables (psql -v): app_password, analytics_password
-- Idempotent: safe to run more than once.

SELECT format('CREATE ROLE app_rw LOGIN CREATEDB PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') \gexec
SELECT format('ALTER ROLE app_rw WITH LOGIN CREATEDB PASSWORD %L', :'app_password') \gexec

SELECT format('CREATE ROLE analytics_ro LOGIN PASSWORD %L', :'analytics_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_ro') \gexec
SELECT format('ALTER ROLE analytics_ro WITH LOGIN PASSWORD %L', :'analytics_password') \gexec

-- app_rw owns the databases in dev so Prisma Migrate can create schemas and a shadow DB.
SELECT 'CREATE DATABASE vantor OWNER app_rw ENCODING ''UTF8'' TEMPLATE template0'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'vantor') \gexec
SELECT 'CREATE DATABASE vantor_test OWNER app_rw ENCODING ''UTF8'' TEMPLATE template0'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'vantor_test') \gexec

\connect vantor
GRANT CONNECT ON DATABASE vantor TO analytics_ro;
-- analytics schema belongs to the data platform (dbt writes here; ADR-007).
CREATE SCHEMA IF NOT EXISTS analytics AUTHORIZATION analytics_ro;
-- Read-only access to module schemas created later by app_rw migrations.
ALTER DEFAULT PRIVILEGES FOR ROLE app_rw GRANT USAGE ON SCHEMAS TO analytics_ro;
ALTER DEFAULT PRIVILEGES FOR ROLE app_rw GRANT SELECT ON TABLES TO analytics_ro;
