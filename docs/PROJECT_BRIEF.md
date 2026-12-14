# StudyYatra — Project Brief

**Project:** StudyYatra — a gamified learning platform for MSOT students.

## 1. Principles
- **Learning first:** every XP maps to a real learning action, no points for idle clicks.
- **Fair and inclusive:** a student who is behind can still win via personal bests, leagues, improvement badges.
- **Separate from grades:** game points never change official marks; official marks may feed XP, never the reverse.

## 2. Must-Have Features
1. Student profile with level, XP total and full XP history.
2. Admin-configurable XP rules engine stored in the DB.
3. Daily quiz of 3-5 questions from the week's syllabus topics, from a faculty-uploaded bank or AI-generated and faculty-approved.
4. Streaks with limited freeze days.
5. Badges and quests: topic quests, milestone badges, improvement badges.
6. Weekly leagues of about 20 similar-level students with promotion/relegation, plus batch and campus boards, with anonymous mode.
7. Team battles section vs section and campus vs campus with a live scoreboard.
8. Faculty dashboard: class engagement, struggling topics, students silent for 5+ days.
9. Anti-gaming: quiz rate limits, copy-paste and answer-sharing detection, admin audit of XP spikes.

## 3. Stretch Goals
- LeetCode/Codeforces/GitHub verified practice
- Boss battles
- Rewards store
- AI study buddy that never leaks future answers
- Hindi/Hinglish explanations

## 4. XP Economy
| Action | XP Rule | Cap / Source Constraint |
| --- | --- | --- |
| Attend class | 10 | per class, official attendance only |
| Submit classwork/homework on time | 20 | per assignment |
| Daily quiz | 15 + 5 per correct | once/day |
| Bi-weekly test | score% / 2 | per test |
| Verified coding problem | 10 / 20 / 40 (easy / medium / hard) | max 10/day |
| Club day | 25 | per verified day |
| 7-day streak bonus | 50 | once per streak |
| Help a peer | 15 | max 3/day |

## 5. Design Rules
- Every XP source verifiable from MSOT data or the platform.
- No negative points for absence.
- No public shaming.
- Leaderboards reset weekly/monthly.
- Opt-out of public leaderboards without losing features.
- Faculty override can void XP with a logged reason.

## 6. Scale Requirements
- 1,000+ students across 4 campuses with live boards.
- Team battle with 300 simultaneous submitters, scoreboard update under 2 seconds, no lost submissions.
- Load tests at 100/300/500 concurrent users reporting p95 latency and error rate.

## 7. Testing Evidence
- XP correctness for 10 scripted students.
- At least 5 cheating attempts and how each is caught.
- 50 generated questions reviewed by faculty.
- 2-week engagement pilot.
- Fairness proof that a bottom-quartile student can earn promotions and badges in a week.
- Privacy proof that anonymous mode hides identity on every leaderboard and export.

## 8. Deliverables
- GitHub repo with README and one-command setup.
- Live demo link or 5-minute video.
- Game design document (max 3 pages).
- Sample quiz bank for 2 subjects.
- Test Report, pilot results and load test results.

## 9. Judging Weights
| Criterion | Weight |
| --- | --- |
| Game design | 25% |
| Fun/UX | 20% |
| Fairness and anti-gaming | 20% |
| Faculty dashboard | 10% |
| Testing/pilot/scalability | 15% |
| Code quality/docs | 10% |
