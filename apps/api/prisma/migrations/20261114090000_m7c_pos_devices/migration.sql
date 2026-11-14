-- AlterTable
ALTER TABLE "products" ADD COLUMN     "sold_by_weight" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "pos"."return_lines" ALTER COLUMN "sale_line_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "pos"."returns" ADD COLUMN     "no_receipt" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "sale_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "pos"."sale_lines" ADD COLUMN     "weight_source" VARCHAR(8);

-- CreateTable
CREATE TABLE "pos"."voids" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "cashier_id" UUID NOT NULL,
    "sale_id" UUID,
    "kind" VARCHAR(6) NOT NULL,
    "product_id" UUID,
    "uom_code" VARCHAR(8),
    "qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "lines" INTEGER NOT NULL DEFAULT 1,
    "offline" BOOLEAN NOT NULL DEFAULT false,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."display_pairings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "code_hash" VARCHAR(128) NOT NULL,
    "code_expires" TIMESTAMPTZ(6) NOT NULL,
    "token_hash" VARCHAR(128),
    "paired_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "display_pairings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."drawer_events" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "session_id" UUID,
    "cashier_id" UUID NOT NULL,
    "reason" VARCHAR(10) NOT NULL,
    "ref" VARCHAR(48),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "drawer_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "voids_client_id_key" ON "pos"."voids"("client_id");

-- CreateIndex
CREATE INDEX "voids_session_id_idx" ON "pos"."voids"("session_id");

-- CreateIndex
CREATE INDEX "voids_company_id_branch_id_occurred_at_idx" ON "pos"."voids"("company_id", "branch_id", "occurred_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "display_pairings_token_hash_key" ON "pos"."display_pairings"("token_hash");

-- CreateIndex
CREATE INDEX "display_pairings_terminal_id_idx" ON "pos"."display_pairings"("terminal_id");

-- CreateIndex
CREATE INDEX "drawer_events_terminal_id_occurred_at_idx" ON "pos"."drawer_events"("terminal_id", "occurred_at" DESC);


-- ── Manual (M7c, ADR-029) ──
ALTER TABLE "pos"."voids" ADD CONSTRAINT "voids_kind_chk" CHECK ("kind" IN ('LINE', 'QTY', 'CART') AND "qty" >= 0 AND "amount" >= 0 AND "lines" >= 0);
ALTER TABLE "pos"."drawer_events" ADD CONSTRAINT "drawer_events_reason_chk" CHECK ("reason" IN ('SALE', 'CASH_MOVE', 'RETURN', 'TEST'));
ALTER TABLE "pos"."sale_lines" ADD CONSTRAINT "sale_lines_weight_source_chk" CHECK ("weight_source" IS NULL OR "weight_source" IN ('SCALE', 'MANUAL', 'BARCODE'));
-- A return without a receipt has no sale (POS-R27); one with a receipt always has it.
ALTER TABLE "pos"."returns" ADD CONSTRAINT "returns_no_receipt_chk" CHECK ("no_receipt" = ("sale_id" IS NULL));
