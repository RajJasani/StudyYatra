-- AlterTable
ALTER TABLE "users" ADD COLUMN     "reminder_hour" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "telegram_chat_id" VARCHAR(64),
ADD COLUMN     "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata';

-- AlterTable
ALTER TABLE "streaks" ADD COLUMN     "streak_cycle_number" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "freeze_tokens" ADD COLUMN     "month_key" VARCHAR(7) NOT NULL;

-- AlterTable
ALTER TABLE "badges" ADD COLUMN     "icon_key" VARCHAR(64) NOT NULL DEFAULT 'milestone_star';

-- AlterTable
ALTER TABLE "quests" ADD COLUMN     "badge_id" TEXT,
ADD COLUMN     "rule_key" VARCHAR(64) NOT NULL DEFAULT 'CODING_PROBLEM';

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "channel" VARCHAR(32) NOT NULL DEFAULT 'IN_APP',
ADD COLUMN     "local_date_key" VARCHAR(10);

-- CreateIndex
CREATE INDEX "freeze_tokens_user_id_month_key_used_at_idx" ON "freeze_tokens"("user_id", "month_key", "used_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_type_local_date_key_idx" ON "notifications"("user_id", "type", "local_date_key");

-- AddForeignKey
ALTER TABLE "quests" ADD CONSTRAINT "quests_badge_id_fkey" FOREIGN KEY ("badge_id") REFERENCES "badges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

