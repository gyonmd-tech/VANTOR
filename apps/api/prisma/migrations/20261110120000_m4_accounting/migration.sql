-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "accounting";

-- AlterTable
ALTER TABLE "purchasing"."purchase_return_lines" ADD COLUMN     "qty_invoiced_part" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "accounting"."accounts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" VARCHAR(12) NOT NULL,
    "report_group" VARCHAR(20) NOT NULL,
    "parent_id" UUID,
    "is_postable" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."account_mappings" (
    "company_id" UUID NOT NULL,
    "key" VARCHAR(32) NOT NULL,
    "account_id" UUID NOT NULL,

    CONSTRAINT "account_mappings_pkey" PRIMARY KEY ("company_id","key")
);

-- CreateTable
CREATE TABLE "accounting"."fiscal_periods" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" VARCHAR(8) NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(6),
    "closed_by" UUID,

    CONSTRAINT "fiscal_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."journal_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entry_no" VARCHAR(48) NOT NULL,
    "entry_date" DATE NOT NULL,
    "period_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "source_type" VARCHAR(32) NOT NULL,
    "source_id" UUID,
    "source_no" VARCHAR(48),
    "source_event_id" UUID,
    "description" VARCHAR(300) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'POSTED',
    "reversal_of_id" UUID,
    "redirected_from" VARCHAR(7),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."journal_lines" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entry_date" DATE NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "branch_id" UUID,
    "partner_id" UUID,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "memo" VARCHAR(200),

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."cash_accounts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "account_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "bank_name" VARCHAR(60),
    "account_no" VARCHAR(40),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."ap_items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "source_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "supplier_invoice_no" VARCHAR(60),
    "doc_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(8) NOT NULL DEFAULT 'OPEN',
    "branch_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ap_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."supplier_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "cash_account_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "reference" VARCHAR(60),
    "status" VARCHAR(20) NOT NULL,
    "allocated" DECIMAL(18,2) NOT NULL,
    "bank_fee" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL,
    "notes" VARCHAR(500),
    "journal_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."payment_allocations" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "ap_item_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."cash_vouchers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "cash_account_id" UUID NOT NULL,
    "to_cash_account_id" UUID,
    "voucher_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "party_name" VARCHAR(100),
    "reference" VARCHAR(60),
    "description" VARCHAR(300) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "journal_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "cash_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."cash_voucher_lines" (
    "id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "memo" VARCHAR(200),

    CONSTRAINT "cash_voucher_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."manual_journals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "entry_date" DATE NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "reversal_of_id" UUID,
    "journal_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "manual_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting"."manual_journal_lines" (
    "id" UUID NOT NULL,
    "journal_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "branch_id" UUID,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "memo" VARCHAR(200),

    CONSTRAINT "manual_journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "accounts_company_id_code_key" ON "accounting"."accounts"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_periods_company_id_year_month_key" ON "accounting"."fiscal_periods"("company_id", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_source_event_id_key" ON "accounting"."journal_entries"("source_event_id");

-- CreateIndex
CREATE INDEX "journal_entries_company_id_entry_date_idx" ON "accounting"."journal_entries"("company_id", "entry_date");

-- CreateIndex
CREATE INDEX "journal_entries_source_type_source_id_idx" ON "accounting"."journal_entries"("source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_entry_no_key" ON "accounting"."journal_entries"("company_id", "entry_no");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_account_id_entry_date_idx" ON "accounting"."journal_lines"("company_id", "account_id", "entry_date");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_entry_date_branch_id_idx" ON "accounting"."journal_lines"("company_id", "entry_date", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_lines_entry_id_line_no_key" ON "accounting"."journal_lines"("entry_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "cash_accounts_account_id_key" ON "accounting"."cash_accounts"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_accounts_company_id_code_key" ON "accounting"."cash_accounts"("company_id", "code");

-- CreateIndex
CREATE INDEX "ap_items_company_id_status_due_date_idx" ON "accounting"."ap_items"("company_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "ap_items_supplier_id_status_idx" ON "accounting"."ap_items"("supplier_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ap_items_kind_source_id_key" ON "accounting"."ap_items"("kind", "source_id");

-- CreateIndex
CREATE INDEX "supplier_payments_company_id_status_payment_date_idx" ON "accounting"."supplier_payments"("company_id", "status", "payment_date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_company_id_doc_no_key" ON "accounting"."supplier_payments"("company_id", "doc_no");

-- CreateIndex
CREATE INDEX "payment_allocations_ap_item_id_idx" ON "accounting"."payment_allocations"("ap_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_payment_id_ap_item_id_key" ON "accounting"."payment_allocations"("payment_id", "ap_item_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_company_id_voucher_date_idx" ON "accounting"."cash_vouchers"("company_id", "voucher_date" DESC);

-- CreateIndex
CREATE INDEX "cash_vouchers_cash_account_id_idx" ON "accounting"."cash_vouchers"("cash_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_vouchers_company_id_doc_no_key" ON "accounting"."cash_vouchers"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "cash_voucher_lines_voucher_id_line_no_key" ON "accounting"."cash_voucher_lines"("voucher_id", "line_no");

-- CreateIndex
CREATE INDEX "manual_journals_company_id_status_entry_date_idx" ON "accounting"."manual_journals"("company_id", "status", "entry_date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "manual_journals_company_id_doc_no_key" ON "accounting"."manual_journals"("company_id", "doc_no");

-- CreateIndex
CREATE UNIQUE INDEX "manual_journal_lines_journal_id_line_no_key" ON "accounting"."manual_journal_lines"("journal_id", "line_no");

-- AddForeignKey
ALTER TABLE "accounting"."journal_lines" ADD CONSTRAINT "journal_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "accounting"."journal_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting"."payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "accounting"."supplier_payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting"."cash_voucher_lines" ADD CONSTRAINT "cash_voucher_lines_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "accounting"."cash_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting"."manual_journal_lines" ADD CONSTRAINT "manual_journal_lines_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "accounting"."manual_journals"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ACC-R01: every journal entry balances (checked at commit, after all lines are inserted).
CREATE OR REPLACE FUNCTION accounting.check_entry_balanced() RETURNS trigger AS $$
DECLARE
  d numeric;
  c numeric;
BEGIN
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0) INTO d, c
    FROM accounting.journal_lines WHERE entry_id = NEW.entry_id;
  IF d <> c THEN
    RAISE EXCEPTION 'ACC_UNBALANCED: journal % debit % <> credit %', NEW.entry_id, d, c;
  END IF;
  IF d = 0 THEN
    RAISE EXCEPTION 'ACC_UNBALANCED: journal % has no amount', NEW.entry_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER journal_lines_balanced
  AFTER INSERT OR UPDATE OR DELETE ON accounting.journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION accounting.check_entry_balanced();

-- A line has either a debit or a credit, never negative.
ALTER TABLE accounting.journal_lines ADD CONSTRAINT journal_lines_one_side
  CHECK (debit >= 0 AND credit >= 0 AND (debit = 0 OR credit = 0));

-- ADR-018: no journal entry into a CLOSED period.
CREATE OR REPLACE FUNCTION accounting.check_period_open() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM accounting.fiscal_periods WHERE id = NEW.period_id AND status = 'CLOSED') THEN
    RAISE EXCEPTION 'ACC_PERIOD_CLOSED: period of journal % is closed', NEW.entry_no;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entries_period_open
  BEFORE INSERT ON accounting.journal_entries
  FOR EACH ROW EXECUTE FUNCTION accounting.check_period_open();

-- Posted ledger is append-only (ACC-R02): only status / reversal link may change.
CREATE OR REPLACE FUNCTION accounting.forbid_line_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ACC_LEDGER_IMMUTABLE: journal lines cannot be changed';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_lines_immutable
  BEFORE UPDATE ON accounting.journal_lines
  FOR EACH ROW EXECUTE FUNCTION accounting.forbid_line_change();
