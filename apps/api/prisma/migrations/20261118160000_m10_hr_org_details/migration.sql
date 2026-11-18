-- M10 B3: details the HRD pages use — department colour, position seats, work pattern & leave date,
-- and the full custom-field definition (description, section, self-service, positions, reminder).
ALTER TABLE "hr"."departments" ADD COLUMN "color" VARCHAR(9) NOT NULL DEFAULT '#A16207';

ALTER TABLE "hr"."positions" ADD COLUMN "seats" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "hr"."employees" ADD COLUMN "work_pattern_id" VARCHAR(24) NOT NULL DEFAULT 'kantor',
ADD COLUMN "left_on" DATE;

ALTER TABLE "hr"."custom_fields" ADD COLUMN "description" VARCHAR(200) NOT NULL DEFAULT '',
ADD COLUMN "section" VARCHAR(12) NOT NULL DEFAULT 'DIRI',
ADD COLUMN "self_service" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "position_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN "remind_days" INTEGER;
