-- M10 B5: HR settings, branch attendance, events (+ photos with retention), machines (devices, PINs, raw punches), periods.
-- CreateTable
CREATE TABLE "hr"."settings" (
    "company_id" UUID NOT NULL,
    "attendance" JSONB NOT NULL,
    "overtime" JSONB NOT NULL,
    "approval" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "hr"."branch_attendance" (
    "branch_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lng" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "radius_m" INTEGER NOT NULL DEFAULT 100,
    "methods" VARCHAR(8)[] DEFAULT ARRAY['HP', 'MESIN']::VARCHAR(8)[],
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_attendance_pkey" PRIMARY KEY ("branch_id")
);

-- CreateTable
CREATE TABLE "hr"."attendance_events" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "kind" VARCHAR(3) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "device_id" UUID,
    "distance_m" INTEGER,
    "face_score" DOUBLE PRECISION,
    "queued" BOOLEAN NOT NULL DEFAULT false,
    "outside_reason" VARCHAR(200),
    "has_photo" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."attendance_photos" (
    "event_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "taken_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_photos_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "hr"."devices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "model" VARCHAR(60) NOT NULL,
    "branch_id" UUID NOT NULL,
    "method" VARCHAR(4) NOT NULL,
    "token_hash" VARCHAR(64),
    "token_hint" VARCHAR(8),
    "last_seen_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."machine_pins" (
    "device_id" UUID NOT NULL,
    "pin" VARCHAR(16) NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID,
    "name_on_device" VARCHAR(60) NOT NULL DEFAULT '',

    CONSTRAINT "machine_pins_pkey" PRIMARY KEY ("device_id","pin")
);

-- CreateTable
CREATE TABLE "hr"."machine_punches" (
    "device_id" UUID NOT NULL,
    "pin" VARCHAR(16) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" VARCHAR(3),
    "event_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "machine_punches_pkey" PRIMARY KEY ("device_id","pin","at")
);

-- CreateTable
CREATE TABLE "hr"."periods" (
    "company_id" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "leads_checked" UUID[] DEFAULT ARRAY[]::UUID[],
    "confirmed_absent" VARCHAR(48)[] DEFAULT ARRAY[]::VARCHAR(48)[],
    "closed_at" TIMESTAMPTZ(6),
    "closed_by" UUID,
    "snapshot" JSONB,

    CONSTRAINT "periods_pkey" PRIMARY KEY ("company_id","month")
);

-- CreateIndex
CREATE INDEX "attendance_events_employee_id_at_idx" ON "hr"."attendance_events"("employee_id", "at");

-- CreateIndex
CREATE INDEX "attendance_events_company_id_at_idx" ON "hr"."attendance_events"("company_id", "at");

-- CreateIndex
CREATE INDEX "attendance_photos_company_id_taken_at_idx" ON "hr"."attendance_photos"("company_id", "taken_at");

-- CreateIndex
CREATE UNIQUE INDEX "devices_token_hash_key" ON "hr"."devices"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "devices_company_id_code_key" ON "hr"."devices"("company_id", "code");

-- CreateIndex
CREATE INDEX "machine_punches_device_id_pin_event_id_idx" ON "hr"."machine_punches"("device_id", "pin", "event_id");

