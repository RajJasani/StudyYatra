-- StudyYatra Materialized Views for 1,000+ student Faculty & Admin Dashboards

-- 1. Daily section engagement & quiz completion counts (IST timezone)
CREATE MATERIALIZED VIEW "mv_section_daily_activity" AS
WITH daily_events AS (
  SELECT
    u."section_id" AS section_id,
    ((e."created_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date AS activity_date,
    COUNT(DISTINCT e."user_id")::int AS active_student_count,
    COALESCE(SUM(e."amount"), 0)::int AS total_active_xp
  FROM "xp_events" e
  INNER JOIN "users" u ON u."id" = e."user_id"
  WHERE e."status" = 'ACTIVE'
    AND u."role" = 'STUDENT'
    AND u."section_id" IS NOT NULL
  GROUP BY u."section_id", ((e."created_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date
),
quiz_completions AS (
  SELECT
    u."section_id" AS section_id,
    ((qa."completed_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date AS activity_date,
    COUNT(DISTINCT qa."id")::int AS quiz_completed_count
  FROM "quiz_attempts" qa
  INNER JOIN "users" u ON u."id" = qa."user_id"
  WHERE qa."completed_at" IS NOT NULL
    AND u."role" = 'STUDENT'
    AND u."section_id" IS NOT NULL
  GROUP BY u."section_id", ((qa."completed_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date
)
SELECT
  COALESCE(de.section_id, qc.section_id) AS section_id,
  COALESCE(de.activity_date, qc.activity_date) AS activity_date,
  COALESCE(de.active_student_count, 0)::int AS active_student_count,
  COALESCE(qc.quiz_completed_count, 0)::int AS quiz_completed_count,
  COALESCE(de.total_active_xp, 0)::int AS total_active_xp
FROM daily_events de
FULL OUTER JOIN quiz_completions qc
  ON qc.section_id = de.section_id AND qc.activity_date = de.activity_date
WITH DATA;

CREATE UNIQUE INDEX "mv_section_daily_activity_uidx"
  ON "mv_section_daily_activity" ("section_id", "activity_date");

CREATE INDEX "mv_section_daily_activity_date_idx"
  ON "mv_section_daily_activity" ("activity_date");

-- 2. Section-level topic accuracy ("Struggling Topics" railway map heatmap)
CREATE MATERIALIZED VIEW "mv_section_topic_accuracy" AS
SELECT
  u."section_id" AS section_id,
  t."course_id" AS course_id,
  t."id" AS topic_id,
  COUNT(ans."id")::int AS total_answers,
  SUM(CASE WHEN ans."is_correct" THEN 1 ELSE 0 END)::int AS correct_answers,
  ROUND(
    (SUM(CASE WHEN ans."is_correct" THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(ans."id"), 0)) * 100,
    1
  )::double precision AS accuracy_pct
FROM "quiz_answers" ans
INNER JOIN "questions" q ON q."id" = ans."question_id"
INNER JOIN "topics" t ON t."id" = q."topic_id"
INNER JOIN "users" u ON u."id" = ans."user_id"
WHERE u."role" = 'STUDENT'
  AND u."section_id" IS NOT NULL
GROUP BY u."section_id", t."course_id", t."id"
WITH DATA;

CREATE UNIQUE INDEX "mv_section_topic_accuracy_uidx"
  ON "mv_section_topic_accuracy" ("section_id", "topic_id");

CREATE INDEX "mv_section_topic_accuracy_course_idx"
  ON "mv_section_topic_accuracy" ("course_id", "accuracy_pct");

-- 3. Student canonical XP & recent activity summary
CREATE MATERIALIZED VIEW "mv_student_xp_summary" AS
SELECT
  u."id" AS user_id,
  u."section_id" AS section_id,
  u."campus_id" AS campus_id,
  u."last_active_at" AS last_active_at,
  COALESCE(SUM(CASE WHEN e."status" = 'ACTIVE' THEN e."amount" ELSE 0 END), 0)::int AS total_xp,
  COALESCE(
    SUM(
      CASE
        WHEN e."status" = 'ACTIVE' AND e."created_at" >= (NOW() - INTERVAL '7 days')
        THEN e."amount"
        ELSE 0
      END
    ),
    0
  )::int AS weekly_xp,
  COUNT(CASE WHEN e."status" = 'ACTIVE' THEN 1 END)::int AS active_event_count
FROM "users" u
LEFT JOIN "xp_events" e ON e."user_id" = u."id"
WHERE u."role" = 'STUDENT'
GROUP BY u."id", u."section_id", u."campus_id", u."last_active_at"
WITH DATA;

CREATE UNIQUE INDEX "mv_student_xp_summary_uidx"
  ON "mv_student_xp_summary" ("user_id");

CREATE INDEX "mv_student_xp_summary_section_idx"
  ON "mv_student_xp_summary" ("section_id", "total_xp" DESC);
