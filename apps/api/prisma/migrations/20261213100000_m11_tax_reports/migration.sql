-- v0.12.4 laporan & pajak tahunan: identitas pemotong, NITKU cabang, penomoran 1721-A1, pemberi kerja sebelumnya, bukti potong.
CREATE TABLE "payroll"."tax_settings" (
    "company_id" UUID NOT NULL,
    "npwp" VARCHAR(16),
    "signer_enc" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tax_settings_pkey" PRIMARY KEY ("company_id")
);

CREATE TABLE "payroll"."tax_branches" (
    "branch_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "nitku" VARCHAR(22) NOT NULL,
    CONSTRAINT "tax_branches_pkey" PRIMARY KEY ("branch_id")
);
CREATE INDEX "tax_branches_company_id_idx" ON "payroll"."tax_branches"("company_id");

CREATE TABLE "payroll"."tax_numbering" (
    "company_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "prefix" VARCHAR(16) NOT NULL,
    "last_seq" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "tax_numbering_pkey" PRIMARY KEY ("company_id","year")
);

CREATE TABLE "payroll"."prior_income" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "data_enc" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "prior_income_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "prior_income_company_id_employee_id_year_idx" ON "payroll"."prior_income"("company_id", "employee_id", "year");

CREATE TABLE "payroll"."tax_slips" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "no" VARCHAR(32) NOT NULL,
    "run_id" UUID NOT NULL,
    "data_enc" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "viewed_at" TIMESTAMPTZ(6),
    CONSTRAINT "tax_slips_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tax_slips_company_id_employee_id_year_revision_key" ON "payroll"."tax_slips"("company_id", "employee_id", "year", "revision");
CREATE INDEX "tax_slips_company_id_year_idx" ON "payroll"."tax_slips"("company_id", "year");
