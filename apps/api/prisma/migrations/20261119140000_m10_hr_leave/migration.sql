-- M10 B6: leave types and the leave ledger (balance = sum of rows).
-- CreateTable
CREATE TABLE "hr"."leave_types" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "color" VARCHAR(9) NOT NULL DEFAULT '#5B6270',
    "quota_days" DECIMAL(5,1),
    "quota_label" VARCHAR(40) NOT NULL DEFAULT '',
    "deducts_annual" BOOLEAN NOT NULL DEFAULT false,
    "proof" VARCHAR(80) NOT NULL DEFAULT 'tidak wajib',
    "applies_to" VARCHAR(6) NOT NULL DEFAULT 'SEMUA',
    "eligible_after_months" INTEGER NOT NULL DEFAULT 0,
    "prorata" BOOLEAN NOT NULL DEFAULT false,
    "carry_max" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "carry_expires" VARCHAR(5),
    "allow_negative" BOOLEAN NOT NULL DEFAULT false,
    "allow_half_day" BOOLEAN NOT NULL DEFAULT false,
    "notice_days" INTEGER NOT NULL DEFAULT 0,
    "max_consecutive" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" VARCHAR(120) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."leave_ledger" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(5,1) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "note" VARCHAR(200) NOT NULL,
    "by_name" VARCHAR(120) NOT NULL,
    "created_by" UUID,
    "request_id" UUID,
    "ref" VARCHAR(24),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_types_company_id_code_key" ON "hr"."leave_types"("company_id", "code");

-- CreateIndex
CREATE INDEX "leave_ledger_employee_id_leave_type_id_date_idx" ON "hr"."leave_ledger"("employee_id", "leave_type_id", "date");

-- CreateIndex
CREATE INDEX "leave_ledger_request_id_idx" ON "hr"."leave_ledger"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_ledger_employee_id_leave_type_id_ref_key" ON "hr"."leave_ledger"("employee_id", "leave_type_id", "ref");

