-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "accepted_without_edits" BOOLEAN,
ADD COLUMN     "ai_original_json" JSONB,
ADD COLUMN     "explanation_hi" TEXT,
ADD COLUMN     "explanation_hinglish" TEXT,
ADD COLUMN     "rejection_reason" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "quiz_attempts" ADD COLUMN     "question_ids_json" JSONB NOT NULL;

-- CreateTable
CREATE TABLE "revision_items" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "box" INTEGER NOT NULL DEFAULT 1,
    "interval_days" INTEGER NOT NULL DEFAULT 1,
    "next_review_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_reviewed_at" TIMESTAMP(3),
    "last_wrong_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "revision_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "revision_items_user_id_next_review_at_idx" ON "revision_items"("user_id", "next_review_at");

-- CreateIndex
CREATE UNIQUE INDEX "revision_items_user_id_question_id_key" ON "revision_items"("user_id", "question_id");

-- CreateIndex
CREATE INDEX "questions_status_source_created_at_idx" ON "questions"("status", "source", "created_at");

-- AddForeignKey
ALTER TABLE "revision_items" ADD CONSTRAINT "revision_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revision_items" ADD CONSTRAINT "revision_items_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

