# StudyYatra — Design System

## 1. Theme & Metaphor: The Indian Railway Learning Journey

StudyYatra frames academic progress as a memorable, warm, tactile train journey across India. Every core game concept maps directly to a railway metaphor:

| Platform Concept      | StudyYatra Metaphor    | UI Representation                                                                                  |
| --------------------- | ---------------------- | -------------------------------------------------------------------------------------------------- |
| Subject               | **Route**              | Named rail line (e.g., _DSA Express_, _DBMS Trunk Line_) with distinct line colour                 |
| Topic                 | **Station**            | Stop along a route track with station code, milepost, and completion stamp                         |
| XP                    | **Kilometres (`km`)**  | Distance travelled (e.g., `1,420 km`), shown on odometer/ticket stubs                              |
| Level                 | **Ticket Class**       | Progression tiers: **General → Sleeper → 3AC → 2AC → 1AC → Rajdhani**                              |
| Streak                | **Train on Time**      | Consecutive on-schedule days shown as a punctual signal / green departure board                    |
| Streak Freeze         | **Chai Break**         | Limited pause token styled as a kulhad chai ticket stamp                                           |
| Leagues               | **Railway Zones**      | Weekly ~20-student brackets grouped into regional/zonal divisions with promotion/relegation tracks |
| Team Battle           | **Station vs Station** | Section vs Section / Campus vs Campus live duel scoreboard styled like a junction departure board  |
| Boss Battle (Stretch) | **Tatkal Rush**        | Timed high-intensity challenge window styled like a Tatkal booking countdown                       |

---

## 2. Colour Palette (Light Theme by Default)

StudyYatra uses a **warm daylight paper-and-enamel palette**. Light theme is the default and primary experience; never default to dark mode.

| Token           | Name         | Hex       | Role & Usage                                                                                  |
| --------------- | ------------ | --------- | --------------------------------------------------------------------------------------------- |
| `--sy-cream`    | **Cream**    | `#FFF6E5` | Primary page canvas, ticket body background, warm paper surface                               |
| `--sy-ink`      | **Ink**      | `#1D2B53` | Primary typography, thick card borders, hard offset shadows, doodle linework                  |
| `--sy-saffron`  | **Saffron**  | `#FF9F1C` | Primary CTA buttons, active route accents, Rajdhani/milestone highlights                      |
| `--sy-teal`     | **Teal**     | `#0FA3B1` | Secondary actions, verified status, "Train on Time" streak indicators, route tracks           |
| `--sy-mango`    | **Mango**    | `#FFD23F` | XP/km pills, sticker badge backgrounds, promotion zone highlights (always pair with Ink text) |
| `--sy-hibiscus` | **Hibiscus** | `#EF476F` | Alerts, Tatkal rush timers, team battle rival accent, relegation warning                      |
| `--sy-sky`      | **Sky**      | `#6EC6FF` | Station markers, info callouts, chai-break freeze badges, subtle card tints                   |

### Surface & Contrast Rules

- **Elevated paper / card fill:** `#FFFFFF` or `#FFFDF8` against `--sy-cream` (`#FFF6E5`) canvas so ticket edges pop cleanly.
- **Text contrast:** Always use `--sy-ink` (`#1D2B53`) on `#FFF6E5`, `#FFFFFF`, `#FFD23F`, and `#6EC6FF`. Use `#FFFFFF` or `#1D2B53` on `#0FA3B1` and `#EF476F` (verify WCAG AA ≥ 4.5:1 for body text; prefer `#1D2B53` on `#FF9F1C` and `#FFD23F` for crisp legibility).
- **No murky greys:** Use tinted ink opacity (`rgba(29, 43, 83, 0.72)` for secondary text, `rgba(29, 43, 83, 0.12)` for subtle dividers).

---

## 3. Typography

Load both families from Google Fonts (with local fallbacks):

- **Display & Headings — `Baloo 2`** (`600`, `700`, `800`)
  - Used for page titles, station names, ticket class headers, XP (`km`) counters, scoreboard digits, and sticker labels.
  - Use `font-variant-numeric: tabular-nums` on all XP counters, timers, ranks, and league tables.
- **Body & UI — `Nunito`** (`500`, `600`, `700`, `800`)
  - Used for quiz questions, explanations, faculty tables, form inputs, timestamps, and microcopy.

### Type Scale

| Role                       | Font      | Size / Line-Height          | Weight |
| -------------------------- | --------- | --------------------------- | ------ |
| Hero / Route Title         | `Baloo 2` | `2rem` (32px) / `1.15`      | `800`  |
| Section / Station Heading  | `Baloo 2` | `1.375rem` (22px) / `1.25`  | `700`  |
| Card Title / Ticket Header | `Baloo 2` | `1.125rem` (18px) / `1.3`   | `700`  |
| KPI / Odometer Number      | `Baloo 2` | `1.75rem` (28px) / `1.1`    | `800`  |
| Body Copy                  | `Nunito`  | `1rem` (16px) / `1.5`       | `600`  |
| Metadata / Stamp Label     | `Nunito`  | `0.8125rem` (13px) / `1.35` | `700`  |

---

## 4. Visual Signature & Core Primitives

### A. Thick Rounded Borders & Hard Offset Shadows

Every interactive card, button, pill, and badge uses crisp ink framing instead of soft blur shadows:

- **Border:** `2.5px solid #1D2B53` (or `3px solid #1D2B53` on primary tickets and CTAs)
- **Radius:** `16px` for cards/tickets, `12px` for inputs/buttons, `9999px` for pills/stickers
- **Hard offset shadow:**
  - Card default: `4px 4px 0px #1D2B53`
  - Large feature / modal / ticket: `6px 6px 0px #1D2B53`
  - Button rest: `3px 3px 0px #1D2B53`
  - Button hover/active press: translate `(2px, 2px)` and reduce shadow to `1px 1px 0px #1D2B53` for tactile mechanical feedback.

### B. Ticket-Style Cards with Perforated Edges

Primary learning units (Daily Quiz pass, Student Rail Pass profile, Chai Break freeze token, Station Quest card) are styled as **printed railway tickets**:

- **Perforation divider:** A dashed horizontal or vertical rule (`border-top: 2px dashed rgba(29, 43, 83, 0.35)`) separating the main ticket body from its stub/action footer, flanked by **half-circle punch cutouts** (`#FFF6E5` matching the canvas behind the card) on the left and right edges.
- **Station/Route header strip:** Coloured top band (`--sy-saffron`, `--sy-teal`, or `--sy-mango`) with station code badge (e.g., `STN-04`), ticket class tag, and serial/date stamp.
- **Stub footer:** Displays `km` reward, verification source, or action button.

### C. Doodle Icons

- Custom hand-drawn-feel SVG icons (`2px`–`2.5px` rounded stroke in `--sy-ink`, `stroke-linecap="round"`, `stroke-linejoin="round"`) with occasional two-tone fills from the StudyYatra palette (e.g., locomotive, signal flag, kulhad chai cup, whistle, station bell, luggage tag, rail map pin).
- Keep icon shapes bold, friendly, and readable at `20px`–`32px`.

### D. Sticker Badges

- Achievements, milestone stamps, topic quests, and improvement badges look like **die-cut luggage stickers and railway ink stamps**:
  - Thick `#FFFFFF` outer halo + `2.5px solid #1D2B53` outline + slight playful tilt (`-3deg` to `+3deg` on showcase grids, straightening on hover).
  - Never use generic glossy 3D orbs or muted grey badges for unlocked items; locked stickers appear as dashed-outline stamp silhouettes with clear unlock progress.

---

## 5. Ticket Class Progression (Levels)

Visual hierarchy for student levels along the StudyYatra journey:

| Level Tier | Ticket Class | Visual Accent                  | Badge Motif                       |
| ---------- | ------------ | ------------------------------ | --------------------------------- |
| Tier 1     | **General**  | `--sy-cream` + `--sy-ink`      | Paper unreserved ticket           |
| Tier 2     | **Sleeper**  | `--sy-sky`                     | Blue sleeper berth tag            |
| Tier 3     | **3AC**      | `--sy-teal`                    | Teal AC coach badge               |
| Tier 4     | **2AC**      | `--sy-mango`                   | Gold-mango express pass           |
| Tier 5     | **1AC**      | `--sy-saffron`                 | Saffron first-class crest         |
| Tier 6     | **Rajdhani** | `--sy-hibiscus` + `--sy-mango` | Flagship Rajdhani locomotive seal |

---

## 6. Layout & Component Rules

- **Single clear hierarchy per screen:** Student home leads with today's journey status (Train on Time streak, Daily Quiz ticket, current Route & Station progress, active Railway Zone rank).
- **No public shaming in leaderboards:** Anonymous mode replaces student identity with a generated train/traveller alias and ticket icon everywhere (UI boards, battle logs, and exports). Bottom zones emphasize personal bests and improvement rather than red "loser" callouts.
- **Responsive clarity:** Ticket cards stack cleanly on mobile (`360px+`) and expand into multi-column station boards on desktop (`1280px+`).
- **Real domain copy only:** Every prototype, seed, and test state must use realistic MSOT subjects, topics, and student/campus data.

---

## 7. Forbidden Design Patterns (Strict)

Never ship any of the following in StudyYatra UI, docs, or assets:

1. **Purple-blue gradients** (no neon SaaS/AI purple-indigo gradients anywhere).
2. **Glassmorphism** (no frosted-glass `backdrop-filter: blur(...)` translucent panels).
3. **Generic stock illustrations** (no corporate flat-vector stock people or clip art; use StudyYatra doodle icons, rail maps, and sticker badges).
4. **Lorem ipsum** (no placeholder Latin text anywhere in components, seeds, or screenshots).
