-- M10 B4: shifts, holiday calendar, schedule (published + HR draft), publications, Absensi requests.
-- CreateTable
CREATE TABLE "hr"."shifts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(8) NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "start" VARCHAR(5) NOT NULL,
    "end" VARCHAR(5) NOT NULL,
    "break_start" VARCHAR(5),
    "break_minutes" INTEGER NOT NULL DEFAULT 60,
    "color" VARCHAR(9) NOT NULL DEFAULT '#5B6270',
    "overtime" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."holidays" (
    "company_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("company_id","date")
);

-- CreateTable
CREATE TABLE "hr"."schedule_entries" (
    "employee_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "company_id" UUID NOT NULL,
    "shift_id" UUID,
    "draft" BOOLEAN NOT NULL DEFAULT false,
    "draft_shift_id" UUID,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_entries_pkey" PRIMARY KEY ("employee_id","date")
);

-- CreateTable
CREATE TABLE "hr"."schedule_publications" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "published_by" UUID NOT NULL,
    "changes" INTEGER NOT NULL,
    "published_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_publications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "employee_id" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "reason" VARCHAR(300),
    "payload" JSONB NOT NULL,
    "steps" JSONB NOT NULL,
    "waiting_role" VARCHAR(8),
    "waiting_approver_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shifts_company_id_code_key" ON "hr"."shifts"("company_id", "code");

-- CreateIndex
CREATE INDEX "schedule_entries_company_id_date_idx" ON "hr"."schedule_entries"("company_id", "date");

-- CreateIndex
CREATE INDEX "schedule_entries_company_id_draft_idx" ON "hr"."schedule_entries"("company_id", "draft");

-- CreateIndex
CREATE INDEX "schedule_publications_company_id_published_at_idx" ON "hr"."schedule_publications"("company_id", "published_at" DESC);

-- CreateIndex
CREATE INDEX "requests_company_id_status_idx" ON "hr"."requests"("company_id", "status");

-- CreateIndex
CREATE INDEX "requests_employee_id_created_at_idx" ON "hr"."requests"("employee_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "requests_waiting_approver_id_idx" ON "hr"."requests"("waiting_approver_id");

