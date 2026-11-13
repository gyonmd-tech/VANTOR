-- AlterTable
ALTER TABLE "pos"."cash_movements" ADD COLUMN     "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "offline" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pack_id" UUID;

-- AlterTable
ALTER TABLE "pos"."drawer_sessions" ADD COLUMN     "offline" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "pos"."returns" ADD COLUMN     "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "offline" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pack_id" UUID;

-- AlterTable
ALTER TABLE "pos"."sales" ADD COLUMN     "offline" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pack_id" UUID;

-- AlterTable
ALTER TABLE "pos"."terminal_days" ADD COLUMN     "offline" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "pos"."terminals" ADD COLUMN     "last_sync_at" TIMESTAMPTZ(6),
ADD COLUMN     "queue_reported" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "pos"."price_snapshots" (
    "hash" VARCHAR(64) NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "price_list_id" UUID NOT NULL,
    "content" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_snapshots_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "pos"."offline_packs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "keys" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "offline_packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."number_ranges" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "prefix" VARCHAR(32) NOT NULL,
    "start_no" INTEGER NOT NULL,
    "end_no" INTEGER NOT NULL,
    "last_used" INTEGER,
    "status" VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "number_ranges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."sync_issues" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "cashier_id" UUID,
    "kind" VARCHAR(20) NOT NULL,
    "client_id" UUID NOT NULL,
    "entity_type" VARCHAR(20),
    "entity_id" UUID,
    "doc_no" VARCHAR(48),
    "terminal_value" VARCHAR(60),
    "server_value" VARCHAR(60),
    "detail" JSONB,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "note" VARCHAR(300),
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "offline_packs_terminal_id_created_at_idx" ON "pos"."offline_packs"("terminal_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "number_ranges_terminal_id_start_no_key" ON "pos"."number_ranges"("terminal_id", "start_no");

-- CreateIndex
CREATE INDEX "sync_issues_company_id_branch_id_status_idx" ON "pos"."sync_issues"("company_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sync_issues_kind_client_id_key" ON "pos"."sync_issues"("kind", "client_id");


-- ── Manual (M7b, ADR-028) ──
-- A cashier may hold an offline session on one terminal while opening another online elsewhere:
-- the clash is flagged (SESSION_CLASH), not refused, so the one-per-cashier rule skips offline sessions.
DROP INDEX "pos"."drawer_sessions_one_open_per_cashier";
CREATE UNIQUE INDEX "drawer_sessions_one_open_per_cashier" ON "pos"."drawer_sessions" ("cashier_id") WHERE "status" = 'OPEN' AND NOT "offline";
-- At most one active block per terminal; blocks never overlap for a terminal.
CREATE UNIQUE INDEX "number_ranges_one_active" ON "pos"."number_ranges" ("terminal_id") WHERE "status" = 'ACTIVE';
ALTER TABLE "pos"."number_ranges" ADD CONSTRAINT "number_ranges_bounds" CHECK ("start_no" > 0 AND "end_no" >= "start_no" AND ("last_used" IS NULL OR "last_used" BETWEEN "start_no" - 1 AND "end_no"));
ALTER TABLE "pos"."sync_issues" ADD CONSTRAINT "sync_issues_status" CHECK ("status" IN ('OPEN', 'RESOLVED'));
ALTER TABLE "pos"."sync_issues" ADD CONSTRAINT "sync_issues_kind" CHECK ("kind" IN ('PRICE_DIFF', 'PIN_INVALID', 'SESSION_CLASH', 'RETURN_EXCEEDS', 'NUMBER_OUT_OF_RANGE', 'PACK_EXPIRED', 'REJECTED'));
