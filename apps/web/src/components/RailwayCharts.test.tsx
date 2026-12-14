import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RailwayActivityTrack, RailwayStruggleMap } from "./RailwayCharts";

describe("StudyYatra Railway Map Charts & Heatmap", () => {
  it("renders struggling and smooth stations with StudyYatra theme labels", () => {
    render(
      <RailwayStruggleMap
        stations={[
          {
            courseId: "c1",
            courseCode: "PY101",
            routeName: "Python Express",
            routeColor: "#FF9F1C",
            topicId: "t1",
            weekNumber: 1,
            stationCode: "PY-W01",
            title: "Variables & Primitive Types",
            totalAnswers: 20,
            correctAnswers: 18,
            accuracyPct: 90,
            status: "SMOOTH",
          },
          {
            courseId: "c2",
            courseCode: "DS201",
            routeName: "DSA Trunk Line",
            routeColor: "#0FA3B1",
            topicId: "t4",
            weekNumber: 4,
            stationCode: "DS-W04",
            title: "Recursion & Backtracking",
            totalAnswers: 25,
            correctAnswers: 10,
            accuracyPct: 40,
            status: "STRUGGLING",
          },
        ]}
      />,
    );

    expect(screen.getByText(/Python Express \(PY101\)/i)).toBeInTheDocument();
    expect(screen.getByText(/DSA Trunk Line \(DS201\)/i)).toBeInTheDocument();
    expect(screen.getByText("PY-W01")).toBeInTheDocument();
    expect(screen.getByText("DS-W04")).toBeInTheDocument();
    expect(screen.getByText("90%")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText(/Selected Station • DS201 • Week 4/i)).toBeInTheDocument();
  });

  it("renders 14-day railway signal activity pillars", () => {
    render(
      <RailwayActivityTrack
        totalStudents={30}
        points={[
          { dateKey: "2026-12-13", activeStudents: 18, quizCompletions: 12, totalXp: 540 },
          { dateKey: "2026-12-14", activeStudents: 22, quizCompletions: 16, totalXp: 720 },
        ]}
      />,
    );

    expect(screen.getByText("Roster Capacity: 30")).toBeInTheDocument();
    expect(screen.getByLabelText("2026-12-14 active students 22")).toBeInTheDocument();
    expect(screen.getByLabelText("2026-12-14 quiz completions 16")).toBeInTheDocument();
  });
});
