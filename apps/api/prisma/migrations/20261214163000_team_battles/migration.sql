-- AlterTable
ALTER TABLE "battles" ADD COLUMN     "created_by_id" TEXT,
ADD COLUMN     "finalized_at" TIMESTAMP(3),
ADD COLUMN     "problem_set_json" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "problem_type" VARCHAR(16) NOT NULL DEFAULT 'CODING',
ADD COLUMN     "rule_key" VARCHAR(64) NOT NULL DEFAULT 'CODING_PROBLEM';

-- AlterTable
ALTER TABLE "battle_teams" ADD COLUMN     "eligible_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "participant_count" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "battles_status_finalized_at_ends_at_idx" ON "battles"("status", "finalized_at", "ends_at");

