"use client";

import { BADGE_ICON_KEYS, type BadgeCategoryType, type BadgeIconKey } from "@studyyatra/shared";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { BadgeStickerSvg } from "@/components/BadgeStickers";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

interface CourseTopic {
  id: string;
  weekNumber: number;
  stationCode: string;
  title: string;
}

interface CourseItem {
  id: string;
  code: string;
  title: string;
  topics: CourseTopic[];
}

interface BadgeRow {
  id: string;
  code: string;
  name: string;
  category: string;
  iconKey: string;
}

interface QuestRow {
  id: string;
  code: string;
  title: string;
  targetCount: number;
  rewardXp: number;
  ruleKey: string;
  course: { code: string; title: string };
  topic: { title: string; weekNumber: number } | null;
}

export default function FacultyQuestsAndBadgesPage(): JSX.Element {
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [badges, setBadges] = useState<BadgeRow[]>([]);
  const [quests, setQuests] = useState<QuestRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Badge builder state
  const [badgeCode, setBadgeCode] = useState("");
  const [badgeName, setBadgeName] = useState("");
  const [badgeDesc, setBadgeDesc] = useState("");
  const [badgeCategory, setBadgeCategory] = useState<BadgeCategoryType>("MILESTONE");
  const [badgeIconKey, setBadgeIconKey] = useState<BadgeIconKey>("first_km");
  const [criteriaType, setCriteriaType] = useState<
    "RULE_COUNT" | "STREAK_DAYS" | "TOTAL_KM" | "TEST_IMPROVEMENT_PCT"
  >("RULE_COUNT");
  const [criteriaRuleKey, setCriteriaRuleKey] = useState("CODING_PROBLEM");
  const [criteriaThreshold, setCriteriaThreshold] = useState(5);

  // Quest builder state
  const [questCode, setQuestCode] = useState("");
  const [questCourseId, setQuestCourseId] = useState("");
  const [questTopicId, setQuestTopicId] = useState("");
  const [questRuleKey, setQuestRuleKey] = useState("CODING_PROBLEM");
  const [questBadgeId, setQuestBadgeId] = useState("");
  const [questTitle, setQuestTitle] = useState("");
  const [questDesc, setQuestDesc] = useState("");
  const [questTarget, setQuestTarget] = useState(5);
  const [questRewardXp, setQuestRewardXp] = useState(50);

  async function loadStudio(): Promise<void> {
    const [coursesRes, engRes] = await Promise.all([
      apiFetch<{ courses: CourseItem[] }>("/faculty/courses"),
      apiFetch<{ badges: BadgeRow[]; quests: QuestRow[] }>("/faculty/badges-and-quests"),
    ]);
    setCourses(coursesRes.courses);
    setQuestCourseId((prev) => prev || coursesRes.courses[0]?.id || "");
    setBadges(engRes.badges);
    setQuests(engRes.quests);
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      apiFetch<{ courses: CourseItem[] }>("/faculty/courses"),
      apiFetch<{ badges: BadgeRow[]; quests: QuestRow[] }>("/faculty/badges-and-quests"),
    ])
      .then(([coursesRes, engRes]) => {
        if (cancelled) return;
        setCourses(coursesRes.courses);
        setQuestCourseId((prev) => prev || coursesRes.courses[0]?.id || "");
        setBadges(engRes.badges);
        setQuests(engRes.quests);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "Faculty or Admin role is required to open the Badge & Quest Studio.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateBadge(e: FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const criteria =
      criteriaType === "RULE_COUNT"
        ? { type: "RULE_COUNT", ruleKey: criteriaRuleKey, minCount: criteriaThreshold }
        : criteriaType === "STREAK_DAYS"
          ? { type: "STREAK_DAYS", minDays: criteriaThreshold }
          : criteriaType === "TOTAL_KM"
            ? { type: "TOTAL_KM", minKm: criteriaThreshold }
            : { type: "TEST_IMPROVEMENT_PCT", minDeltaPct: criteriaThreshold };

    try {
      await apiFetch("/faculty/badges", {
        method: "POST",
        body: JSON.stringify({
          code: badgeCode.trim().toUpperCase(),
          name: badgeName.trim(),
          description: badgeDesc.trim(),
          category: badgeCategory,
          iconKey: badgeIconKey,
          criteria,
        }),
      });
      setNotice(`Badge '${badgeCode.trim().toUpperCase()}' published without deploy.`);
      setBadgeCode("");
      setBadgeName("");
      setBadgeDesc("");
      await loadStudio();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create badge.");
    }
  }

  async function handleCreateQuest(e: FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/faculty/quests", {
        method: "POST",
        body: JSON.stringify({
          code: questCode.trim().toUpperCase(),
          courseId: questCourseId,
          ...(questTopicId ? { topicId: questTopicId } : {}),
          ruleKey: questRuleKey,
          ...(questBadgeId ? { badgeId: questBadgeId } : {}),
          title: questTitle.trim(),
          description: questDesc.trim(),
          targetCount: questTarget,
          rewardXp: questRewardXp,
          active: true,
        }),
      });
      setNotice(`Topic Quest '${questTitle.trim()}' activated for students.`);
      setQuestCode("");
      setQuestTitle("");
      setQuestDesc("");
      await loadStudio();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create quest.");
    }
  }

  const selectedCourse = courses.find((c) => c.id === questCourseId);

  return (
    <StationScene stationBanner="Stationmaster Studio • No-Code Badges & Topic Quests">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              Faculty Quest &amp; Badge Studio
            </h1>
            <p className="text-sm font-medium text-sy-ink/75">
              Design milestone badges, improvement stamps, and syllabus topic quests without code.
            </p>
          </div>
          <Link
            href="/"
            className="sy-ticket-btn bg-white px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
          >
            Back to Lobby
          </Link>
        </div>

        {notice ? (
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-teal/20 p-3 font-display text-sm font-extrabold text-sy-ink">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-hibiscus/15 p-3 font-display text-sm font-extrabold text-sy-hibiscus">
            {error}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          <TicketCard stationCode="QUEST+" routeLabel="Create Topic Quest" tone="saffron">
            <form onSubmit={(e) => void handleCreateQuest(e)} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Quest Code
                  </span>
                  <input
                    required
                    value={questCode}
                    onChange={(e) => setQuestCode(e.target.value)}
                    placeholder="RECURSION_MASTER"
                    className="sy-input mt-1 bg-white"
                  />
                </label>
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Qualifying Action
                  </span>
                  <select
                    value={questRuleKey}
                    onChange={(e) => setQuestRuleKey(e.target.value)}
                    className="sy-input mt-1 bg-white"
                  >
                    <option value="CODING_PROBLEM">Verified Coding Problem</option>
                    <option value="DAILY_QUIZ">Daily Quiz</option>
                    <option value="SUBMIT_ASSIGNMENT">On-Time Homework</option>
                    <option value="ATTEND_CLASS">Class Attendance</option>
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Course Route
                  </span>
                  <select
                    value={questCourseId}
                    onChange={(e) => {
                      setQuestCourseId(e.target.value);
                      setQuestTopicId("");
                    }}
                    className="sy-input mt-1 bg-white"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} • {c.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Syllabus Station (Optional)
                  </span>
                  <select
                    value={questTopicId}
                    onChange={(e) => setQuestTopicId(e.target.value)}
                    className="sy-input mt-1 bg-white"
                  >
                    <option value="">All Topics in Course</option>
                    {(selectedCourse?.topics ?? []).map((t) => (
                      <option key={t.id} value={t.id}>
                        W{t.weekNumber}: {t.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Quest Title
                </span>
                <input
                  required
                  value={questTitle}
                  onChange={(e) => setQuestTitle(e.target.value)}
                  placeholder="Finish all Recursion problems"
                  className="sy-input mt-1 bg-white"
                />
              </label>

              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Description
                </span>
                <textarea
                  required
                  rows={2}
                  value={questDesc}
                  onChange={(e) => setQuestDesc(e.target.value)}
                  placeholder="Solve 5 verified Recursion problems to unlock your stamp."
                  className="sy-input mt-1 bg-white"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Target Count
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={questTarget}
                    onChange={(e) => setQuestTarget(Number(e.target.value))}
                    className="sy-input mt-1 bg-white"
                  />
                </label>
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Reward XP
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={questRewardXp}
                    onChange={(e) => setQuestRewardXp(Number(e.target.value))}
                    className="sy-input mt-1 bg-white"
                  />
                </label>
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Unlock Sticker
                  </span>
                  <select
                    value={questBadgeId}
                    onChange={(e) => setQuestBadgeId(e.target.value)}
                    className="sy-input mt-1 bg-white"
                  >
                    <option value="">None</option>
                    {badges.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <button
                type="submit"
                className="sy-ticket-btn w-full bg-sy-teal px-4 py-2.5 font-display text-sm font-extrabold text-white"
              >
                Publish Topic Quest
              </button>
            </form>
          </TicketCard>

          <TicketCard stationCode="BADGE+" routeLabel="Create Sticker Badge" tone="teal">
            <form onSubmit={(e) => void handleCreateBadge(e)} className="space-y-3">
              <div className="flex items-center gap-4 rounded-2xl border-2 border-sy-ink bg-sy-cream p-3">
                <BadgeStickerSvg
                  iconKey={badgeIconKey}
                  unlocked={true}
                  name={badgeName || "Preview"}
                  size={72}
                />
                <div className="flex-1">
                  <label className="block">
                    <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                      Sticker Artwork
                    </span>
                    <select
                      value={badgeIconKey}
                      onChange={(e) => setBadgeIconKey(e.target.value as BadgeIconKey)}
                      className="sy-input mt-1 bg-white"
                    >
                      {BADGE_ICON_KEYS.map((key) => (
                        <option key={key} value={key}>
                          {key}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Badge Code
                  </span>
                  <input
                    required
                    value={badgeCode}
                    onChange={(e) => setBadgeCode(e.target.value)}
                    placeholder="WEEK3_CLIMBER"
                    className="sy-input mt-1 bg-white"
                  />
                </label>
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Category
                  </span>
                  <select
                    value={badgeCategory}
                    onChange={(e) => setBadgeCategory(e.target.value as BadgeCategoryType)}
                    className="sy-input mt-1 bg-white"
                  >
                    <option value="MILESTONE">Milestone</option>
                    <option value="STREAK">Streak</option>
                    <option value="TOPIC_QUEST">Topic Quest</option>
                    <option value="IMPROVEMENT">Improvement (+%)</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Badge Name
                </span>
                <input
                  required
                  value={badgeName}
                  onChange={(e) => setBadgeName(e.target.value)}
                  placeholder="Summit Climber Stamp"
                  className="sy-input mt-1 bg-white"
                />
              </label>

              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Description
                </span>
                <textarea
                  required
                  rows={2}
                  value={badgeDesc}
                  onChange={(e) => setBadgeDesc(e.target.value)}
                  placeholder="Improved test score by +20% against personal baseline."
                  className="sy-input mt-1 bg-white"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Rule Trigger
                  </span>
                  <select
                    value={criteriaType}
                    onChange={(e) =>
                      setCriteriaType(
                        e.target.value as
                          "RULE_COUNT" | "STREAK_DAYS" | "TOTAL_KM" | "TEST_IMPROVEMENT_PCT",
                      )
                    }
                    className="sy-input mt-1 bg-white"
                  >
                    <option value="RULE_COUNT">Action Count</option>
                    <option value="STREAK_DAYS">Streak Days</option>
                    <option value="TOTAL_KM">Total KM (XP)</option>
                    <option value="TEST_IMPROVEMENT_PCT">Personal Test Gain %</option>
                  </select>
                </label>
                {criteriaType === "RULE_COUNT" ? (
                  <label className="block">
                    <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                      XP Rule Key
                    </span>
                    <select
                      value={criteriaRuleKey}
                      onChange={(e) => setCriteriaRuleKey(e.target.value)}
                      className="sy-input mt-1 bg-white"
                    >
                      <option value="CODING_PROBLEM">CODING_PROBLEM</option>
                      <option value="DAILY_QUIZ">DAILY_QUIZ</option>
                      <option value="SUBMIT_ASSIGNMENT">SUBMIT_ASSIGNMENT</option>
                      <option value="ATTEND_CLASS">ATTEND_CLASS</option>
                      <option value="HELP_PEER">HELP_PEER</option>
                      <option value="CLUB_DAY">CLUB_DAY</option>
                    </select>
                  </label>
                ) : (
                  <div />
                )}
                <label className="block">
                  <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Threshold
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={criteriaThreshold}
                    onChange={(e) => setCriteriaThreshold(Number(e.target.value))}
                    className="sy-input mt-1 bg-white"
                  />
                </label>
              </div>

              <button
                type="submit"
                className="sy-ticket-btn w-full bg-sy-mango px-4 py-2.5 font-display text-sm font-extrabold text-sy-ink"
              >
                Publish Sticker Badge
              </button>
            </form>
          </TicketCard>
        </div>

        <TicketCard
          stationCode={`${quests.length} ACTIVE`}
          routeLabel="Published Quests"
          tone="sky"
        >
          <div className="grid gap-2 md:grid-cols-2">
            {quests.map((q) => (
              <div key={q.id} className="rounded-xl border-2 border-sy-ink bg-white p-3">
                <p className="font-display text-sm font-extrabold text-sy-ink">
                  {q.title}{" "}
                  <span className="text-xs font-bold text-sy-teal">
                    ({q.course.code} • {q.targetCount}x {q.ruleKey} • +{q.rewardXp} km)
                  </span>
                </p>
              </div>
            ))}
          </div>
        </TicketCard>
      </div>
    </StationScene>
  );
}
