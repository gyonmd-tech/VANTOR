-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "distribution";

-- AlterTable
ALTER TABLE "accounting"."cash_accounts" ADD COLUMN     "owner_employee_id" UUID;

-- AlterTable
ALTER TABLE "customer_profiles" ADD COLUMN     "cod" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "weight_kg" DECIMAL(10,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "purchasing"."purchase_orders" ADD COLUMN     "pickup_by_fleet" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sales"."customer_receipts" ADD COLUMN     "collector_employee_id" UUID;

-- AlterTable
ALTER TABLE "sales"."deliveries" ADD COLUMN     "pick_list_id" UUID,
ADD COLUMN     "picked_at" TIMESTAMPTZ(6),
ADD COLUMN     "rtw_pending" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "trip_id" UUID;

-- AlterTable
ALTER TABLE "sales"."so_reservations" ADD COLUMN     "delivery_line_id" UUID;

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "plate_no" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "branch_id" UUID NOT NULL,
    "capacity_cartons" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "capacity_kg" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(32),
    "position" VARCHAR(16) NOT NULL,
    "branch_id" UUID NOT NULL,
    "user_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."pick_lists" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "notes" VARCHAR(500),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "picked_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "pick_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."pick_list_lines" (
    "id" UUID NOT NULL,
    "pick_list_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "delivery_id" UUID NOT NULL,
    "delivery_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "qty_base" DECIMAL(18,4) NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "picked_qty_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "short_qty_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "replaced_from" JSONB,
    "reason" VARCHAR(200),
    "picked_by" UUID,
    "picked_at" TIMESTAMPTZ(6),

    CONSTRAINT "pick_list_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."trips" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "branch_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "driver_id" UUID NOT NULL,
    "helper_id" UUID,
    "trip_date" DATE NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "cash_advance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "advance_account_id" UUID,
    "driver_cash_account_id" UUID,
    "km_start" INTEGER,
    "km_end" INTEGER,
    "notes" VARCHAR(500),
    "departed_at" TIMESTAMPTZ(6),
    "returned_at" TIMESTAMPTZ(6),
    "settled_at" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."trip_stops" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "doc_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "partner_id" UUID,
    "partner_name" VARCHAR(150) NOT NULL,
    "address" VARCHAR(300),
    "phone" VARCHAR(32),
    "status" VARCHAR(10) NOT NULL,
    "reason" VARCHAR(300),
    "receiver_name" VARCHAR(100),
    "picked_up" JSONB,
    "confirmed_via" VARCHAR(12),
    "confirmed_by" UUID,
    "confirmed_at" TIMESTAMPTZ(6),
    "occurred_at" TIMESTAMPTZ(6),
    "gps_lat" DECIMAL(9,6),
    "gps_lng" DECIMAL(9,6),
    "gps_accuracy" INTEGER,
    "invoice_id" UUID,

    CONSTRAINT "trip_stops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."trip_collections" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "stop_id" UUID,
    "receipt_id" UUID NOT NULL,
    "receipt_no" VARCHAR(48) NOT NULL,
    "customer_id" UUID NOT NULL,
    "method" VARCHAR(10) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "is_cod" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."trip_expenses" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "notes" VARCHAR(300),
    "status" VARCHAR(20) NOT NULL,
    "attachment_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."trip_settlements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "settle_date" DATE NOT NULL,
    "cash_advance" DECIMAL(18,2) NOT NULL,
    "expense_approved" DECIMAL(18,2) NOT NULL,
    "expense_rejected" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cash_collected" DECIMAL(18,2) NOT NULL,
    "giro_collected" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "expected_deposit" DECIMAL(18,2) NOT NULL,
    "actual_deposit" DECIMAL(18,2) NOT NULL,
    "difference" DECIMAL(18,2) NOT NULL,
    "reason" VARCHAR(300),
    "cash_account_id" UUID NOT NULL,
    "journal_id" UUID,
    "settled_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."attachments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "stop_id" UUID,
    "expense_id" UUID,
    "kind" VARCHAR(10) NOT NULL,
    "mime" VARCHAR(32) NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distribution"."offline_ops" (
    "client_op_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "payload" JSONB NOT NULL,
    "result" JSONB,
    "error" VARCHAR(300),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,

    CONSTRAINT "offline_ops_pkey" PRIMARY KEY ("client_op_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_company_id_code_key" ON "vehicles"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_user_id_key" ON "employees"("user_id");

-- CreateIndex
CREATE INDEX "employees_company_id_position_is_active_idx" ON "employees"("company_id", "position", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_code_key" ON "employees"("company_id", "code");

-- CreateIndex
CREATE INDEX "pick_lists_company_id_status_created_at_idx" ON "distribution"."pick_lists"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "pick_lists_company_id_doc_no_key" ON "distribution"."pick_lists"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "pick_list_lines_delivery_id_idx" ON "distribution"."pick_list_lines"("delivery_id");

-- CreateIndex
CREATE UNIQUE INDEX "pick_list_lines_pick_list_id_line_no_key" ON "distribution"."pick_list_lines"("pick_list_id", "line_no");

-- CreateIndex
CREATE INDEX "trips_company_id_status_trip_date_idx" ON "distribution"."trips"("company_id", "status", "trip_date" DESC);

-- CreateIndex
CREATE INDEX "trips_driver_id_trip_date_idx" ON "distribution"."trips"("driver_id", "trip_date");

-- CreateIndex
CREATE UNIQUE INDEX "trips_company_id_doc_no_key" ON "distribution"."trips"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "trip_stops_trip_id_seq_idx" ON "distribution"."trip_stops"("trip_id", "seq");

-- CreateIndex
CREATE INDEX "trip_stops_kind_doc_id_idx" ON "distribution"."trip_stops"("kind", "doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_stops_trip_id_kind_doc_id_key" ON "distribution"."trip_stops"("trip_id", "kind", "doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_collections_receipt_id_key" ON "distribution"."trip_collections"("receipt_id");

-- CreateIndex
CREATE INDEX "trip_collections_trip_id_idx" ON "distribution"."trip_collections"("trip_id");

-- CreateIndex
CREATE INDEX "trip_expenses_trip_id_idx" ON "distribution"."trip_expenses"("trip_id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_settlements_trip_id_key" ON "distribution"."trip_settlements"("trip_id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_settlements_company_id_doc_no_key" ON "distribution"."trip_settlements"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "attachments_trip_id_idx" ON "distribution"."attachments"("trip_id");

-- CreateIndex
CREATE INDEX "attachments_stop_id_idx" ON "distribution"."attachments"("stop_id");

-- CreateIndex
CREATE INDEX "offline_ops_company_id_status_received_at_idx" ON "distribution"."offline_ops"("company_id", "status", "received_at" DESC);

-- CreateIndex
CREATE INDEX "offline_ops_trip_id_idx" ON "distribution"."offline_ops"("trip_id");

-- CreateIndex
CREATE INDEX "so_reservations_delivery_line_id_idx" ON "sales"."so_reservations"("delivery_line_id");

-- AddForeignKey
ALTER TABLE "distribution"."pick_list_lines" ADD CONSTRAINT "pick_list_lines_pick_list_id_fkey" FOREIGN KEY ("pick_list_id") REFERENCES "distribution"."pick_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "distribution"."trip_stops" ADD CONSTRAINT "trip_stops_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "distribution"."trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "distribution"."trip_expenses" ADD CONSTRAINT "trip_expenses_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "distribution"."trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- ADR-024: a receipt is collected by a salesman (user) or a driver (employee), never both.
ALTER TABLE sales.customer_receipts ADD CONSTRAINT customer_receipts_one_collector
  CHECK (collector_id IS NULL OR collector_employee_id IS NULL);

-- M6 value ranges and status sets.
ALTER TABLE distribution.trips ADD CONSTRAINT trips_cash_advance_range CHECK (cash_advance >= 0);
ALTER TABLE distribution.trips ADD CONSTRAINT trips_status_set CHECK (status IN ('PLANNED', 'DEPARTED', 'RETURNED', 'SETTLED', 'CANCELLED'));
ALTER TABLE distribution.trip_stops ADD CONSTRAINT trip_stops_kind_set CHECK (kind IN ('DELIVERY', 'TRANSFER', 'RETURN_PICKUP', 'PO_PICKUP'));
ALTER TABLE distribution.trip_stops ADD CONSTRAINT trip_stops_status_set CHECK (status IN ('PENDING', 'DONE', 'PARTIAL', 'REJECTED', 'FAILED'));
ALTER TABLE distribution.trip_expenses ADD CONSTRAINT trip_expenses_amount_positive CHECK (amount > 0);
ALTER TABLE distribution.pick_list_lines ADD CONSTRAINT pick_list_lines_qty_range
  CHECK (qty_base > 0 AND picked_qty_base >= 0 AND short_qty_base >= 0 AND picked_qty_base + short_qty_base <= qty_base);
ALTER TABLE distribution.offline_ops ADD CONSTRAINT offline_ops_status_set CHECK (status IN ('APPLIED', 'CONFLICT'));
ALTER TABLE distribution.attachments ADD CONSTRAINT attachments_size_range CHECK (size > 0 AND size <= 450000);
