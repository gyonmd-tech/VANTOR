-- AlterTable
ALTER TABLE "user_profiles" ADD COLUMN     "last_workspace" VARCHAR(24),
ADD COLUMN     "open_last_on_login" BOOLEAN NOT NULL DEFAULT true;

