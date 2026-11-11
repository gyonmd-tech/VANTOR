-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "sales";

-- AlterTable
ALTER TABLE "accounting"."cash_accounts" ADD COLUMN     "owner_user_id" UUID;

-- AlterTable
ALTER TABLE "customer_profiles" ADD COLUMN     "salesman_id" UUID;

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "price_list_id" UUID,
    "product_id" UUID,
    "category_id" UUID,
    "buy_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "buy_uom" VARCHAR(8),
    "free_product_id" UUID,
    "free_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "free_uom" VARCHAR(8),
    "discount_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."sales_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "customer_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "salesman_id" UUID,
    "price_list_id" UUID NOT NULL,
    "order_date" DATE NOT NULL,
    "delivery_date" DATE,
    "status" VARCHAR(20) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "prices_include_vat" BOOLEAN NOT NULL DEFAULT false,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "approval_reasons" JSONB,
    "notes" VARCHAR(500),
    "close_reason" VARCHAR(300),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(6),

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."sales_order_lines" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "list_price" DECIMAL(18,2) NOT NULL,
    "promo_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "disc_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "promotion_id" UUID,
    "is_bonus" BOOLEAN NOT NULL DEFAULT false,
    "qty_shipped" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_accepted" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."so_reservations" (
    "id" UUID NOT NULL,
    "order_line_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "qty_base" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "so_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."deliveries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "order_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "delivery_date" DATE NOT NULL,
    "departed_at" TIMESTAMPTZ(6),
    "received_at" TIMESTAMPTZ(6),
    "receiver_name" VARCHAR(100),
    "notes" VARCHAR(500),
    "invoice_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."delivery_lines" (
    "id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "order_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "qty_accepted" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_rejected" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "picks" JSONB,
    "unit_cost_base" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "delivery_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."sales_invoices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "customer_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "salesman_id" UUID,
    "invoice_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."sales_invoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "order_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "is_bonus" BOOLEAN NOT NULL DEFAULT false,
    "unit_cost_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_returned" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "sales_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."ar_items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "source_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "doc_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(8) NOT NULL DEFAULT 'OPEN',
    "branch_id" UUID,
    "salesman_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ar_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."customer_receipts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "customer_id" UUID NOT NULL,
    "method" VARCHAR(10) NOT NULL,
    "collector_id" UUID,
    "cash_account_id" UUID NOT NULL,
    "receipt_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reference" VARCHAR(60),
    "giro_no" VARCHAR(40),
    "giro_bank" VARCHAR(60),
    "giro_due_date" DATE,
    "giro_cleared_at" TIMESTAMPTZ(6),
    "deposit_id" UUID,
    "journal_id" UUID,
    "notes" VARCHAR(500),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."receipt_allocations" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "ar_item_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "receipt_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."salesman_deposits" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "salesman_id" UUID NOT NULL,
    "cash_account_id" UUID NOT NULL,
    "deposit_date" DATE NOT NULL,
    "expected_cash" DECIMAL(18,2) NOT NULL,
    "received_cash" DECIMAL(18,2) NOT NULL,
    "giro_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "shortage" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reason" VARCHAR(300),
    "journal_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salesman_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."sales_returns" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "customer_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "reason" VARCHAR(16) NOT NULL,
    "notes" VARCHAR(500),
    "subtotal" DECIMAL(18,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_at" TIMESTAMPTZ(6),
    "received_by" UUID,

    CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales"."sales_return_lines" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "invoice_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "unit_cost_base" DECIMAL(18,4) NOT NULL,
    "qty_good" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_damaged" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "sales_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promotions_company_id_is_active_valid_from_valid_to_idx" ON "promotions"("company_id", "is_active", "valid_from", "valid_to");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_company_id_code_key" ON "promotions"("company_id", "code");

-- CreateIndex
CREATE INDEX "sales_orders_company_id_status_order_date_idx" ON "sales"."sales_orders"("company_id", "status", "order_date" DESC);

-- CreateIndex
CREATE INDEX "sales_orders_customer_id_status_idx" ON "sales"."sales_orders"("customer_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_company_id_doc_no_key" ON "sales"."sales_orders"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "sales_order_lines_order_id_line_no_key" ON "sales"."sales_order_lines"("order_id", "line_no");

-- CreateIndex
CREATE INDEX "so_reservations_order_line_id_idx" ON "sales"."so_reservations"("order_line_id");

-- CreateIndex
CREATE INDEX "deliveries_order_id_idx" ON "sales"."deliveries"("order_id");

-- CreateIndex
CREATE INDEX "deliveries_company_id_status_delivery_date_idx" ON "sales"."deliveries"("company_id", "status", "delivery_date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_company_id_doc_no_key" ON "sales"."deliveries"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "delivery_lines_order_line_id_idx" ON "sales"."delivery_lines"("order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_lines_delivery_id_line_no_key" ON "sales"."delivery_lines"("delivery_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_delivery_id_key" ON "sales"."sales_invoices"("delivery_id");

-- CreateIndex
CREATE INDEX "sales_invoices_company_id_customer_id_invoice_date_idx" ON "sales"."sales_invoices"("company_id", "customer_id", "invoice_date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_company_id_doc_no_key" ON "sales"."sales_invoices"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_lines_invoice_id_line_no_key" ON "sales"."sales_invoice_lines"("invoice_id", "line_no");

-- CreateIndex
CREATE INDEX "ar_items_company_id_status_due_date_idx" ON "sales"."ar_items"("company_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "ar_items_customer_id_status_idx" ON "sales"."ar_items"("customer_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ar_items_kind_source_id_key" ON "sales"."ar_items"("kind", "source_id");

-- CreateIndex
CREATE INDEX "customer_receipts_company_id_receipt_date_idx" ON "sales"."customer_receipts"("company_id", "receipt_date" DESC);

-- CreateIndex
CREATE INDEX "customer_receipts_collector_id_deposit_id_idx" ON "sales"."customer_receipts"("collector_id", "deposit_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_receipts_company_id_doc_no_key" ON "sales"."customer_receipts"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "receipt_allocations_ar_item_id_idx" ON "sales"."receipt_allocations"("ar_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_allocations_receipt_id_ar_item_id_key" ON "sales"."receipt_allocations"("receipt_id", "ar_item_id");

-- CreateIndex
CREATE INDEX "salesman_deposits_salesman_id_deposit_date_idx" ON "sales"."salesman_deposits"("salesman_id", "deposit_date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "salesman_deposits_company_id_doc_no_key" ON "sales"."salesman_deposits"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "sales_returns_company_id_status_created_at_idx" ON "sales"."sales_returns"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "sales_returns_company_id_doc_no_key" ON "sales"."sales_returns"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "sales_return_lines_invoice_line_id_idx" ON "sales"."sales_return_lines"("invoice_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_return_lines_return_id_line_no_key" ON "sales"."sales_return_lines"("return_id", "line_no");

-- AddForeignKey
ALTER TABLE "sales"."sales_order_lines" ADD CONSTRAINT "sales_order_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "sales"."sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales"."so_reservations" ADD CONSTRAINT "so_reservations_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "sales"."sales_order_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales"."delivery_lines" ADD CONSTRAINT "delivery_lines_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "sales"."deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales"."sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sales"."sales_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales"."receipt_allocations" ADD CONSTRAINT "receipt_allocations_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "sales"."customer_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales"."sales_return_lines" ADD CONSTRAINT "sales_return_lines_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "sales"."sales_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ADR-019: reserved stock never exceeds what is on hand.
ALTER TABLE inventory.stock_balances ADD CONSTRAINT stock_balances_reserved_range
  CHECK (qty_reserved >= 0 AND qty_reserved <= GREATEST(qty_on_hand, 0));
