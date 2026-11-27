-- M11 C6: payslips in Absensi — "opened" marker per run line and the employee slip PIN (ADR-041, PY-R01).
-- AlterTable
ALTER TABLE "payroll"."run_lines" ADD COLUMN     "slip_viewed_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "payroll"."slip_pins" (
    "employee_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "pin_hash" TEXT NOT NULL,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slip_pins_pkey" PRIMARY KEY ("employee_id")
);
