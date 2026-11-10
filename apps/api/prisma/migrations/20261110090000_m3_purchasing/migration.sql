-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "purchasing";

-- AlterTable
ALTER TABLE "supplier_profiles" ADD COLUMN     "over_receipt_pct" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "purchasing"."purchase_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "notes" VARCHAR(500),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."purchase_request_lines" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "qty_ordered" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "note" VARCHAR(200),

    CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."purchase_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "order_date" DATE NOT NULL,
    "expected_date" DATE,
    "notes" VARCHAR(500),
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "prices_include_vat" BOOLEAN NOT NULL,
    "is_pkp" BOOLEAN NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "close_reason" VARCHAR(300),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."purchase_order_lines" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "bonus_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "price" DECIMAL(18,4) NOT NULL,
    "disc1" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "disc2" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "disc3" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "qty_received" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "bonus_received" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "pr_line_id" UUID,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."goods_receipts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "order_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "delivery_no" VARCHAR(60),
    "notes" VARCHAR(500),
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."goods_receipt_lines" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "order_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty_accepted" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_quarantine" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_rejected" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "bonus_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_price" DECIMAL(18,4) NOT NULL,
    "unit_cost_base" DECIMAL(18,4) NOT NULL,
    "batch_id" UUID,
    "batch_no" VARCHAR(40),
    "expiry_date" DATE,
    "location_id" UUID,
    "qty_returned" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_invoiced" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."purchase_returns" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "reason" VARCHAR(16) NOT NULL,
    "notes" VARCHAR(500),
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "posted_at" TIMESTAMPTZ(6),

    CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."purchase_return_lines" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "receipt_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "batch_id" UUID,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "purchase_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."supplier_invoices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_invoice_no" VARCHAR(60) NOT NULL,
    "tax_invoice_no" VARCHAR(40),
    "invoice_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "mismatch_count" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(500),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "supplier_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."supplier_invoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "receipt_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "po_net_price" DECIMAL(18,4) NOT NULL,
    "mismatch" VARCHAR(200),

    CONSTRAINT "supplier_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchase_requests_company_id_status_created_at_idx" ON "purchasing"."purchase_requests"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_company_id_doc_no_key" ON "purchasing"."purchase_requests"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_request_lines_request_id_line_no_key" ON "purchasing"."purchase_request_lines"("request_id", "line_no");

-- CreateIndex
CREATE INDEX "purchase_orders_company_id_status_created_at_idx" ON "purchasing"."purchase_orders"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "purchase_orders_supplier_id_idx" ON "purchasing"."purchase_orders"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_company_id_doc_no_key" ON "purchasing"."purchase_orders"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "purchase_order_lines_product_id_idx" ON "purchasing"."purchase_order_lines"("product_id");

-- CreateIndex
CREATE INDEX "purchase_order_lines_pr_line_id_idx" ON "purchasing"."purchase_order_lines"("pr_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_lines_order_id_line_no_key" ON "purchasing"."purchase_order_lines"("order_id", "line_no");

-- CreateIndex
CREATE INDEX "goods_receipts_order_id_idx" ON "purchasing"."goods_receipts"("order_id");

-- CreateIndex
CREATE INDEX "goods_receipts_company_id_supplier_id_received_at_idx" ON "purchasing"."goods_receipts"("company_id", "supplier_id", "received_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_company_id_doc_no_key" ON "purchasing"."goods_receipts"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_order_line_id_idx" ON "purchasing"."goods_receipt_lines"("order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_lines_receipt_id_line_no_key" ON "purchasing"."goods_receipt_lines"("receipt_id", "line_no");

-- CreateIndex
CREATE INDEX "purchase_returns_company_id_status_created_at_idx" ON "purchasing"."purchase_returns"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_returns_company_id_doc_no_key" ON "purchasing"."purchase_returns"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "purchase_return_lines_receipt_line_id_idx" ON "purchasing"."purchase_return_lines"("receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_return_lines_return_id_line_no_key" ON "purchasing"."purchase_return_lines"("return_id", "line_no");

-- CreateIndex
CREATE INDEX "supplier_invoices_company_id_status_due_date_idx" ON "purchasing"."supplier_invoices"("company_id", "status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoices_company_id_doc_no_key" ON "purchasing"."supplier_invoices"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoices_supplier_id_supplier_invoice_no_key" ON "purchasing"."supplier_invoices"("supplier_id", "supplier_invoice_no");

-- CreateIndex
CREATE INDEX "supplier_invoice_lines_receipt_line_id_idx" ON "purchasing"."supplier_invoice_lines"("receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoice_lines_invoice_id_line_no_key" ON "purchasing"."supplier_invoice_lines"("invoice_id", "line_no");

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchasing"."purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "purchasing"."purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "purchasing"."goods_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "purchasing"."purchase_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."supplier_invoice_lines" ADD CONSTRAINT "supplier_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "purchasing"."supplier_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

