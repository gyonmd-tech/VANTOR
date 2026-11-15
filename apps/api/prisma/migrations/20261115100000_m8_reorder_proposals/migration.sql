-- CreateTable
CREATE TABLE "inventory"."reorder_proposals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "run_id" VARCHAR(48) NOT NULL,
    "product_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "current_min" DECIMAL(18,4),
    "current_max" DECIMAL(18,4),
    "proposed_min" DECIMAL(18,4) NOT NULL,
    "proposed_max" DECIMAL(18,4) NOT NULL,
    "daily_forecast" DECIMAL(18,4) NOT NULL,
    "lead_time_days" INTEGER NOT NULL,
    "abc" VARCHAR(1),
    "xyz" VARCHAR(1),
    "reason" VARCHAR(200) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "reorder_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reorder_proposals_company_id_status_idx" ON "inventory"."reorder_proposals"("company_id", "status");

-- CreateIndex
CREATE INDEX "reorder_proposals_product_id_warehouse_id_status_idx" ON "inventory"."reorder_proposals"("product_id", "warehouse_id", "status");


-- Manual (spec m8 D8)
ALTER TABLE "inventory"."reorder_proposals" ADD CONSTRAINT "reorder_proposals_status_chk" CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'SUPERSEDED'));
ALTER TABLE "inventory"."reorder_proposals" ADD CONSTRAINT "reorder_proposals_minmax_chk" CHECK (proposed_min >= 0 AND proposed_max >= proposed_min);
