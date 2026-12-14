-- CreateTable
CREATE TABLE "coding_profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "platform" "CodingPlatform" NOT NULL,
    "handle" VARCHAR(120) NOT NULL,
    "verification_token" VARCHAR(80) NOT NULL,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coding_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "code_answer_submissions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "question_key" VARCHAR(120) NOT NULL,
    "raw_text" TEXT NOT NULL,
    "similarity_flagged" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "code_answer_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrity_flags" (
    "id" TEXT NOT NULL,
    "flag_type" VARCHAR(64) NOT NULL,
    "severity" VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
    "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    "user_id" TEXT,
    "related_user_ids_json" JSONB,
    "target_entity_type" VARCHAR(64) NOT NULL,
    "target_entity_id" VARCHAR(120) NOT NULL,
    "similarity_score" DOUBLE PRECISION,
    "z_score" DOUBLE PRECISION,
    "local_date_key" VARCHAR(10),
    "summary" TEXT NOT NULL,
    "evidence_json" JSONB,
    "reviewed_by_id" TEXT,
    "resolution_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "integrity_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coding_profiles_user_id_platform_key" ON "coding_profiles"("user_id", "platform");

-- CreateIndex
CREATE UNIQUE INDEX "coding_profiles_platform_handle_key" ON "coding_profiles"("platform", "handle");

-- CreateIndex
CREATE INDEX "code_answer_submissions_question_key_created_at_idx" ON "code_answer_submissions"("question_key", "created_at");

-- CreateIndex
CREATE INDEX "code_answer_submissions_user_id_question_key_idx" ON "code_answer_submissions"("user_id", "question_key");

-- CreateIndex
CREATE INDEX "integrity_flags_status_created_at_idx" ON "integrity_flags"("status", "created_at");

-- CreateIndex
CREATE INDEX "integrity_flags_flag_type_status_created_at_idx" ON "integrity_flags"("flag_type", "status", "created_at");

-- CreateIndex
CREATE INDEX "integrity_flags_user_id_flag_type_local_date_key_idx" ON "integrity_flags"("user_id", "flag_type", "local_date_key");

-- AddForeignKey
ALTER TABLE "coding_profiles" ADD CONSTRAINT "coding_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_answer_submissions" ADD CONSTRAINT "code_answer_submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrity_flags" ADD CONSTRAINT "integrity_flags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

