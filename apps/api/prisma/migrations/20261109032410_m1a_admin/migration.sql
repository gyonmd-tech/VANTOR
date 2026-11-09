-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "address" VARCHAR(300),
ADD COLUMN     "phone" VARCHAR(32),
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "description" VARCHAR(300),
ADD COLUMN     "is_system" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" VARCHAR(16) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "company_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "value" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("company_id","key")
);

-- CreateTable
CREATE TABLE "document_formats" (
    "company_id" UUID NOT NULL,
    "doc_type" VARCHAR(16) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "pattern" VARCHAR(80) NOT NULL,
    "reset_period" VARCHAR(8) NOT NULL DEFAULT 'MONTHLY',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_formats_pkey" PRIMARY KEY ("company_id","doc_type")
);

-- CreateTable
CREATE TABLE "document_sequences" (
    "company_id" UUID NOT NULL,
    "doc_type" VARCHAR(16) NOT NULL,
    "branch_id" UUID NOT NULL,
    "period_key" VARCHAR(8) NOT NULL,
    "last_no" INTEGER NOT NULL,

    CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("company_id","doc_type","branch_id","period_key")
);

-- CreateTable
CREATE TABLE "approval_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_type" VARCHAR(16) NOT NULL,
    "level" INTEGER NOT NULL,
    "approver_role_id" UUID NOT NULL,
    "min_amount" DECIMAL(18,2),
    "branch_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "doc_type" VARCHAR(16) NOT NULL,
    "doc_id" UUID NOT NULL,
    "doc_no" VARCHAR(48) NOT NULL,
    "amount" DECIMAL(18,2),
    "branch_id" UUID,
    "requester_id" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "current_level" INTEGER,
    "summary" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_steps" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "approver_role_id" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "note" VARCHAR(500),

    CONSTRAINT "approval_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "warehouses_branch_id_idx" ON "warehouses"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_company_id_code_key" ON "warehouses"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "locations_warehouse_id_code_key" ON "locations"("warehouse_id", "code");

-- CreateIndex
CREATE INDEX "approval_rules_company_id_doc_type_is_active_idx" ON "approval_rules"("company_id", "doc_type", "is_active");

-- CreateIndex
CREATE INDEX "approval_requests_company_id_status_created_at_idx" ON "approval_requests"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "approval_requests_doc_type_doc_id_idx" ON "approval_requests"("doc_type", "doc_id");

-- CreateIndex
CREATE INDEX "approval_steps_approver_role_id_status_idx" ON "approval_steps"("approver_role_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "approval_steps_request_id_level_key" ON "approval_steps"("request_id", "level");

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_approver_role_id_fkey" FOREIGN KEY ("approver_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_approver_role_id_fkey" FOREIGN KEY ("approver_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
