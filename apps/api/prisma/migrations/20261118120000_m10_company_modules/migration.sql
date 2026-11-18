-- M10 B1 (ADR-037): company modules switched on/off. No row = on (existing companies unchanged).
-- CreateTable
CREATE TABLE "core"."company_modules" (
    "company_id" UUID NOT NULL,
    "module" VARCHAR(24) NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changed_by" UUID,

    CONSTRAINT "company_modules_pkey" PRIMARY KEY ("company_id","module")
);
