-- M11 v0.12.2: kasbon & pinjaman — loans, instalments, disbursements, events (spec 2026-11-28).
-- CreateTable
CREATE TABLE "payroll"."loans" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "status" VARCHAR(18) NOT NULL,
    "amount_enc" TEXT NOT NULL,
    "tenor" INTEGER NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "request_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(6),
    "disbursed_at" DATE,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."loan_installments" (
    "loan_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "due_month" VARCHAR(7) NOT NULL,
    "amount_enc" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "run_id" UUID,

    CONSTRAINT "loan_installments_pkey" PRIMARY KEY ("loan_id","seq")
);

-- CreateTable
CREATE TABLE "payroll"."loan_disbursements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "method" VARCHAR(8) NOT NULL,
    "cash_account_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_disbursements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."loan_disbursement_items" (
    "disbursement_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "status" VARCHAR(6) NOT NULL,
    "reason" VARCHAR(200),

    CONSTRAINT "loan_disbursement_items_pkey" PRIMARY KEY ("disbursement_id","loan_id")
);

-- CreateTable
CREATE TABLE "payroll"."loan_events" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "amount_enc" TEXT,
    "months" INTEGER,
    "note" VARCHAR(200),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loans_company_id_status_idx" ON "payroll"."loans"("company_id", "status");

-- CreateIndex
CREATE INDEX "loans_employee_id_idx" ON "payroll"."loans"("employee_id");

-- CreateIndex
CREATE INDEX "loan_disbursement_items_loan_id_idx" ON "payroll"."loan_disbursement_items"("loan_id");

-- CreateIndex
CREATE INDEX "loan_events_loan_id_idx" ON "payroll"."loan_events"("loan_id");

-- AddForeignKey
ALTER TABLE "payroll"."loan_installments" ADD CONSTRAINT "loan_installments_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "payroll"."loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."loan_disbursement_items" ADD CONSTRAINT "loan_disbursement_items_disbursement_id_fkey" FOREIGN KEY ("disbursement_id") REFERENCES "payroll"."loan_disbursements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
