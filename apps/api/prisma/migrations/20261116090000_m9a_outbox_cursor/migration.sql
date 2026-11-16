-- M9a (ADR-034): the live office feed reads a company's outbox after a cursor id.
CREATE INDEX "outbox_events_company_id_id_idx" ON "core"."outbox_events"("company_id", "id");
