-- CreateEnum
CREATE TYPE "AuthTokenType" AS ENUM ('EMAIL_VERIFY', 'PASSWORD_RESET');

-- DropForeignKey
ALTER TABLE "users" DROP CONSTRAINT "users_campus_id_fkey";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "email_verified_at" TIMESTAMP(3),
ADD COLUMN     "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "google_sub" VARCHAR(120),
ADD COLUMN     "locked_until" TIMESTAMP(3),
ADD COLUMN     "onboarding_completed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "password_hash" TEXT,
ALTER COLUMN "campus_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "faculty_sections" (
    "id" TEXT NOT NULL,
    "faculty_id" TEXT NOT NULL,
    "section_id" TEXT NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "faculty_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_allowlist" (
    "id" TEXT NOT NULL,
    "email" VARCHAR(160) NOT NULL,
    "domain" VARCHAR(120) NOT NULL,
    "note" VARCHAR(200),
    "added_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_allowlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "type" "AuthTokenType" NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "faculty_sections_faculty_id_idx" ON "faculty_sections"("faculty_id");

-- CreateIndex
CREATE INDEX "faculty_sections_section_id_idx" ON "faculty_sections"("section_id");

-- CreateIndex
CREATE UNIQUE INDEX "faculty_sections_faculty_id_section_id_key" ON "faculty_sections"("faculty_id", "section_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_allowlist_email_key" ON "email_allowlist"("email");

-- CreateIndex
CREATE INDEX "email_allowlist_domain_idx" ON "email_allowlist"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "auth_tokens_user_id_type_expires_at_idx" ON "auth_tokens"("user_id", "type", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "users_google_sub_key" ON "users"("google_sub");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_campus_id_fkey" FOREIGN KEY ("campus_id") REFERENCES "campuses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "faculty_sections" ADD CONSTRAINT "faculty_sections_faculty_id_fkey" FOREIGN KEY ("faculty_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "faculty_sections" ADD CONSTRAINT "faculty_sections_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_allowlist" ADD CONSTRAINT "email_allowlist_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

