-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "pos";

-- AlterTable
ALTER TABLE "user_profiles" ADD COLUMN     "pin_failed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pin_hash" VARCHAR(200),
ADD COLUMN     "pin_locked_until" TIMESTAMPTZ(6),
ADD COLUMN     "pin_set_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "pos"."terminals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "branch_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "receipt_width" INTEGER NOT NULL DEFAULT 80,
    "device_profile" JSONB,
    "activation_code_hash" VARCHAR(200),
    "activation_expires_at" TIMESTAMPTZ(6),
    "device_token_hash" VARCHAR(128),
    "activated_at" TIMESTAMPTZ(6),
    "last_seen_at" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "terminals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."payment_providers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "method" VARCHAR(12) NOT NULL,
    "mdr_pct" DECIMAL(6,4) NOT NULL DEFAULT 0,
    "bank_cash_account_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."terminal_days" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "opened_by" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "z_report" JSONB,

    CONSTRAINT "terminal_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."drawer_sessions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "terminal_id" UUID NOT NULL,
    "day_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "cashier_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "opening_float" DECIMAL(18,2) NOT NULL,
    "opening_count" JSONB,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),
    "closing_count" JSONB,
    "counted_cash" DECIMAL(18,2),
    "expected_cash" DECIMAL(18,2),
    "variance" DECIMAL(18,2),
    "variance_note" VARCHAR(300),
    "needs_verify" BOOLEAN NOT NULL DEFAULT false,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "summary" JSONB,
    "journal_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "drawer_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."sales" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "terminal_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "cashier_id" UUID NOT NULL,
    "customer_id" UUID,
    "price_list_id" UUID NOT NULL,
    "sale_date" DATE NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "prices_include_vat" BOOLEAN NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL,
    "discount_amount" DECIMAL(18,2) NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "paid_amount" DECIMAL(18,2) NOT NULL,
    "change_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "returned_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit_journal_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."sale_lines" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "list_price" DECIMAL(18,2) NOT NULL,
    "promo_pct" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "disc_pct" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "promotion_id" UUID,
    "is_bonus" BOOLEAN NOT NULL DEFAULT false,
    "override_id" UUID,
    "unit_cost_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_returned" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."sale_payments" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "method" VARCHAR(12) NOT NULL,
    "provider_id" UUID,
    "reference" VARCHAR(60),
    "amount" DECIMAL(18,2) NOT NULL,
    "voucher_id" UUID,
    "settlement_id" UUID,

    CONSTRAINT "sale_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."returns" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "terminal_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "cashier_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "customer_id" UUID,
    "exchange_sale_id" UUID,
    "return_date" DATE NOT NULL,
    "refund_method" VARCHAR(12) NOT NULL,
    "refund_provider_id" UUID,
    "refund_reference" VARCHAR(60),
    "subtotal" DECIMAL(18,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "refund_amount" DECIMAL(18,2) NOT NULL,
    "cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "voucher_id" UUID,
    "override_id" UUID,
    "reason" VARCHAR(300) NOT NULL,
    "settlement_id" UUID,
    "credit_journal_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."return_lines" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "net_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "condition" VARCHAR(8) NOT NULL,
    "unit_cost_base" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."vouchers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "branch_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "balance" DECIMAL(18,2) NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "source_id" UUID NOT NULL,
    "expires_on" DATE NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."voucher_uses" (
    "id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voucher_uses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."cash_movements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "category" VARCHAR(16),
    "amount" DECIMAL(18,2) NOT NULL,
    "notes" VARCHAR(300),
    "attachment_id" UUID,
    "override_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."attachments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "mime" VARCHAR(32) NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."overrides" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "cashier_id" UUID NOT NULL,
    "approver_id" UUID NOT NULL,
    "value" VARCHAR(40),
    "context" VARCHAR(200),
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "used_for" UUID,
    "offline" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."store_deposits" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "branch_id" UUID NOT NULL,
    "store_cash_account_id" UUID NOT NULL,
    "bank_cash_account_id" UUID NOT NULL,
    "deposit_date" DATE NOT NULL,
    "amount_taken" DECIMAL(18,2) NOT NULL,
    "amount_received" DECIMAL(18,2) NOT NULL,
    "difference" DECIMAL(18,2) NOT NULL,
    "reference" VARCHAR(60),
    "reason" VARCHAR(300),
    "journal_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos"."provider_settlements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "provider_id" UUID NOT NULL,
    "bank_cash_account_id" UUID NOT NULL,
    "settle_date" DATE NOT NULL,
    "date_from" DATE NOT NULL,
    "date_to" DATE NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL,
    "mdr_amount" DECIMAL(18,2) NOT NULL,
    "expected_net" DECIMAL(18,2) NOT NULL,
    "received_amount" DECIMAL(18,2) NOT NULL,
    "difference" DECIMAL(18,2) NOT NULL,
    "reason" VARCHAR(300),
    "journal_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "terminals_branch_id_idx" ON "pos"."terminals"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "terminals_company_id_code_key" ON "pos"."terminals"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "payment_providers_company_id_code_key" ON "pos"."payment_providers"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "terminal_days_client_id_key" ON "pos"."terminal_days"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "terminal_days_terminal_id_business_date_key" ON "pos"."terminal_days"("terminal_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "drawer_sessions_client_id_key" ON "pos"."drawer_sessions"("client_id");

-- CreateIndex
CREATE INDEX "drawer_sessions_terminal_id_status_idx" ON "pos"."drawer_sessions"("terminal_id", "status");

-- CreateIndex
CREATE INDEX "drawer_sessions_cashier_id_status_idx" ON "pos"."drawer_sessions"("cashier_id", "status");

-- CreateIndex
CREATE INDEX "drawer_sessions_day_id_idx" ON "pos"."drawer_sessions"("day_id");

-- CreateIndex
CREATE UNIQUE INDEX "drawer_sessions_company_id_doc_no_key" ON "pos"."drawer_sessions"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "sales_client_id_key" ON "pos"."sales"("client_id");

-- CreateIndex
CREATE INDEX "sales_session_id_idx" ON "pos"."sales"("session_id");

-- CreateIndex
CREATE INDEX "sales_company_id_branch_id_sale_date_idx" ON "pos"."sales"("company_id", "branch_id", "sale_date" DESC);

-- CreateIndex
CREATE INDEX "sales_customer_id_idx" ON "pos"."sales"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_company_id_doc_no_key" ON "pos"."sales"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lines_sale_id_line_no_key" ON "pos"."sale_lines"("sale_id", "line_no");

-- CreateIndex
CREATE INDEX "sale_payments_provider_id_settlement_id_idx" ON "pos"."sale_payments"("provider_id", "settlement_id");

-- CreateIndex
CREATE UNIQUE INDEX "returns_client_id_key" ON "pos"."returns"("client_id");

-- CreateIndex
CREATE INDEX "returns_session_id_idx" ON "pos"."returns"("session_id");

-- CreateIndex
CREATE INDEX "returns_sale_id_idx" ON "pos"."returns"("sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "returns_company_id_doc_no_key" ON "pos"."returns"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "return_lines_return_id_line_no_key" ON "pos"."return_lines"("return_id", "line_no");

-- CreateIndex
CREATE INDEX "vouchers_company_id_status_idx" ON "pos"."vouchers"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_company_id_code_key" ON "pos"."vouchers"("company_id", "code");

-- CreateIndex
CREATE INDEX "voucher_uses_voucher_id_idx" ON "pos"."voucher_uses"("voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_movements_client_id_key" ON "pos"."cash_movements"("client_id");

-- CreateIndex
CREATE INDEX "cash_movements_session_id_idx" ON "pos"."cash_movements"("session_id");

-- CreateIndex
CREATE INDEX "overrides_company_id_branch_id_created_at_idx" ON "pos"."overrides"("company_id", "branch_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "store_deposits_company_id_doc_no_key" ON "pos"."store_deposits"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "provider_settlements_company_id_doc_no_key" ON "pos"."provider_settlements"("company_id", "doc_no");

-- AddForeignKey
ALTER TABLE "pos"."sale_lines" ADD CONSTRAINT "sale_lines_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "pos"."sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos"."sale_payments" ADD CONSTRAINT "sale_payments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "pos"."sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos"."return_lines" ADD CONSTRAINT "return_lines_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "pos"."returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos"."voucher_uses" ADD CONSTRAINT "voucher_uses_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "pos"."vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─── Manual (spec m7-pos) ───────────────────────────────────────────────────
-- POS-R01: one open drawer session per terminal and per cashier; one open day per terminal.
CREATE UNIQUE INDEX "drawer_sessions_one_open_per_terminal" ON "pos"."drawer_sessions" ("terminal_id") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "drawer_sessions_one_open_per_cashier" ON "pos"."drawer_sessions" ("cashier_id") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "terminal_days_one_open" ON "pos"."terminal_days" ("terminal_id") WHERE "status" = 'OPEN';

ALTER TABLE "pos"."terminal_days" ADD CONSTRAINT "terminal_days_status_chk" CHECK ("status" IN ('OPEN', 'CLOSED'));
ALTER TABLE "pos"."drawer_sessions" ADD CONSTRAINT "drawer_sessions_status_chk" CHECK ("status" IN ('OPEN', 'CLOSED', 'VERIFIED'));
ALTER TABLE "pos"."drawer_sessions" ADD CONSTRAINT "drawer_sessions_float_chk" CHECK ("opening_float" >= 0);
ALTER TABLE "pos"."terminals" ADD CONSTRAINT "terminals_width_chk" CHECK ("receipt_width" IN (58, 80));
ALTER TABLE "pos"."payment_providers" ADD CONSTRAINT "payment_providers_method_chk" CHECK ("method" IN ('QRIS', 'DEBIT', 'CREDIT_CARD', 'EWALLET', 'TRANSFER'));
ALTER TABLE "pos"."payment_providers" ADD CONSTRAINT "payment_providers_mdr_chk" CHECK ("mdr_pct" >= 0 AND "mdr_pct" <= 10);
ALTER TABLE "pos"."sales" ADD CONSTRAINT "sales_amounts_chk" CHECK ("total" >= 0 AND "change_amount" >= 0 AND "credit_amount" >= 0 AND "returned_amount" >= 0 AND "returned_amount" <= "total");
ALTER TABLE "pos"."sale_lines" ADD CONSTRAINT "sale_lines_qty_chk" CHECK ("qty" > 0 AND "qty_returned" >= 0 AND "qty_returned" <= "qty");
ALTER TABLE "pos"."sale_payments" ADD CONSTRAINT "sale_payments_chk" CHECK ("amount" > 0 AND "method" IN ('CASH', 'QRIS', 'DEBIT', 'CREDIT_CARD', 'EWALLET', 'TRANSFER', 'VOUCHER', 'EXCHANGE'));
ALTER TABLE "pos"."return_lines" ADD CONSTRAINT "return_lines_chk" CHECK ("qty" > 0 AND "condition" IN ('GOOD', 'DAMAGED'));
ALTER TABLE "pos"."returns" ADD CONSTRAINT "returns_refund_chk" CHECK ("refund_method" IN ('CASH', 'VOUCHER', 'ORIGINAL', 'CREDIT_NOTE', 'EXCHANGE') AND "refund_amount" >= 0);
ALTER TABLE "pos"."vouchers" ADD CONSTRAINT "vouchers_balance_chk" CHECK ("balance" >= 0 AND "balance" <= "amount" AND "status" IN ('ACTIVE', 'USED', 'EXPIRED'));
ALTER TABLE "pos"."cash_movements" ADD CONSTRAINT "cash_movements_chk" CHECK ("amount" > 0 AND "kind" IN ('DROP', 'PETTY', 'FLOAT_IN'));
ALTER TABLE "pos"."attachments" ADD CONSTRAINT "pos_attachments_size_chk" CHECK ("size" > 0 AND "size" <= 450000);
