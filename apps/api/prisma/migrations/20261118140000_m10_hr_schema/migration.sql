-- M10 B2 (ADR-038, ADR-040): schema hr — organisation, employees, encrypted sensitive data,
-- custom fields, and the sensitive-access log.
CREATE SCHEMA IF NOT EXISTS "hr";

-- CreateTable
CREATE TABLE "hr"."departments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "parent_id" UUID,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "head_employee_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."positions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "level" VARCHAR(24) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employees" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "gender" VARCHAR(1) NOT NULL,
    "birth_date" DATE NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "email" VARCHAR(150),
    "branch_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "supervisor_id" UUID,
    "employment_type" VARCHAR(12) NOT NULL,
    "join_date" DATE NOT NULL,
    "contract_no" INTEGER,
    "contract_start" DATE,
    "contract_end" DATE,
    "probation_end" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "user_id" UUID,
    "methods" VARCHAR(8)[] DEFAULT ARRAY[]::VARCHAR(8)[],
    "machine_pin" VARCHAR(16),
    "custom" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employee_sensitive" (
    "employee_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "nik_enc" TEXT NOT NULL,
    "nik_hash" VARCHAR(64) NOT NULL,
    "npwp_enc" TEXT,
    "bank_name" VARCHAR(60) NOT NULL,
    "bank_account_enc" TEXT NOT NULL,
    "address_enc" TEXT NOT NULL,
    "ptkp" VARCHAR(8) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_sensitive_pkey" PRIMARY KEY ("employee_id")
);

-- CreateTable
CREATE TABLE "hr"."custom_fields" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "key" VARCHAR(48) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "type" VARCHAR(12) NOT NULL,
    "options" JSONB,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sensitive_access_log" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "actor_role" VARCHAR(16) NOT NULL,
    "employee_id" UUID NOT NULL,
    "field" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(300),
    "ip" VARCHAR(64),
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sensitive_access_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "departments_company_id_code_key" ON "hr"."departments"("company_id", "code");
CREATE INDEX "positions_company_id_department_id_idx" ON "hr"."positions"("company_id", "department_id");
CREATE UNIQUE INDEX "employees_user_id_key" ON "hr"."employees"("user_id");
CREATE INDEX "employees_company_id_department_id_idx" ON "hr"."employees"("company_id", "department_id");
CREATE INDEX "employees_supervisor_id_idx" ON "hr"."employees"("supervisor_id");
CREATE UNIQUE INDEX "employees_company_id_code_key" ON "hr"."employees"("company_id", "code");
CREATE INDEX "employee_sensitive_company_id_nik_hash_idx" ON "hr"."employee_sensitive"("company_id", "nik_hash");
CREATE UNIQUE INDEX "custom_fields_company_id_key_key" ON "hr"."custom_fields"("company_id", "key");
CREATE INDEX "sensitive_access_log_company_id_at_idx" ON "hr"."sensitive_access_log"("company_id", "at" DESC);
CREATE INDEX "sensitive_access_log_employee_id_idx" ON "hr"."sensitive_access_log"("employee_id");
