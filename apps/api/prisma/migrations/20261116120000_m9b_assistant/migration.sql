-- M9b Asisten AI (ADR-035): settings per company (encrypted key), conversations, messages (90-day log).
-- CreateTable
CREATE TABLE "core"."ai_settings" (
    "company_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "provider" VARCHAR(24) NOT NULL,
    "base_url" VARCHAR(300),
    "model" VARCHAR(120) NOT NULL,
    "api_key_enc" TEXT,
    "price_in" DECIMAL(14,6) NOT NULL DEFAULT 0,
    "price_out" DECIMAL(14,6) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "usd_rate" DECIMAL(12,2) NOT NULL DEFAULT 16300,
    "per_user_daily" INTEGER NOT NULL DEFAULT 50,
    "company_daily_budget" DECIMAL(14,2) NOT NULL DEFAULT 200000,
    "company_daily_questions" INTEGER NOT NULL DEFAULT 1000,
    "updated_at" TIMESTAMPTZ(6),
    "updated_by" UUID,

    CONSTRAINT "ai_settings_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "core"."ai_conversations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."ai_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" VARCHAR(12) NOT NULL,
    "text" TEXT NOT NULL,
    "tables" JSONB,
    "sources" JSONB,
    "steps" JSONB,
    "provider" VARCHAR(24),
    "model" VARCHAR(120),
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_idr" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "feedback" VARCHAR(8),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_conversations_company_id_user_id_updated_at_idx" ON "core"."ai_conversations"("company_id", "user_id", "updated_at");

-- CreateIndex
CREATE INDEX "ai_conversations_company_id_updated_at_idx" ON "core"."ai_conversations"("company_id", "updated_at");

-- CreateIndex
CREATE INDEX "ai_messages_conversation_id_created_at_idx" ON "core"."ai_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_messages_company_id_created_at_idx" ON "core"."ai_messages"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_messages_company_id_user_id_created_at_idx" ON "core"."ai_messages"("company_id", "user_id", "created_at");

-- AddForeignKey
ALTER TABLE "core"."ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "core"."ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

