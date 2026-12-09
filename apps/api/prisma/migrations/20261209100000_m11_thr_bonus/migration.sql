-- M11 v0.12.3: THR & bonus — employee religion, run meta, bonus rules; periodic-run uniqueness moves to code (TB-R01).
-- DropIndex
DROP INDEX "payroll"."runs_company_id_kind_period_from_key";

-- AlterTable
ALTER TABLE "hr"."employees" ADD COLUMN     "religion" VARCHAR(10);

-- AlterTable
ALTER TABLE "payroll"."runs" ADD COLUMN     "meta" JSONB;

-- CreateTable
CREATE TABLE "payroll"."bonus_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "config" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bonus_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bonus_rules_company_id_active_idx" ON "payroll"."bonus_rules"("company_id", "active");

-- CreateIndex
CREATE INDEX "runs_company_id_kind_period_from_idx" ON "payroll"."runs"("company_id", "kind", "period_from");
