-- CreateTable
CREATE TABLE "user_profiles" (
    "user_id" UUID NOT NULL,
    "motif" VARCHAR(16),
    "color" VARCHAR(16),
    "motto" VARCHAR(160),
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "phone" VARCHAR(32),
    "work_status" VARCHAR(12) NOT NULL DEFAULT 'ON_DUTY',
    "status_until" DATE,
    "joined_at" DATE,
    "photo" BYTEA,
    "photo_type" VARCHAR(32),
    "photo_version" INTEGER NOT NULL DEFAULT 0,
    "banner" BYTEA,
    "banner_type" VARCHAR(32),
    "banner_version" INTEGER NOT NULL DEFAULT 0,
    "notify" JSONB,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

