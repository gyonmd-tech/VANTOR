-- M10 B6: dates on requests (leave range etc.) so attendance and calendars can look them up.
-- AlterTable
ALTER TABLE "hr"."requests" ADD COLUMN     "date_from" DATE,
ADD COLUMN     "date_to" DATE;

-- CreateIndex
CREATE INDEX "requests_company_id_kind_status_date_from_idx" ON "hr"."requests"("company_id", "kind", "status", "date_from");

UPDATE "hr"."requests" SET date_from = (payload->'swap'->>'date')::date, date_to = (payload->'swap'->>'date')::date WHERE kind = 'TUKAR';
UPDATE "hr"."requests" SET date_from = (payload->'correction'->>'date')::date, date_to = (payload->'correction'->>'date')::date WHERE kind = 'KOREKSI';
