-- M11 HRD-2 (ADR-041): schema payroll — grades & components, salary profiles (sealed amounts),
-- dated tariffs, settings, runs & lines (sealed payslips), adjustments, payment stages & items.
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "payroll";

-- CreateTable
CREATE TABLE "payroll"."grades" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(8) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "frequency" VARCHAR(8) NOT NULL,
    "tax_method" VARCHAR(9) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."components" (
    "id" UUID NOT NULL,
    "grade_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "grade_id" UUID NOT NULL,
    "frequency" VARCHAR(8) NOT NULL,
    "tax_method" VARCHAR(9) NOT NULL,
    "amounts_enc" TEXT NOT NULL,
    "bpjs" JSONB NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."tax_tables" (
    "company_id" UUID NOT NULL,
    "version" VARCHAR(16) NOT NULL,
    "effective_from" DATE NOT NULL,
    "data" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_tables_pkey" PRIMARY KEY ("company_id","version")
);

-- CreateTable
CREATE TABLE "payroll"."settings" (
    "company_id" UUID NOT NULL,
    "data" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "payroll"."runs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "no" VARCHAR(24) NOT NULL,
    "kind" VARCHAR(9) NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "tariff_version" VARCHAR(16) NOT NULL,
    "totals" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calculated_at" TIMESTAMPTZ(6),
    "submitted_by" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "reject_note" VARCHAR(300),

    CONSTRAINT "runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."run_lines" (
    "run_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "data_enc" TEXT NOT NULL,
    "attendance" JSONB NOT NULL,
    "checks" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "checked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "run_lines_pkey" PRIMARY KEY ("run_id","employee_id")
);

-- CreateTable
CREATE TABLE "payroll"."adjustments" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "amount_enc" TEXT NOT NULL,
    "taxable" BOOLEAN NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."payments" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "stage" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "method" VARCHAR(8) NOT NULL,
    "cash_account_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."payment_items" (
    "payment_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "amount_enc" TEXT NOT NULL,
    "status" VARCHAR(9) NOT NULL,
    "reason" VARCHAR(200),
    "paid_at" TIMESTAMPTZ(6),
    "event_id" UUID,

    CONSTRAINT "payment_items_pkey" PRIMARY KEY ("payment_id","employee_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "grades_company_id_code_key" ON "payroll"."grades"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "components_grade_id_code_key" ON "payroll"."components"("grade_id", "code");

-- CreateIndex
CREATE INDEX "profiles_company_id_employee_id_idx" ON "payroll"."profiles"("company_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "profiles_employee_id_effective_from_key" ON "payroll"."profiles"("employee_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "runs_company_id_no_key" ON "payroll"."runs"("company_id", "no");

-- CreateIndex
CREATE UNIQUE INDEX "runs_company_id_kind_period_from_key" ON "payroll"."runs"("company_id", "kind", "period_from");

-- CreateIndex
CREATE INDEX "adjustments_run_id_employee_id_idx" ON "payroll"."adjustments"("run_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_run_id_stage_key" ON "payroll"."payments"("run_id", "stage");

-- AddForeignKey
ALTER TABLE "payroll"."components" ADD CONSTRAINT "components_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "payroll"."grades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."run_lines" ADD CONSTRAINT "run_lines_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payroll"."runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."adjustments" ADD CONSTRAINT "adjustments_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payroll"."runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payments" ADD CONSTRAINT "payments_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payroll"."runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payment_items" ADD CONSTRAINT "payment_items_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payroll"."payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
