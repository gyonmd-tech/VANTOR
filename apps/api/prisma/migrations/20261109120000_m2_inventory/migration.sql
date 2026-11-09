-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "inventory";

-- CreateTable
CREATE TABLE "inventory"."batches" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_no" VARCHAR(40) NOT NULL,
    "expiry_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_balances" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "qty_on_hand" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_reserved" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_movements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "qty_base" DECIMAL(18,4) NOT NULL,
    "unit_cost" DECIMAL(18,4) NOT NULL,
    "movement_type" VARCHAR(16) NOT NULL,
    "source_type" VARCHAR(24) NOT NULL,
    "source_id" UUID NOT NULL,
    "source_no" VARCHAR(48) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."product_costs" (
    "product_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "avg_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_costs_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "inventory"."location_locks" (
    "location_id" UUID NOT NULL,
    "count_id" UUID NOT NULL,
    "locked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_locks_pkey" PRIMARY KEY ("location_id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_transfers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "origin" VARCHAR(8) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "from_warehouse_id" UUID NOT NULL,
    "to_warehouse_id" UUID NOT NULL,
    "notes" VARCHAR(500),
    "receive_notes" VARCHAR(500),
    "variance_adj_id" UUID,
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "shipped_by" UUID,
    "received_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(6),
    "shipped_at" TIMESTAMPTZ(6),
    "received_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_transfer_lines" (
    "id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty_requested" DECIMAL(18,4) NOT NULL,
    "qty_approved" DECIMAL(18,4),
    "qty_shipped" DECIMAL(18,4),
    "qty_received" DECIMAL(18,4),
    "unit_cost" DECIMAL(18,4),
    "nearest_expiry" DATE,

    CONSTRAINT "stock_transfer_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_counts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "notes" VARCHAR(500),
    "adj_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "posted_at" TIMESTAMPTZ(6),

    CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_count_lines" (
    "id" UUID NOT NULL,
    "count_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "system_qty" DECIMAL(18,4) NOT NULL,
    "counted_qty" DECIMAL(18,4),
    "counted_by" UUID,
    "counted_at" TIMESTAMPTZ(6),

    CONSTRAINT "stock_count_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_adjustments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "reason" VARCHAR(16) NOT NULL,
    "source_type" VARCHAR(16) NOT NULL,
    "source_id" UUID,
    "status" VARCHAR(20) NOT NULL,
    "total_value" DECIMAL(18,2) NOT NULL,
    "notes" VARCHAR(500),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "posted_at" TIMESTAMPTZ(6),

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_adjustment_lines" (
    "id" UUID NOT NULL,
    "adjustment_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "qty_base" DECIMAL(18,4) NOT NULL,
    "unit_cost" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "stock_adjustment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."reorder_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "min_qty" DECIMAL(18,4) NOT NULL,
    "max_qty" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "reorder_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "batches_product_id_batch_no_key" ON "inventory"."batches"("product_id", "batch_no");

-- CreateIndex
CREATE INDEX "stock_balances_warehouse_id_product_id_idx" ON "inventory"."stock_balances"("warehouse_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_balances_company_id_qty_on_hand_idx" ON "inventory"."stock_balances"("company_id", "qty_on_hand");

-- CreateIndex
CREATE UNIQUE INDEX "stock_balances_product_id_location_id_batch_id_key" ON "inventory"."stock_balances"("product_id", "location_id", "batch_id");

-- CreateIndex
CREATE INDEX "stock_movements_product_id_warehouse_id_occurred_at_idx" ON "inventory"."stock_movements"("product_id", "warehouse_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_source_type_source_id_idx" ON "inventory"."stock_movements"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "stock_movements_company_id_occurred_at_idx" ON "inventory"."stock_movements"("company_id", "occurred_at");

-- CreateIndex
CREATE INDEX "location_locks_count_id_idx" ON "inventory"."location_locks"("count_id");

-- CreateIndex
CREATE INDEX "stock_transfers_company_id_status_created_at_idx" ON "inventory"."stock_transfers"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_company_id_doc_no_key" ON "inventory"."stock_transfers"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_lines_transfer_id_line_no_key" ON "inventory"."stock_transfer_lines"("transfer_id", "line_no");

-- CreateIndex
CREATE INDEX "stock_counts_company_id_status_created_at_idx" ON "inventory"."stock_counts"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_counts_company_id_doc_no_key" ON "inventory"."stock_counts"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "stock_count_lines_count_id_location_id_product_id_batch_id_key" ON "inventory"."stock_count_lines"("count_id", "location_id", "product_id", "batch_id");

-- CreateIndex
CREATE INDEX "stock_adjustments_company_id_status_created_at_idx" ON "inventory"."stock_adjustments"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_company_id_doc_no_key" ON "inventory"."stock_adjustments"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustment_lines_adjustment_id_line_no_key" ON "inventory"."stock_adjustment_lines"("adjustment_id", "line_no");

-- CreateIndex
CREATE INDEX "reorder_rules_warehouse_id_idx" ON "inventory"."reorder_rules"("warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "reorder_rules_product_id_warehouse_id_key" ON "inventory"."reorder_rules"("product_id", "warehouse_id");

-- AddForeignKey
ALTER TABLE "inventory"."stock_transfer_lines" ADD CONSTRAINT "stock_transfer_lines_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "inventory"."stock_transfers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_count_lines" ADD CONSTRAINT "stock_count_lines_count_id_fkey" FOREIGN KEY ("count_id") REFERENCES "inventory"."stock_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_adjustment_id_fkey" FOREIGN KEY ("adjustment_id") REFERENCES "inventory"."stock_adjustments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

