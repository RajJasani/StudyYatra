import fs from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { award, DEFAULT_XP_RULES } from "@studyyatra/xp-engine";
import { config as loadDotenv } from "dotenv";
import { loadLevelCurve } from "../src/config/levels.js";
import { LeagueService } from "../src/services/leagueService.js";

loadDotenv({ path: path.resolve(process.cwd(), "../../.env") });
loadDotenv({ path: path.resolve(process.cwd(), ".env") });

const prisma = new PrismaClient();

const CAMPUSES = [
  { code: "MSOT-BLR", name: "MSOT Bengaluru", city: "Bengaluru" },
  { code: "MSOT-PUN", name: "MSOT Pune", city: "Pune" },
  { code: "MSOT-JPR", name: "MSOT Jaipur", city: "Jaipur" },
  { code: "MSOT-HYD", name: "MSOT Hyderabad", city: "Hyderabad" },
] as const;

const SECTION_CODES = ["SEC-A", "SEC-B", "SEC-C"] as const;

const FACULTY_SEED = [
  {
    email: "rajesh.kulkarni@msot.studyyatra.in",
    name: "Prof. Rajesh Kulkarni",
    campusCode: "MSOT-BLR",
    alias: "Kulkarni Stationmaster",
  },
  {
    email: "ananya.iyer@msot.studyyatra.in",
    name: "Dr. Ananya Iyer",
    campusCode: "MSOT-PUN",
    alias: "Iyer Signal Chief",
  },
  {
    email: "vikramaditya.nair@msot.studyyatra.in",
    name: "Prof. Vikramaditya Nair",
    campusCode: "MSOT-JPR",
    alias: "Nair Route Guard",
  },
  {
    email: "meenakshi.rao@msot.studyyatra.in",
    name: "Dr. Meenakshi Rao",
    campusCode: "MSOT-HYD",
    alias: "Rao Express Pilot",
  },
  {
    email: "siddharth.joshi@msot.studyyatra.in",
    name: "Prof. Siddharth Joshi",
    campusCode: "MSOT-BLR",
    alias: "Joshi Track Lead",
  },
  {
    email: "priya.chatterjee@msot.studyyatra.in",
    name: "Dr. Priya Chatterjee",
    campusCode: "MSOT-PUN",
    alias: "Chatterjee Rail Dean",
  },
] as const;

const FIRST_NAMES = [
  "Aarav",
  "Vivaan",
  "Aditya",
  "Vihaan",
  "Arjun",
  "Reyansh",
  "Muhammad",
  "Sai",
  "Arnav",
  "Ayaan",
  "Diya",
  "Ananya",
  "Aadhya",
  "Pari",
  "Myra",
  "Sara",
  "Ira",
  "Navya",
  "Riya",
  "Meera",
  "Karthik",
  "Rohan",
  "Sneha",
  "Tanvi",
  "Ishaan",
] as const;

const LAST_NAMES = [
  "Sharma",
  "Verma",
  "Patel",
  "Reddy",
  "Nair",
  "Iyer",
  "Kulkarni",
  "Deshmukh",
  "Gupta",
  "Mehta",
  "Joshi",
  "Chatterjee",
  "Banerjee",
  "Malhotra",
  "Kapoor",
  "Bhat",
  "Rao",
  "Kaur",
  "Mishra",
  "Agarwal",
] as const;

const RAIL_ALIASES = [
  "Deccan Express",
  "Konkan Passenger",
  "Shatabdi Sprinter",
  "Malabar Mail",
  "Coromandel Flyer",
  "Gomti Voyager",
  "Mandovi Traveller",
  "Nilgiri Railfan",
  "Narmada Explorer",
  "Godavari Commuter",
] as const;

const PYTHON_TOPICS = [
  "Variables, Expressions & Primitive Types",
  "Control Flow & Conditional Branching",
  "Loops & Iteration Patterns",
  "Functions, Parameters & Scope",
  "Lists, Tuples & Slicing",
  "Dictionaries & Sets",
  "String Manipulation & Formatting",
  "File Handling & CSV Processing",
  "Object-Oriented Programming Basics",
  "Exceptions & Defensive Coding",
  "Modules, Virtualenvs & Standard Library",
  "Comprehensions & Mini Automation Project",
] as const;

const DSA_TOPICS = [
  "Asymptotic Complexity (Big-O)",
  "Arrays, Prefix Sums & Two Pointers",
  "Sliding Window Techniques",
  "Recursion & Backtracking",
  "Linked Lists & Fast/Slow Pointers",
  "Stacks & Monotonic Patterns",
  "Queues, Deques & Circular Buffers",
  "Hashing & Frequency Maps",
  "Binary Trees & Traversals",
  "Binary Search Trees & Heaps",
  "Graph Representations, BFS & DFS",
  "Shortest Paths & Intro Dynamic Programming",
] as const;

function utcDate(daysAgo: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo, 9, 0, 0, 0),
  );
}

function utcDateOnly(daysAgo: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo, 0, 0, 0, 0),
  );
}

async function main(): Promise<void> {
  const levelCurve = loadLevelCurve();

  // 1. Platform settings (idempotent)
  const settings = [
    {
      key: "platform_name",
      value: "StudyYatra",
      description: "Display name for the MSOT gamified learning platform",
    },
    {
      key: "design_theme",
      value: "railway-light",
      description: "Default StudyYatra visual theme",
    },
    {
      key: "xp_engine_version",
      value: "1.0.0",
      description: "Server-side XP engine contract version",
    },
    {
      key: "level_curve",
      value: JSON.stringify(levelCurve),
      description: "Configured 6 ticket-class XP thresholds",
    },
  ];

  for (const setting of settings) {
    await prisma.platformSetting.upsert({
      where: { key: setting.key },
      update: { value: setting.value, description: setting.description },
      create: setting,
    });
  }

  // 2. Campuses (4)
  const campusByCode = new Map<string, { id: string; code: string }>();
  for (const c of CAMPUSES) {
    const campus = await prisma.campus.upsert({
      where: { code: c.code },
      update: { name: c.name, city: c.city },
      create: { code: c.code, name: c.name, city: c.city },
    });
    campusByCode.set(c.code, campus);
  }

  // 3. Sections (12 = 4 campuses x 3 sections)
  const sections: { id: string; campusId: string; code: string }[] = [];
  for (const c of CAMPUSES) {
    const campus = campusByCode.get(c.code);
    if (!campus) {
      throw new Error(`Missing seeded campus ${c.code}`);
    }
    for (const secCode of SECTION_CODES) {
      const section = await prisma.section.upsert({
        where: {
          campusId_code: {
            campusId: campus.id,
            code: secCode,
          },
        },
        update: { name: `${c.city} ${secCode}`, cohortYear: 2026 },
        create: {
          campusId: campus.id,
          code: secCode,
          name: `${c.city} ${secCode}`,
          cohortYear: 2026,
        },
      });
      sections.push({ id: section.id, campusId: campus.id, code: secCode });
    }
  }

  // 4. Admin (1)
  const blrCampus = campusByCode.get("MSOT-BLR");
  if (!blrCampus) {
    throw new Error("Missing MSOT-BLR campus");
  }
  const admin = await prisma.user.upsert({
    where: { email: "admin@msot.studyyatra.in" },
    update: {
      name: "Dr. Kavita Deshmukh",
      role: "ADMIN",
      emailVerifiedAt: new Date(),
      onboardingCompleted: true,
    },
    create: {
      email: "admin@msot.studyyatra.in",
      name: "Dr. Kavita Deshmukh",
      role: "ADMIN",
      emailVerifiedAt: new Date(),
      onboardingCompleted: true,
      campusId: blrCampus.id,
      isAnonymous: false,
      displayAlias: "Chief Rail Controller",
      optOutLeaderboard: true,
      lastActiveAt: new Date(),
    },
  });

  // 5. Faculty (6) and FacultySection assignments (2 sections each)
  const facultyUsers: { id: string; email: string }[] = [];
  for (let fIdx = 0; fIdx < FACULTY_SEED.length; fIdx++) {
    const f = FACULTY_SEED[fIdx];
    if (!f) continue;
    const campus = campusByCode.get(f.campusCode);
    if (!campus) {
      throw new Error(`Missing campus ${f.campusCode}`);
    }
    const faculty = await prisma.user.upsert({
      where: { email: f.email },
      update: {
        name: f.name,
        role: "FACULTY",
        campusId: campus.id,
        emailVerifiedAt: new Date(),
        onboardingCompleted: true,
      },
      create: {
        email: f.email,
        name: f.name,
        role: "FACULTY",
        emailVerifiedAt: new Date(),
        onboardingCompleted: true,
        campusId: campus.id,
        isAnonymous: false,
        displayAlias: f.alias,
        optOutLeaderboard: true,
        lastActiveAt: new Date(),
      },
    });
    facultyUsers.push({ id: faculty.id, email: faculty.email });

    const campusSections = sections.filter((s) => s.campusId === campus.id);
    for (const sec of campusSections.slice(0, 2)) {
      await prisma.facultySection.upsert({
        where: {
          facultyId_sectionId: {
            facultyId: faculty.id,
            sectionId: sec.id,
          },
        },
        update: {},
        create: {
          facultyId: faculty.id,
          sectionId: sec.id,
        },
      });
    }
  }

  // 6. Default 8 XP Rules (admin-editable in DB)
  for (const rule of DEFAULT_XP_RULES) {
    await prisma.xpRule.upsert({
      where: { key: rule.key },
      update: {
        label: rule.label,
        amount: rule.amount,
        formula: rule.formula,
        dailyCap: rule.dailyCap,
        perSourceUnique: rule.perSourceUnique,
        enabled: rule.enabled,
        updatedById: admin.id,
      },
      create: {
        key: rule.key,
        label: rule.label,
        amount: rule.amount,
        formula: rule.formula,
        dailyCap: rule.dailyCap,
        perSourceUnique: rule.perSourceUnique,
        enabled: rule.enabled,
        updatedById: admin.id,
      },
    });
  }

  await prisma.xpRule.upsert({
    where: { key: "QUEST_REWARD" },
    update: {
      label: "Topic Quest Completion Reward",
      amount: 50,
      formula: "QUEST_CONFIGURED",
      dailyCap: null,
      perSourceUnique: true,
      enabled: true,
      updatedById: admin.id,
    },
    create: {
      key: "QUEST_REWARD",
      label: "Topic Quest Completion Reward",
      amount: 50,
      formula: "QUEST_CONFIGURED",
      dailyCap: null,
      perSourceUnique: true,
      enabled: true,
      updatedById: admin.id,
    },
  });

  await prisma.xpRule.upsert({
    where: { key: "BATTLE_BONUS" },
    update: {
      label: "Team Battle Completion Bonus",
      amount: 25,
      formula: "BATTLE_CONFIGURED",
      dailyCap: null,
      perSourceUnique: true,
      enabled: true,
      updatedById: admin.id,
    },
    create: {
      key: "BATTLE_BONUS",
      label: "Team Battle Completion Bonus",
      amount: 25,
      formula: "BATTLE_CONFIGURED",
      dailyCap: null,
      perSourceUnique: true,
      enabled: true,
      updatedById: admin.id,
    },
  });

  // 7. Students (200) across the 12 sections
  const studentSeeds: {
    email: string;
    name: string;
    role: "STUDENT";
    emailVerifiedAt: Date;
    onboardingCompleted: boolean;
    campusId: string;
    sectionId: string;
    isAnonymous: boolean;
    displayAlias: string;
    optOutLeaderboard: boolean;
    lastActiveAt: Date;
  }[] = [];

  for (let i = 0; i < 200; i++) {
    const first = FIRST_NAMES[i % FIRST_NAMES.length] ?? "Aarav";
    const last = LAST_NAMES[Math.floor(i / FIRST_NAMES.length) % LAST_NAMES.length] ?? "Sharma";
    const section = sections[i % sections.length];
    if (!section) {
      throw new Error("Missing section during student seeding");
    }
    const num = String(i + 1).padStart(3, "0");
    const aliasPrefix = RAIL_ALIASES[i % RAIL_ALIASES.length] ?? "Deccan Express";
    // Make every 20th student silent for 7 days to support faculty 5+ day silent query testing
    const isSilent = i % 20 === 19;

    studentSeeds.push({
      email: `student.${num}@msot.studyyatra.in`,
      name: `${first} ${last}`,
      role: "STUDENT",
      emailVerifiedAt: utcDate(14),
      onboardingCompleted: true,
      campusId: section.campusId,
      sectionId: section.id,
      isAnonymous: i % 7 === 0,
      displayAlias: `${aliasPrefix} #${num}`,
      optOutLeaderboard: i % 25 === 0,
      lastActiveAt: isSilent ? utcDate(7) : utcDate(i % 3),
    });
  }

  await prisma.user.createMany({
    data: studentSeeds,
    skipDuplicates: true,
  });

  const students = await prisma.user.findMany({
    where: { role: "STUDENT" },
    orderBy: { email: "asc" },
    select: { id: true, email: true, sectionId: true, campusId: true, lastActiveAt: true },
  });

  // 8. Courses (2) & 12-week syllabi
  const leadFaculty1 = facultyUsers[0];
  const leadFaculty2 = facultyUsers[1];
  if (!leadFaculty1 || !leadFaculty2) {
    throw new Error("Missing seeded faculty users");
  }

  const pythonCourse = await prisma.course.upsert({
    where: { code: "PY101" },
    update: {
      title: "Python Fundamentals",
      routeName: "Python Express",
      routeColor: "#FF9F1C",
      facultyId: leadFaculty1.id,
    },
    create: {
      code: "PY101",
      title: "Python Fundamentals",
      routeName: "Python Express",
      routeColor: "#FF9F1C",
      facultyId: leadFaculty1.id,
    },
  });

  const dsaCourse = await prisma.course.upsert({
    where: { code: "DS201" },
    update: {
      title: "Data Structures",
      routeName: "DSA Trunk Line",
      routeColor: "#0FA3B1",
      facultyId: leadFaculty2.id,
    },
    create: {
      code: "DS201",
      title: "Data Structures",
      routeName: "DSA Trunk Line",
      routeColor: "#0FA3B1",
      facultyId: leadFaculty2.id,
    },
  });

  const topicRows: {
    courseId: string;
    weekNumber: number;
    stationCode: string;
    title: string;
    description: string;
    sortOrder: number;
  }[] = [];

  PYTHON_TOPICS.forEach((title, idx) => {
    const week = idx + 1;
    topicRows.push({
      courseId: pythonCourse.id,
      weekNumber: week,
      stationCode: `PY-W${String(week).padStart(2, "0")}`,
      title,
      description: `Week ${week} station on the Python Express route: ${title}.`,
      sortOrder: week,
    });
  });

  DSA_TOPICS.forEach((title, idx) => {
    const week = idx + 1;
    topicRows.push({
      courseId: dsaCourse.id,
      weekNumber: week,
      stationCode: `DS-W${String(week).padStart(2, "0")}`,
      title,
      description: `Week ${week} station on the DSA Trunk Line: ${title}.`,
      sortOrder: week,
    });
  });

  await prisma.topic.createMany({
    data: topicRows,
    skipDuplicates: true,
  });

  const seededTopics = await prisma.topic.findMany({
    where: { courseId: { in: [pythonCourse.id, dsaCourse.id] } },
    orderBy: [{ courseId: "asc" }, { weekNumber: "asc" }],
  });

  // 9. Assignments (2 per course)
  const existingAssignments = await prisma.assignment.count();
  if (existingAssignments === 0) {
    const pyWeek1 = seededTopics.find((t) => t.courseId === pythonCourse.id && t.weekNumber === 1);
    const pyWeek2 = seededTopics.find((t) => t.courseId === pythonCourse.id && t.weekNumber === 2);
    const dsWeek1 = seededTopics.find((t) => t.courseId === dsaCourse.id && t.weekNumber === 1);
    const dsWeek2 = seededTopics.find((t) => t.courseId === dsaCourse.id && t.weekNumber === 2);

    await prisma.assignment.createMany({
      data: [
        {
          courseId: pythonCourse.id,
          topicId: pyWeek1?.id ?? null,
          title: "PY101 Lab 1: Fare Calculator Script",
          dueAt: utcDate(10),
          createdById: leadFaculty1.id,
        },
        {
          courseId: pythonCourse.id,
          topicId: pyWeek2?.id ?? null,
          title: "PY101 Lab 2: Ticket Class Router",
          dueAt: utcDate(3),
          createdById: leadFaculty1.id,
        },
        {
          courseId: dsaCourse.id,
          topicId: dsWeek1?.id ?? null,
          title: "DS201 Lab 1: Complexity Benchmarks",
          dueAt: utcDate(9),
          createdById: leadFaculty2.id,
        },
        {
          courseId: dsaCourse.id,
          topicId: dsWeek2?.id ?? null,
          title: "DS201 Lab 2: Two-Pointer Coach Search",
          dueAt: utcDate(2),
          createdById: leadFaculty2.id,
        },
      ],
    });
  }

  const assignments = await prisma.assignment.findMany({
    orderBy: { createdAt: "asc" },
  });

  // 10. Badges (24 StudyYatra SVG Sticker Badges across Milestone, Streak, Improvement & Topic Quest)
  const badgeSeeds = [
    {
      code: "FIRST_KM",
      name: "Platform Ticket",
      description: "Earned your first 10 verified learning kilometres on StudyYatra.",
      category: "MILESTONE" as const,
      iconKey: "first_km",
      criteriaJson: { type: "TOTAL_KM", minKm: 10 },
    },
    {
      code: "FIRST_QUIZ",
      name: "Signal Starter",
      description: "Completed your very first Daily Quiz stop.",
      category: "MILESTONE" as const,
      iconKey: "first_quiz",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "DAILY_QUIZ", minCount: 1 },
    },
    {
      code: "QUIZ_5",
      name: "Track Regular",
      description: "Completed 5 Daily Quizzes on your weekly route.",
      category: "MILESTONE" as const,
      iconKey: "quiz_5",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "DAILY_QUIZ", minCount: 5 },
    },
    {
      code: "QUIZ_10",
      name: "Ticket Collector",
      description: "Completed 10 Daily Quizzes without missing a beat.",
      category: "MILESTONE" as const,
      iconKey: "quiz_10",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "DAILY_QUIZ", minCount: 10 },
    },
    {
      code: "QUIZ_25",
      name: "Quiz Shatabdi",
      description: "Completed 25 Daily Quizzes across MSOT terms.",
      category: "MILESTONE" as const,
      iconKey: "quiz_25",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "DAILY_QUIZ", minCount: 25 },
    },
    {
      code: "STREAK_3",
      name: "Warm Engine",
      description: "Kept your Train on Time streak rolling for 3 straight days.",
      category: "STREAK" as const,
      iconKey: "streak_3",
      criteriaJson: { type: "STREAK_DAYS", minDays: 3 },
    },
    {
      code: "STREAK_7",
      name: "Punctual Express",
      description: "Kept your Train on Time streak alive for 7 consecutive days.",
      category: "STREAK" as const,
      iconKey: "streak_7",
      criteriaJson: { type: "STREAK_DAYS", minDays: 7 },
    },
    {
      code: "STREAK_14",
      name: "Deccan Flyer",
      description: "Kept a 14-day Train on Time consistency streak.",
      category: "STREAK" as const,
      iconKey: "streak_14",
      criteriaJson: { type: "STREAK_DAYS", minDays: 14 },
    },
    {
      code: "STREAK_30",
      name: "Golden Locomotive",
      description: "Unstoppable 30-day learning streak across the calendar.",
      category: "STREAK" as const,
      iconKey: "streak_30",
      criteriaJson: { type: "STREAK_DAYS", minDays: 30 },
    },
    {
      code: "CHAI_BREAK_SAVER",
      name: "Kulhad Lifesaver",
      description: "Used a Chai Break pass to keep your train on schedule.",
      category: "STREAK" as const,
      iconKey: "chai_break_saver",
      criteriaJson: { type: "FREEZE_USED", minCount: 1 },
    },
    {
      code: "CODING_FIRST",
      name: "First Depot Code",
      description: "Solved your first verified coding problem.",
      category: "MILESTONE" as const,
      iconKey: "coding_first",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "CODING_PROBLEM", minCount: 1 },
    },
    {
      code: "CODING_10",
      name: "Gauge Master",
      description: "Solved 10 verified coding problems.",
      category: "MILESTONE" as const,
      iconKey: "coding_10",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "CODING_PROBLEM", minCount: 10 },
    },
    {
      code: "CODING_50",
      name: "Switchyard Architect",
      description: "Solved 50 verified coding challenges.",
      category: "MILESTONE" as const,
      iconKey: "coding_50",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "CODING_PROBLEM", minCount: 50 },
    },
    {
      code: "PEER_HELPER_1",
      name: "Window Seat Sharer",
      description: "Helped a classmate debug or understand a topic.",
      category: "MILESTONE" as const,
      iconKey: "peer_helper_1",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "HELP_PEER", minCount: 1 },
    },
    {
      code: "PEER_HELPER_10",
      name: "Station Guide",
      description: "Logged 10 verified peer-help sessions.",
      category: "MILESTONE" as const,
      iconKey: "peer_helper_10",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "HELP_PEER", minCount: 10 },
    },
    {
      code: "HOMEWORK_EXPRESS",
      name: "Parcel On Time",
      description: "Submitted 5 assignments strictly before the deadline.",
      category: "MILESTONE" as const,
      iconKey: "homework_express",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "SUBMIT_ASSIGNMENT", minCount: 5 },
    },
    {
      code: "ATTENDANCE_REGULAR",
      name: "Front Bogie Regular",
      description: "Checked into 10 official classes on time.",
      category: "MILESTONE" as const,
      iconKey: "attendance_regular",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "ATTEND_CLASS", minCount: 10 },
    },
    {
      code: "CLUB_PASSENGER",
      name: "Junction Explorer",
      description: "Joined 2 verified campus club activity days.",
      category: "MILESTONE" as const,
      iconKey: "club_passenger",
      criteriaJson: { type: "RULE_COUNT", ruleKey: "CLUB_DAY", minCount: 2 },
    },
    {
      code: "COMEBACK_CHALLENGER",
      name: "Fast Climb Express",
      description: "Improved bi-weekly test score by +15% over your own previous test.",
      category: "IMPROVEMENT" as const,
      iconKey: "comeback_15",
      criteriaJson: { type: "TEST_IMPROVEMENT_PCT", minDeltaPct: 15 },
    },
    {
      code: "COMEBACK_25",
      name: "Turbo Ascent",
      description: "Improved bi-weekly test score by +25% over your own previous test.",
      category: "IMPROVEMENT" as const,
      iconKey: "comeback_25",
      criteriaJson: { type: "TEST_IMPROVEMENT_PCT", minDeltaPct: 25 },
    },
    {
      code: "RECURSION_QUEST",
      name: "Recursion Loop Stamp",
      description: "Finished all Recursion problems in the DSA Trunk Line quest.",
      category: "TOPIC_QUEST" as const,
      iconKey: "recursion_quest",
      criteriaJson: { type: "QUEST_COMPLETION", questCode: "FINISH_RECURSION" },
    },
    {
      code: "PYTHON_TERMINUS",
      name: "Python Express Finisher",
      description: "Completed the Python Express Homework & Quiz quest.",
      category: "TOPIC_QUEST" as const,
      iconKey: "python_terminus",
      criteriaJson: { type: "QUEST_COMPLETION", questCode: "PYTHON_EXPRESS_5" },
    },
    {
      code: "DSA_TERMINUS",
      name: "DSA Trunk Line Stamp",
      description: "Reached 500 verified learning kilometres across routes.",
      category: "TOPIC_QUEST" as const,
      iconKey: "dsa_terminus",
      criteriaJson: { type: "TOTAL_KM", minKm: 500 },
    },
    {
      code: "RAJDHANI_VIP",
      name: "Rajdhani First Class",
      description: "Crossed 1,500 verified kilometres on the StudyYatra map.",
      category: "MILESTONE" as const,
      iconKey: "rajdhani_vip",
      criteriaJson: { type: "TOTAL_KM", minKm: 1500 },
    },
  ];

  const badgeByCode = new Map<string, string>();
  for (const b of badgeSeeds) {
    const savedBadge = await prisma.badge.upsert({
      where: { code: b.code },
      update: {
        name: b.name,
        description: b.description,
        category: b.category,
        iconKey: b.iconKey,
        criteriaJson: b.criteriaJson,
      },
      create: b,
    });
    badgeByCode.set(savedBadge.code, savedBadge.id);
  }

  const recursionTopic = seededTopics.find((t) => t.title.toLowerCase().includes("recursion"));
  const pyTopic1 = seededTopics.find((t) => t.courseId === pythonCourse.id && t.weekNumber === 1);

  const questSeeds = [
    {
      code: "FINISH_RECURSION",
      courseId: dsaCourse.id,
      topicId: recursionTopic?.id ?? null,
      ruleKey: "CODING_PROBLEM",
      badgeId: badgeByCode.get("RECURSION_QUEST") ?? null,
      title: "Finish all Recursion problems",
      description:
        "Complete 5 verified Recursion coding problems to earn the Recursion Loop Stamp.",
      targetCount: 5,
      rewardXp: 50,
      active: true,
    },
    {
      code: "PYTHON_EXPRESS_5",
      courseId: pythonCourse.id,
      topicId: pyTopic1?.id ?? null,
      ruleKey: "DAILY_QUIZ",
      badgeId: badgeByCode.get("PYTHON_TERMINUS") ?? null,
      title: "5-Stop Python Express Sprint",
      description: "Complete 5 Daily Quizzes on your Python route.",
      targetCount: 5,
      rewardXp: 50,
      active: true,
    },
  ];

  for (const q of questSeeds) {
    await prisma.quest.upsert({
      where: { code: q.code },
      update: {
        title: q.title,
        description: q.description,
        targetCount: q.targetCount,
        rewardXp: q.rewardXp,
        badgeId: q.badgeId,
        ruleKey: q.ruleKey,
        topicId: q.topicId,
      },
      create: q,
    });
  }

  // 11. Sample Questions from /data/sample-quiz-banks (110 approved questions across PY101 & DS201)
  const existingQuestions = await prisma.question.count();
  if (existingQuestions === 0) {
    const bankFiles = [
      path.resolve(process.cwd(), "../../data/sample-quiz-banks/python-fundamentals.json"),
      path.resolve(process.cwd(), "../../data/sample-quiz-banks/data-structures.json"),
    ];

    const topicLookup = new Map<string, string>();
    for (const t of seededTopics) {
      const code = t.courseId === pythonCourse.id ? "PY101" : "DS201";
      topicLookup.set(`${code}:${t.weekNumber}`, t.id);
    }

    const questionRows: Prisma.QuestionCreateManyInput[] = [];
    for (const filePath of bankFiles) {
      if (!fs.existsSync(filePath)) continue;
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
        courseCode: string;
        weekNumber: number;
        difficulty: "EASY" | "MEDIUM" | "HARD";
        language: "en" | "hi" | "hinglish";
        prompt: string;
        options: string[];
        correctOptionIndex: number;
        explanation: string;
        explanationHi?: string;
        explanationHinglish?: string;
      }[];

      for (const q of raw) {
        const topicId = topicLookup.get(`${q.courseCode}:${q.weekNumber}`);
        if (!topicId) continue;
        const reviewerId = q.courseCode === "PY101" ? leadFaculty1.id : leadFaculty2.id;
        questionRows.push({
          topicId,
          difficulty: q.difficulty,
          language: q.language,
          prompt: q.prompt,
          optionsJson: q.options as Prisma.InputJsonValue,
          correctOptionIndex: q.correctOptionIndex,
          explanation: q.explanation,
          explanationHi: q.explanationHi ?? null,
          explanationHinglish: q.explanationHinglish ?? null,
          status: "APPROVED",
          source: "MANUAL",
          createdById: reviewerId,
          reviewedById: reviewerId,
          reviewedAt: new Date(),
        });
      }
    }

    if (questionRows.length > 0) {
      await prisma.question.createMany({ data: questionRows });
    }
  }

  // 12. Attendance, Submissions, Bi-Weekly Tests, Streaks, FreezeTokens, and XpEvents (idempotent)
  const attendRule = DEFAULT_XP_RULES.find((r) => r.key === "ATTEND_CLASS");
  const submitRule = DEFAULT_XP_RULES.find((r) => r.key === "SUBMIT_ASSIGNMENT");
  const testRule = DEFAULT_XP_RULES.find((r) => r.key === "BIWEEKLY_TEST");
  if (!attendRule || !submitRule || !testRule) {
    throw new Error("Missing default XP rules");
  }

  const attendanceDates = [utcDateOnly(12), utcDateOnly(10), utcDateOnly(8), utcDateOnly(6)];
  const attendanceData: Prisma.AttendanceRecordCreateManyInput[] = [];
  const submissionData: Prisma.SubmissionCreateManyInput[] = [];
  const testResultData: Prisma.TestResultCreateManyInput[] = [];
  const streakData: Prisma.StreakCreateManyInput[] = [];
  const freezeData: Prisma.FreezeTokenCreateManyInput[] = [];
  const xpEventData: Prisma.XpEventCreateManyInput[] = [];

  for (let idx = 0; idx < students.length; idx++) {
    const student = students[idx];
    if (!student) continue;

    const course = idx % 2 === 0 ? pythonCourse : dsaCourse;
    const marker = idx % 2 === 0 ? leadFaculty1 : leadFaculty2;

    // 4 historical classes per student
    for (let dIdx = 0; dIdx < attendanceDates.length; dIdx++) {
      const sessionDate = attendanceDates[dIdx];
      if (!sessionDate) continue;
      // ~85% attendance; absent students receive NO negative XP
      const present = (idx + dIdx) % 7 !== 0;
      const sourceRef = `${course.code}-${sessionDate.toISOString().slice(0, 10)}`;

      attendanceData.push({
        userId: student.id,
        courseId: course.id,
        sessionDate,
        present,
        sourceRef,
        recordedById: marker.id,
      });

      const decision = award(
        {
          userId: student.id,
          ruleKey: "ATTEND_CLASS",
          sourceType: "ATTENDANCE",
          sourceId: sourceRef,
          verifiedSource: true,
          payload: { present },
        },
        attendRule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      );

      if (decision.awarded) {
        xpEventData.push({
          userId: student.id,
          ruleKey: "ATTEND_CLASS",
          sourceType: "ATTENDANCE",
          sourceId: sourceRef,
          amount: decision.amount,
          status: "ACTIVE",
          createdAt: sessionDate,
        });
      }
    }

    // 2 assignment submissions per student
    const courseAssignments = assignments.filter((a) => a.courseId === course.id);
    for (let aIdx = 0; aIdx < courseAssignments.length; aIdx++) {
      const assignment = courseAssignments[aIdx];
      if (!assignment) continue;
      const onTime = (idx + aIdx) % 5 !== 0;
      const submittedAt = new Date(assignment.dueAt.getTime() + (onTime ? -3600_000 : 7200_000));

      submissionData.push({
        assignmentId: assignment.id,
        userId: student.id,
        submittedAt,
        onTime,
      });

      const decision = award(
        {
          userId: student.id,
          ruleKey: "SUBMIT_ASSIGNMENT",
          sourceType: "SUBMISSION",
          sourceId: assignment.id,
          verifiedSource: true,
          payload: { onTime },
        },
        submitRule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      );

      if (decision.awarded) {
        xpEventData.push({
          userId: student.id,
          ruleKey: "SUBMIT_ASSIGNMENT",
          sourceType: "SUBMISSION",
          sourceId: assignment.id,
          amount: decision.amount,
          status: "ACTIVE",
          createdAt: submittedAt,
        });
      }
    }

    // 1 bi-weekly test result per student (scores ranging from 44% to 98%)
    const scorePercent = 44 + ((idx * 7) % 55);
    const testCode = `${course.code}-T1`;
    const testDate = utcDateOnly(5);

    testResultData.push({
      userId: student.id,
      courseId: course.id,
      testCode,
      title: `${course.title} Bi-Weekly Test 1`,
      scorePercent,
      testDate,
      recordedById: marker.id,
    });

    const testDecision = award(
      {
        userId: student.id,
        ruleKey: "BIWEEKLY_TEST",
        sourceType: "TEST_RESULT",
        sourceId: testCode,
        verifiedSource: true,
        payload: { scorePercent },
      },
      testRule,
      { actionsCompletedToday: 0, duplicateSourceExists: false },
    );

    if (testDecision.awarded) {
      xpEventData.push({
        userId: student.id,
        ruleKey: "BIWEEKLY_TEST",
        sourceType: "TEST_RESULT",
        sourceId: testCode,
        amount: testDecision.amount,
        status: "ACTIVE",
        createdAt: testDate,
      });
    }

    // Streak + 2 Chai Break freeze tokens per student
    const currentStreak = idx % 20 === 19 ? 0 : (idx % 9) + 1;
    streakData.push({
      userId: student.id,
      currentStreak,
      longestStreak: Math.max(currentStreak, 7),
      lastQualifiedDate: currentStreak > 0 ? utcDateOnly(0) : utcDateOnly(7),
      bonusAwardedAtStreak: currentStreak >= 7 ? 7 : 0,
    });

    const currentMonthKey = utcDateOnly(0).toISOString().slice(0, 7);
    freezeData.push(
      {
        userId: student.id,
        monthKey: currentMonthKey,
        grantedReason: "Monthly Chai Break starter allocation",
      },
      {
        userId: student.id,
        monthKey: currentMonthKey,
        grantedReason: "Welcome aboard StudyYatra",
      },
    );
  }

  await prisma.attendanceRecord.createMany({ data: attendanceData, skipDuplicates: true });
  await prisma.submission.createMany({ data: submissionData, skipDuplicates: true });
  await prisma.testResult.createMany({ data: testResultData, skipDuplicates: true });
  await prisma.streak.createMany({ data: streakData, skipDuplicates: true });
  await prisma.xpEvent.createMany({ data: xpEventData, skipDuplicates: true });

  const existingFreezeCount = await prisma.freezeToken.count();
  if (existingFreezeCount === 0) {
    await prisma.freezeToken.createMany({ data: freezeData });
  }

  // 12b. Seed Historical Daily Quiz Attempts, Answers & Struggling Topic Distribution
  const existingQuizCount = await prisma.quizAttempt.count();
  if (existingQuizCount === 0) {
    const approvedQuestions = await prisma.question.findMany({
      where: { status: "APPROVED" },
      include: { topic: { select: { id: true, courseId: true, weekNumber: true } } },
    });
    const questionsByCourseWeek = new Map<string, typeof approvedQuestions>();
    for (const q of approvedQuestions) {
      const k = `${q.topic.courseId}:${q.topic.weekNumber}`;
      const list = questionsByCourseWeek.get(k) ?? [];
      list.push(q);
      questionsByCourseWeek.set(k, list);
    }

    const dailyQuizRule = DEFAULT_XP_RULES.find((r) => r.key === "DAILY_QUIZ");
    const quizXpEvents: Prisma.XpEventCreateManyInput[] = [];

    if (dailyQuizRule) {
      for (let idx = 0; idx < students.length; idx += 1) {
        const student = students[idx];
        if (!student) continue;
        // Skip silent 5+ day students on recent quiz history so 5+ day filter stays realistic
        if (idx % 20 === 19) continue;

        const course = idx % 2 === 0 ? pythonCourse : dsaCourse;
        const quizDate = utcDateOnly(idx % 6);
        const targetWeeks = [1, 2, 3, 4];
        const pickedQuestions = targetWeeks
          .flatMap((w) => questionsByCourseWeek.get(`${course.id}:${w}`)?.slice(0, 1) ?? [])
          .slice(0, 4);

        if (pickedQuestions.length === 0) continue;

        let correctCount = 0;
        const answerPayload = pickedQuestions.map((q, qIdx) => {
          // Deliberately make Week 4 (e.g. Recursion / Functions) harder (~40-45% accuracy)
          const weekNum = q.topic.weekNumber;
          const isCorrect =
            weekNum === 4
              ? (idx + qIdx) % 5 < 2
              : weekNum === 3
                ? (idx + qIdx) % 3 !== 0
                : (idx + qIdx) % 6 !== 0;
          if (isCorrect) correctCount += 1;
          return {
            questionId: q.id,
            userId: student.id,
            selectedIndex: isCorrect ? q.correctOptionIndex : (q.correctOptionIndex + 1) % 4,
            isCorrect,
            responseTimeMs: 4200 + ((idx * 350 + qIdx * 900) % 7000),
            copyPasteDetected: false,
            answeredAt: new Date(quizDate.getTime() + 10 * 3600_000 + qIdx * 15_000),
          };
        });

        await prisma.quizAttempt.create({
          data: {
            userId: student.id,
            courseId: course.id,
            quizDate,
            questionCount: pickedQuestions.length,
            questionIdsJson: pickedQuestions.map((q) => q.id),
            correctCount,
            startedAt: new Date(quizDate.getTime() + 10 * 3600_000),
            completedAt: new Date(quizDate.getTime() + 10 * 3600_000 + 90_000),
            answers: {
              create: answerPayload,
            },
          },
        });

        const sourceRef = `${course.code}-${quizDate.toISOString().slice(0, 10)}`;
        const quizDecision = award(
          {
            userId: student.id,
            ruleKey: "DAILY_QUIZ",
            sourceType: "DAILY_QUIZ",
            sourceId: sourceRef,
            verifiedSource: true,
            payload: { correctCount, totalQuestions: pickedQuestions.length },
          },
          dailyQuizRule,
          { actionsCompletedToday: 0, duplicateSourceExists: false },
        );
        if (quizDecision.awarded) {
          quizXpEvents.push({
            userId: student.id,
            ruleKey: "DAILY_QUIZ",
            sourceType: "DAILY_QUIZ",
            sourceId: sourceRef,
            amount: quizDecision.amount,
            status: "ACTIVE",
            metadata: { correctCount, totalQuestions: pickedQuestions.length },
            createdAt: new Date(quizDate.getTime() + 10 * 3600_000 + 90_000),
          });
        }
      }

      if (quizXpEvents.length > 0) {
        await prisma.xpEvent.createMany({ data: quizXpEvents, skipDuplicates: true });
      }
    }

    // Add 2 AI-generated DRAFT questions awaiting Faculty approval
    const draftTopic = recursionTopic ?? seededTopics[0];
    if (draftTopic) {
      await prisma.question.createMany({
        data: [
          {
            topicId: draftTopic.id,
            difficulty: "MEDIUM",
            language: "en",
            prompt: "Which base case prevents infinite recursion when computing factorial(n)?",
            optionsJson: [
              "n <= 1 returning 1",
              "n == 100 returning 0",
              "n < -1 returning -1",
              "No base case needed",
            ],
            correctOptionIndex: 0,
            explanation: "A base case of n <= 1 stops recursive calls at 0! = 1 and 1! = 1.",
            status: "DRAFT",
            source: "AI",
            createdById: leadFaculty2.id,
          },
          {
            topicId: draftTopic.id,
            difficulty: "HARD",
            language: "hinglish",
            prompt: "Call stack overflow kab trigger hota hai recursive function mein?",
            optionsJson: [
              "Jab base case reach na ho aur frames stack limit exceed kar dein",
              "Jab return value integer ho",
              "Jab function mein sirf 1 parameter ho",
              "Jab loop 2 baar chale",
            ],
            correctOptionIndex: 0,
            explanation: "Missing or unreachable base case fills the call stack.",
            explanationHinglish: "Agar base case hit na ho toh call stack bhar jaata hai.",
            status: "DRAFT",
            source: "AI",
            createdById: leadFaculty2.id,
          },
        ],
      });
    }
  }

  // 12c. Initial Weekly Railway Zone brackets (~20 similar-level students per zone)
  const leagueService = new LeagueService(prisma);
  await leagueService.runWeeklyLeagueRollover();

  // 13. Starter Live Station vs Station Battle (MSOT-BLR SEC-A vs SEC-B)
  const existingBattles = await prisma.battle.count();
  if (existingBattles === 0) {
    const blrSections = sections.filter((s) => s.campusId === blrCampus.id).slice(0, 2);
    if (blrSections.length === 2 && blrSections[0] && blrSections[1]) {
      const startsAt = new Date(Date.now() - 60 * 60 * 1000);
      const endsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const battle = await prisma.battle.create({
        data: {
          title: "Bengaluru Inter-Platform Coding Sprint",
          battleType: "SECTION_VS_SECTION",
          status: "LIVE",
          problemType: "CODING",
          ruleKey: "CODING_PROBLEM",
          problemSetJson: [
            { id: "two-sum-express", title: "Two-Sum Express Pair", difficulty: "EASY" },
            { id: "recursion-rail", title: "Recursive Signal Router", difficulty: "MEDIUM" },
            { id: "dp-terminus", title: "Minimum Track Hops", difficulty: "HARD" },
          ],
          createdById: admin.id,
          startsAt,
          endsAt,
        },
      });
      await prisma.battleTeam.createMany({
        data: blrSections.map((sec) => ({
          battleId: battle.id,
          teamKey: `MSOT-BLR-${sec.code}`,
          teamName: `MSOT-BLR • Bengaluru ${sec.code}`,
          sectionId: sec.id,
          campusId: sec.campusId,
          eligibleCount: Math.floor(200 / 12),
        })),
      });
    }
  }

  // 14. Refresh Dashboard Materialized Views so analytics reflect all seeded history
  await prisma.$executeRawUnsafe(
    'REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_section_daily_activity"',
  );
  await prisma.$executeRawUnsafe(
    'REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_section_topic_accuracy"',
  );
  await prisma.$executeRawUnsafe('REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_student_xp_summary"');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error("Failed to seed database:", error);
    await prisma.$disconnect();
    process.exit(1);
  });
