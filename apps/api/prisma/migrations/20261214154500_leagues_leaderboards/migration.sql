-- AlterTable
ALTER TABLE "leagues" ADD COLUMN     "campus_group" VARCHAR(64),
ADD COLUMN     "processed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "league_memberships" ADD COLUMN     "starting_total_xp" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "leagues_week_end_processed_at_idx" ON "leagues"("week_end", "processed_at");

