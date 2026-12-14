# StudyYatra — Anti-Gaming Verification & Cheat Simulation Report

Generated: 2026-12-14T11:21:04.099Z
Total Integrity Flags Recorded: 7 | AuditLog Entries: 9

| Attempt                                                | How It Was Caught                                                                      | Result                                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1. Quiz spam burst & 320ms bot answer                  | Redis user/IP/device rate limiter + sub-2000ms FAST_RESPONSE detector                  | Blocked burst (HTTP 429=true), fast answer flagged (200, AuditLog + IntegrityFlag recorded)                      |
| 2. Shared wrong answers (4 students, 12s window)       | Wrong-answer temporal cluster detector (detectAnswerSharingClusters)                   | Flagged 1 collusion cluster of 4 students in IntegrityFlag & AuditLog                                            |
| 3. Copy-pasted & identifier-renamed code               | Normalized AST-token 3-gram Jaccard similarity detector (>= 80% threshold)             | Flagged similarity=100%, IntegrityFlag created                                                                   |
| 4. Fake LeetCode Hard claim (unsolved in API)          | Bio ownership proof + platform Accepted-solve verification (CodingVerificationService) | Rejected HTTP 400 (0 XP awarded), logged FAKE_CODING_CLAIM                                                       |
| 5. Duplicate official class attendance claim           | XP Engine idempotency check + DB UNIQUE(userId, ruleKey, sourceType, sourceId)         | First=+10 XP, replay rejected (DUPLICATE_SOURCE)                                                                 |
| 6. Peer-help farming (6 claims) + 240 XP anomaly spike | XP Engine 3/day cap + 14-day z-score spike audit + Faculty Void Override               | Blocked 3/6 peer-helps; spike z=14.76 flagged, voided (total=260 km, neutral notice="Route Adjustment Recorded") |
