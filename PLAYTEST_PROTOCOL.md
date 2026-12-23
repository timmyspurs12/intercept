# INTERCEPT//01 — Human Playtest Protocol

**Purpose:** preparation for real human playtesting (Round 6). This document
and `PLAYTEST_LOG_TEMPLATE.csv` are templates only — **no playtest has been
run yet, and no participant feedback exists yet.** Do not fill in invented
results.

**Scope rules for the playtest session itself:**

- Do not change application code, gameplay mechanics, challenge generation,
  scoring constants, or difficulty constants during playtesting.
- Do not coach players on strategies or heuristics (see §1).
- Record what happens; classify problems only using §10.
- Any proposed balancing change is written up in §11 for a later, separate
  decision — it is not applied on the booth.

**Build identification (administrator completes before the first participant):**

| Field | Value (fill in at session) |
|---|---|
| Date / session start time | |
| Build served (e.g. `npm run build` + `dist/` preview, or deployed URL) | |
| URL used | |
| Device(s) used | |
| Browser(s) + version | |
| Sound default for session | ☐ On ☐ Off (change only if a participant asks; note it) |
| Observer name/role (staff only — never a participant identifier) | |
| Offline checklist (§9) done first? | ☐ Pass ☐ Fail ☐ Blocked — details in §9 notes |

---

## 1. First-time player instructions

Give these instructions **once, before Run 1 only**, in this order:
(1) show the title screen so the player can see the three-step how-to,
(2) read the script below verbatim (or paraphrase only if the player asks
you to repeat a part), (3) answer control questions only ("which key?")
and log any explanation you had to give as assistance (§4).

### In-app tutorial (Round 17 onwards)

On first visit the game now automatically opens its beginner tutorial
(4 illustrated steps + unscored practice) **before the player's first
scored run**. Handle it consistently:

- Let the first-time participant **complete or skip** the in-app
  tutorial at their own pace. Do not coach beyond it: no extra
  prediction tactics, bounce explanations, or "next node" hints from
  the administrator — the tutorial itself is the only teaching. (The
  no-coaching rule below applies unchanged; anything you do explain
  beyond the script/tutorial is **assistance**, recorded per §4.)
- **Record the outcome in the session header** (alongside Device
  Category and Input Method, §2/§3): `Tutorial: completed` or
  `Tutorial: skipped`. If the participant later reopens it via
  **How to Play** on the title screen, note that as a replay — it is
  not assistance unless you explained beyond the tutorial.
- The verbatim script below remains the administrator's recap for
  controls/goal (use it if the tutorial was skipped or the player
  asks) — never as a substitute for letting the tutorial run, and
  never with added prediction coaching.
- **P01's results remain a pre-tutorial baseline.** Do not rewrite or
  relabel them; post-tutorial participants are compared against P01
  as baseline only.

### Verbatim script (~45 seconds)

> "This is INTERCEPT. It's a 75-second game on a 4-by-4 grid.
>
> Watch the cyan signal. It steps from node to node in a straight line —
> horizontal, vertical, or diagonal — and when it reaches a wall it bounces
> back. After a few steps it disappears.
>
> Your job: click or tap the node where the signal would have gone next —
> or press the key printed on that node. You only have a short window to
> call it, shown on screen.
>
> A correct call scores points — faster calls score more, and streaks of
> correct calls multiply your points. A wrong call, or running out of that
> short window, costs one of your three integrity points and resets your
> streak. The run ends when the 75 seconds are up, or when you lose all
> three integrity points.
>
> Later in the run an amber diamond signal may appear. That is a decoy —
> always follow the cyan signal only.
>
> At the end you'll see your score, accuracy, median call time and best
> streak. There is no account and nothing leaves this device.
>
> Play as many calls as you can. Ready? Press **Start run** when you're ready."

### Rules for the administrator giving instructions

- ✅ Explain controls, the goal, integrity, and the decoy if asked.
- ✅ Repeat the script if the player asks.
- ❌ Do **not** demonstrate a practice call, and do not explain wall-bounce
  prediction tactics ("it will come back to…"), step-counting tricks, or
  where answers tend to be. Coaching would contaminate Run 1 (first-time
  behaviour) and Runs 2–3 (learning curve).
- ❌ Do not promise a results-screen explanation beyond: "that screen shows
  your score and stats, and lets you save an optional 3-character tag."
  During playtests, ask the player to use the neutral tag given in §3 or
  to skip saving — decide which before the session and keep it consistent.
- If the player had to be explained something beyond the script, that is
  **assistance** — record it (§4), don't hide it.

---

## 2. Three-run testing procedure (per participant)

One participant = one Participant ID (§3) = three runs on the **same device
category and same input method** (mouse *or* keyboard *or* touch — see §6–§7).
Do not switch input method mid-participant; use a new participant/session
for a different input method so the Run 1→3 learning curve stays comparable.

| Step | Action | Timing / notes |
|---|---|---|
| 0 | Assign Participant ID, record device category in session header | Before any play |
| 1 | In-app tutorial completed or skipped (record outcome in session header, §1); title screen visible. Deliver §1 instructions once | ~1 min + tutorial |
| 2 | **Run 1 (cold):** participant starts the run themselves. Observer stays silent except for technical help. Observe with §5 sheet | Run = 75s max + countdown |
| 3 | Results screen: observer reads & records §4 metrics immediately, before any discussion. Ask replay willingness (§4) verbatim, record answer | ~1 min |
| 4 | Neutral prompts Q1–Q2 (Appendix A). No coaching, no strategy hints | ~1 min |
| 5 | Short break. No practice, no watching others' runs if avoidable | 2 min |
| 6 | **Run 2:** same instructions status as Run 1 — no re-instruction unless asked (an explanation = assistance). Participant starts | Same as Run 1 |
| 7 | Record metrics + replay willingness + Q1–Q2 | ~2 min |
| 8 | Short break | 2–5 min |
| 9 | **Run 3:** as Run 2 | Same |
| 10 | Record metrics + replay willingness | ~1 min |
| 11 | Final questions Q3–Q6 (Appendix A). Thank participant, stop recording notes about identity | ~3–5 min |

Total ≈ 12–15 minutes per participant.

**Run restart rules (technical faults only):**

- If the software faults before the participant's first scored call, the run
  may be restarted once; record the fault in `ObservedProblems` and keep
  the restarted run as that run number.
- If a fault occurs after scored calls, stop the protocol for that run:
  record what exists, set `CompletionStatus` per §4, and note the fault.
  Do not silently discard or replace the row.
- If the participant withdraws, stop, record `Withdrawn`, and do not chase
  the remaining runs.
- Participant-initiated abort (Esc / closing the tab) is recorded, not
  argued with: `CompletionStatus = Aborted-operator` or `Aborted-hidden-tab`
  as applicable (see §4).

---

## 3. Anonymous participant identification

- Assign IDs sequentially per session: `P01`, `P02`, `P03`, … One ID per
  human, reused across that human's three runs. Never reuse an ID within a
  session, even if a participant leaves early.
- The ID must **not** encode a name, initials, age, or any personal trait,
  and must not be the player's leaderboard tag.
- `PLAYTEST_LOG_TEMPLATE.csv` contains no name/contact columns — keep it
  that way. If operational notes elsewhere link an ID to a person (e.g. a
  consent form), store that separately from the log and never merge it in.
- Leaderboard tags: a 3-character tag a player chooses could be identifying
  (initials/nickname). For playtests, either (a) skip saving scores, or
  (b) ask the player to enter the neutral session tag agreed in §1
  (e.g. their Participant ID, or `TST`). **Never copy a tag value into the
  CSV** — the log has no tag column by design.
- Report results only in aggregate (by run number / device category), never
  in a way that singles out a participant's row alongside anything personal.

---

## 4. Exact metrics to record

One CSV row per run. Copy `PLAYTEST_LOG_TEMPLATE.csv` to a new file per
session (e.g. `playtest-log-YYYY-MM-DD.csv`) — edit the copy, never the
template. Free-text cells containing commas must be wrapped in double quotes.

| CSV column | Source | Exact definition / format |
|---|---|---|
| `Participant ID` | Administrator | `P01`, `P02`, … (§3). Same ID on all 3 rows for one person |
| `Device Category` | Administrator | Controlled vocabulary: `Desktop-Mouse`, `Desktop-Keyboard`, `Touch-Tablet`, `Touch-Phone`, or `Other` (explain in `ObservedProblems`) |
| `Run Number` | Administrator | `1`, `2`, or `3` |
| `Score` | Results screen | Total points, whole number as displayed. Leave blank only if no results screen was reached (then explain in `ObservedProblems`) |
| `Accuracy` | Results screen | Whole percent as displayed (e.g. `73`), where accuracy = correct ÷ attempts and attempts = correct + wrong + timeouts |
| `Median Response Time (ms)` | Results screen | "Median call" as displayed, in milliseconds. Note: this is the median of **correct-call** response times only (measured from the signal hiding to the call); it is `—`/blank when there were no correct calls |
| `Best Streak` | Results screen | Longest run of consecutive correct calls in this run, whole number |
| `Incorrect Calls` | Results + observer tally | Wrong calls **plus** timeouts (each costs 1 integrity). Observer splits wrong/timeout on the §5 sheet if they can; the CSV records the sum |
| `Completion Status` | Observer | Exactly one of: `Completed-time` (75 s elapsed), `Completed-integrity` (lost all 3 integrity), `Aborted-operator` (Esc/participant quit), `Aborted-hidden-tab` (tab/app hidden mid-run), `Incomplete-technical` (fault stopped the run), `Withdrawn` |
| `Replay Willingness` | Participant, asked immediately after results | Integer 1–5 answering the verbatim question in Appendix A. 1 = definitely not, 3 = neutral/maybe, 5 = would play again right now. Record the number the participant gives; do not round a hesitant answer up |
| `Assistance Required` | Observer | `Y` or `N`. `Y` if anyone explained controls/rules/mechanic beyond the §1 script, operated the device for the participant, or recovered a technical fault for them. Describe *what* in `ObservedProblems` |
| `ObservedProblems` | Observer (§5 sheet) | Short factual notes: what happened, when (early/late in run), on which device. Separate facts from guesses (see §10). Write `None observed` rather than leaving blank |
| `Additional Feedback` | Participant | Short verbatim-ish quote or close paraphrase, prefixed `Q:` for between-run answers or `Final:` for post-Run-3 answers. No names |

**Derived values (compute in §11, do not add columns mid-session):**
per-participant Run 1→3 score/accuracy change; median score and accuracy
per run number; share of runs ending `Completed-time` vs
`Completed-integrity`; timeout share of incorrect calls (from §5 tallies);
replay-willingness distribution; assistance rate.

---

## 5. Structured observation sheet

One sheet per participant (all three runs) or per run — keep the same layout.
Tick/tally during play; write facts, not interpretations. Prompt questions
for the observer are in italics — the ticks are what get reported.

**Header:** Participant ID ___ · Device category ___ · Browser/device ___
· Sound on/off ___ · Observer ___ · Date/time ___

### Per run (repeat ×3)

Run #: ___ · Started run themselves? ☐ Yes ☐ Needed help ☐

Comprehension & behaviour (tally/text):

- ☐ Looked at title-screen how-to before/during instructions
- ☐ Asked what to do / asked which input to use (Assistance = Y if explained)
- ☐ Hesitated before first call; froze/stared after signal hid (tally ___)
- ☐ Called before signal hid / guessed early (tally ___)
- ☐ Timed out with no call (tally ___ — these are the timeouts in §4)
- ☐ Wrong-node calls: corner ___ · edge ___ · centre ___ (rough position tally)
- ☐ Chose the node the signal just left (previous shown node) — tally ___
- ☐ Followed the amber decoy instead of cyan (tally ___; late run only)
- ☐ Miscounted steps / said it "moved differently than expected" (note wording)
- ☐ Surprised by wall bounce (said so, pointed, laughed, re-read screen)
- ☐ Frustration signs: sigh, comments, faster/guessier play after a miss
- ☐ Delight/engagement signs: comments, asked score, asked to replay unprompted
- ☐ Input slips: intended node missed, key hunted for, double-tap
- ☐ Looked away from screen / lost the signal (tracking lost)

End of run:

- ☐ Participant read results screen unaided / ☐ needed stats explained
- ☐ Saved a score with neutral tag / ☐ skipped saving (per §1 decision)
- Complaints or praise (verbatim, short):

Faults seen (freeze, wrong feedback, double-count, save failure, run not
ending, anything in §10 "defect" list): ___

*Tally reminder: the optional position tally (wrong-call positions and, if
feasible, all chosen positions — Appendix B) is the evidence needed for the
"same positions" analysis in §12. A tally of impressions is not enough.*

---

## 6. Desktop keyboard / mouse testing

Run desktop participants under exactly one input sub-protocol each:

### 6A. Mouse (`Device Category = Desktop-Mouse`)

1. Standard mouse/trackpad, game window at its default size (record any
   fullscreen use in the session header). Participant starts with a click.
2. All calls by clicking nodes. Keyboard must not be used (if the
   participant presses a key, note it — do not restart the run).
3. Observe (§5): click accuracy on small/edge targets, click-vs-think
   hesitation, accidental double-clicks, pointer travel time to far corners.
4. After Run 3, ask Appendix A Q5 (input comfort) specifically about the mouse.

### 6B. Keyboard (`Device Category = Desktop-Keyboard`)

1. Participant starts with mouse-click or Enter **on the Start button only**
   (starting is not part of the measurement). All calls by keyboard:
   rows `1–4`, `QWER`, `ASDF`, `ZXCV` as printed on the nodes.
2. Do not pre-teach the key rows beyond the §1 script. If the participant
   asks where a key is mid-run, that is assistance (`Assistance Required = Y`,
   describe it) — answering a controls question is legitimate, coaching
   prediction is not.
3. Observe (§5): visible key-hunting (looking at keyboard vs screen),
   wrong-row presses, correct-but-slow calls caused by hunting (note
   "hunting" next to long response times so §12 does not misread them as
   thinking time), finger-position resets between calls.
4. After Run 3, ask Q5 about the keyboard layout specifically.

**Both desktop sub-protocols:** record resolution/window size and whether
fullscreen was on in the session header (not per-row). If a participant is
tested on both mouse and keyboard, they need separate sessions/IDs-rows
labelled by a *new* Participant ID, so learning curves are not mixed.

---

## 7. Touchscreen testing

Run touch participants under exactly one category each:
`Touch-Tablet` or `Touch-Phone`. Record orientation (portrait/landscape),
device model class, and fullscreen/browser-chrome state in the session
header — target size and reach differ sharply between them, and no touch
testing of any kind has been done on this project before, so expect
unknowns and write them down rather than smoothing them over.

1. Participant starts the run by tapping **Start run** themselves.
2. All calls by finger tap on nodes. No stylus unless that is the declared
   device setup (note it in `ObservedProblems`).
3. Observe specifically:
   - ☐ Miss-taps: finger lands beside/above the intended node (offset direction)
   - ☐ Palm/second-finger touches registering or interfering
   - ☐ Long-press behaviour (browser callout, text selection, scrolling)
   - ☐ Page scroll/zoom gestures hijacking a call
   - ☐ Reach problems: far-corner nodes awkward in this grip/orientation
   - ☐ Blocked view: finger covering the signal or the next node
   - ☐ Double-tap zoom or 300 ms tap delay symptoms
   - ☐ Browser chrome (address bar) covering part of the arena
4. After Run 3, ask Q5 about tap comfort/target size, and Q6 about anything
   they would change about holding/using the device.
5. **Safety/consent:** no photos of participants are needed for this
   protocol; record device facts, not people.

A touch-only usability failure (e.g. calls cannot be made accurately) is a
finding to report in §11 — it is not a reason to improvise layout changes
mid-session.

---

## 8. Suggested gameplay balancing indicators (observe; do not tune from these alone)

These are **indicators to notice and record**, not targets to hit and not
authority to change constants. Constants in play are currently: 75 s runs,
3 integrity, 100 base points + up to +50 speed bonus, streak multiplier
×1.0→×2.0 at a 10-streak, response windows and step speeds that tighten
over the run, decoys late. **No constant should be changed without
replicated playtest evidence reviewed in a later round (§11–§12).**

| Indicator (per run number, aggregated) | Why it matters | Record from |
|---|---|---|
| Median score & median accuracy per Run 1 / 2 / 3 | Overall difficulty + learning curve | CSV |
| Share ending `Completed-time` vs `Completed-integrity` | Whether runs end by clock or by failure | CSV |
| Incorrect-call split: wrong vs timeout (§5 tally) | Distinguishes "can't predict" from "too slow to answer" | §5 sheet |
| Median response time trend Run 1→3 and within-run early vs late | Speed of play; late tightening effect | CSV + §5 notes |
| Best-streak distribution | Whether streak multiplier is reachable or illusory | CSV |
| Attempts per run (correct + incorrect) inferred from accuracy/score sheets | Pace of play: few attempts = slow play or early end | CSV + notes |
| Decoy-following errors after decoys appear (~late run) | Whether the decoy teaches or merely punishes | §5 tally |
| Replay willingness per run (1–5) | Engagement independent of skill | CSV |
| Assistance rate | Whether §1 instructions are sufficient | CSV |
| Position tally (Appendix B) | Same-position picking (§12) | §5 sheet |

Suggested reading rules:

- Always compare **like with like**: same run number, same device category.
  A Run 1 touchscreen score says little about Run 3 keyboard scores.
- Report medians and ranges across participants, not a single best score.
- With small samples (a first playtest pass), describe patterns as
  "observed in this session", never as proven population facts, and never
  compute significance claims.
- An indicator moving the "wrong way" (e.g. falling replay willingness) is
  a prompt to gather the §10/§12 evidence — not, by itself, a tuning order.

---

## 9. Offline acceptance checklist (administrator-only; do separately from scored runs)

Do this **before** participant sessions, on the production build. The dev
server does not prove offline behaviour. Prior audits (Rounds 2–5) verified
the offline code/build statically but could never execute it in a real
browser — this checklist is the first real-browser evidence, so record
exact browser/device/failure detail rather than a bare tick.

Setup: build (`npm run build`), serve the production output over HTTPS or
`localhost` (a secure context is required for service workers; plain-HTTP
LAN serving will not register one), use a **fresh browser profile**, and
complete one online visit first.

| # | Check | Pass / Fail / Blocked | Evidence (browser, time, exact message) |
|---|---|---|---|
| 1 | Page loads online in fresh profile; no console errors that block play | | |
| 2 | DevTools → Application → Service Workers: worker active for the origin after first load/reload | | |
| 3 | Cache Storage contains the current cache (content-hashed name) with the precached assets (entry HTML, hashed JS/CSS, manifest, icon) | | |
| 4 | Network throttled/offline switched on in DevTools (or Wi-Fi off) | | |
| 5 | Page reloads offline and the title screen appears fully usable | | |
| 6 | A full run can be played offline (start → calls → results) | | |
| 7 | A score saved offline appears on the leaderboard and is still there after an offline reload | | |
| 8 | Hiding the tab mid-run offline aborts the run with no score recorded (return shows title + explanation; best score unchanged) | | |
| 9 | Coming back online: reload shows the updated/current build, no stale-cache confusion in play | | |
| 10 | *(Optional, if time)* Playwright suite on this machine: `npx playwright install chromium` then `npm run test:e2e` | | |

Any Fail here is a **software defect** (§10) — record it, do not work around
it by staying online during participant runs without noting that in §11.
`Blocked` (no suitable browser/device/context available) must say why.

---

## 10. Software defect vs gameplay-design problem

Classify every observed problem before writing it up. When unsure, record
the facts and mark it `Unclassified — needs review`; do not force a verdict
on the booth.

### Software defect — the program misbehaved. Examples:

- Crash, freeze, blank/stuck screen, run that does not end at 75 s wall time
- A call scored differently from the stated rules (points, integrity,
  streak, accuracy, median) — verify against the results screen and note
  the exact sequence
- The same challenge counted twice, a call ignored with no feedback, or a
  challenge with **no** defensible correct node: the participant can
  explain sound bounce reasoning and was still marked wrong, repeatedly,
  on the same pattern. Record the shown path and the marked answer as
  precisely as possible and escalate for oracle verification — do not
  dismiss it as "player error" and do not attempt a fix mid-session
- Double-start from double-click/Enter+tap; a run starting twice
- Save claimed successful but score absent after reload; or a save failure
  silently hidden (the game is designed to report save honestly — a false
  "Saved" is a defect)
- Input lost (clicks/keys/taps registering nowhere), tab-hide resuming a
  stretched run instead of aborting, offline reload/play failing (§9)
- State leaking between participants (previous score/streak/stats shown)

### Gameplay-design problem — the program worked; the experience didn't. Examples:

- Players understand the rules but consistently cannot answer in time
  (timeouts dominate wrong calls)
- Players must be coached, or guess, before Run 1 makes sense
- A dominant strategy emerges (e.g. always pick a favoured position — see
  §12; note the known generation biases there before calling it purely a
  player strategy)
- Decoys reliably send players to the wrong signal despite the warning
- Late-run tightening produces frustration rather than tension (player
  words in `AdditionalFeedback`)
- Keyboard hunting or touch target size makes calls physically awkward —
  classify the *experience* here, but if input is physically impossible to
  register accurately, also file the registration failure as a defect
- Boredom/exhaustion across Runs 1–3 (falling replay willingness)

### Grey-zone procedure

1. Write the factual observation first ("on Run 2, P04 called the amber
   node 3 times late-run; results counted each as a miss").
2. Ask the participant what they thought was happening (record their words).
3. If a rules violation is alleged, reproduce it once if safe, then stop
   and escalate with the recorded sequence — implementation questions are
   settled against the pure-logic rules/oracle offline, not by booth vote.
4. Count each distinct problem once per participant in §11 tallies; the
   same defect seen by five participants is still one defect, seen five times.

---

## 11. Administrator section — overall observations & proposed balancing changes

Complete after the session (same day, while notes are fresh). This section
is a **blank template in this document** — the administrator who runs the
playtest fills in a copy. Proposals here are *proposals*: no scoring or
difficulty constant is changed on the basis of this sheet alone.

**Session summary**

- Date(s) / location type: ___
- Participants (IDs only): ___ · Runs recorded: ___ · Device categories: ___
- Offline checklist (§9) result: ___
- Build/browser/device(s): ___

**Aggregate reading (fill from CSV; medians, not just best scores)**

| Measure | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Median score | | | |
| Median accuracy (%) | | | |
| Median of `Median Response Time (ms)` | | | |
| Median best streak | | | |
| Share `Completed-time` | | | |
| Median replay willingness (1–5) | | | |
| Assistance rate | | | |

Split the same table by device category if both desktop and touch were run.

**Overall observations** (narrative; separate defects from design per §10):

1. What players understood immediately vs only after explanation:
2. Where runs were won/lost (timeouts vs wrong calls, early vs late):
3. Input-method findings (mouse vs keyboard vs touch):
4. Engagement evidence (replay willingness + verbatim quotes):
5. Anything surprising:

**Problems register**

| # | Observation (factual) | Defect / Design / Unclassified (§10) | Participants affected (IDs) | Evidence (CSV rows / §5 sheets / §9) | Severity (blocker / major / minor) |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |

**Proposed balancing changes (for later decision — not applied)**

| # | Proposal | Evidence supporting it (runs/participants/devices) | Alternative explanation ruled out? (§12) | Risk if wrong | Decision (later round/date) |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |

*Reminder: a proposal needs replicated evidence across participants and,
where relevant, across run numbers/devices before any constant (step
speeds, windows, show-steps, decoy timing, base/bonus/multiplier values)
is reconsidered. S6 generation biases (§12) must be acknowledged in any
proposal touching answer distribution.*

Administrator sign-off: name/role ______________ date __________

---

## 12. Competitive balancing analysis — how to interpret patterns

For each pattern: what it *may* mean, what to check before believing it,
and what **not** to conclude. None of these patterns, alone, justifies
changing scoring or difficulty constants; they justify collecting the
corroborating evidence named here and, if it replicates, presenting a
proposal in §11 for a later decision. Recall the fixed frame: points =
(100 base + up-to-50 speed bonus) × streak multiplier (×1.0→×2.0); median
call time is displayed but never orders the leaderboard (order: score →
accuracy → correct count → best streak → earlier submission → tag).

### High accuracy with low scores

- **May mean:** the player is accurate but slow — correct calls late in each
  window earn little speed bonus, and slow play means fewer attempts (hence
  fewer scoring opportunities) inside 75 s. Also possible: streaks keep
  breaking *after* the results-relevant scoring moments, keeping the
  multiplier near ×1.0 despite good accuracy; or runs end by time with a
  modest attempt count.
- **Check:** median response time high; attempts per run low; best streak
  modest. Compare Run 1→3: does speed (and score) rise while accuracy holds?
- **Do not conclude:** "scoring is broken" or "accuracy doesn't matter."
  Accuracy *does* matter for tie-breaks — it just cannot out-earn pace,
  because every correct call, fast or slow, is worth at least
  100 × multiplier. A high-accuracy/low-score row is usually a *pace*
  observation, not a scoring defect.

### Low accuracy with high scores

- **May mean:** fast guessing pays. Quick correct calls earn near-maximum
  speed bonus, and a lucky streak can push the multiplier toward ×2.0;
  those points can outweigh many misses — unless integrity ends the run
  early, which caps total attempts. Small denominators also inflate this:
  e.g. 6 attempts, 4 right, one hot streak, then integrity-out.
- **Check:** median response time very low; best streak high relative to
  attempts; run ended `Completed-integrity` early; Run 1 score *above*
  Run 3 (guessing worked once, then got punished by speed-up).
- **Do not conclude:** "the leaderboard rewards bad play" from one row.
  Aggregate across participants: if low-accuracy/high-score is systematic
  and replicable (not one lucky streak), *that* is a §11 proposal about
  incentive balance — still not an on-the-spot constant change.

### Consistently short response times

- **May mean:** mastery — the player reads velocity and bounce instantly;
  or a heuristic shortcut (e.g. answering the previous node / first node
  quickly without computing the bounce); or impulsive early guessing;
  or, on keyboard, a fluent hand position vs a hunting one (§6B).
- **Check:** does high speed come with sustained accuracy across early
  **and** late challenges (4 shown steps, decoys)? Short+accurate late-run
  = genuine skill. Short+inaccurate = guessing/heuristic. Short times
  *before* the signal hides mean the player is not waiting for the mechanic
  at all — note it on §5.
- **Do not conclude:** "the windows are too generous" from speed alone.
  Windows only feel generous if accuracy stays high *as they tighten*;
  compare early-run vs late-run accuracy at similar response times.

### Very long response times

- **May mean:** careful step-counting under rising difficulty; confusion
  about the bounce rule; keyboard hunting (§6B — a controls cost, not
  thinking time); touch targeting difficulty (§7); distraction; or an
  accessibility need. Long times that end in timeouts are qualitatively
  different from long times that end correct.
- **Check:** split correct-slow vs timeout by participant; compare across
  device categories for the same person-profile; read the §5 "lost the
  signal /Surprised by bounce" tallies before calling it difficulty.
- **Do not conclude:** "make windows longer" from slow medians alone —
  timeouts can be caused by not understanding, not by the clock. The §4
  wrong-vs-timeout split and §5 comprehension notes decide which story
  the evidence supports.

### Large differences between first and third attempts

- **May mean:** a steep learning curve — Run 1 measures instruction
  comprehension as much as gameplay; Runs 2–3 measure the game. Big Run 1→3
  gains (score/accuracy up, response times down, assistance only on Run 1)
  usually mean the §1 instructions wear off and the mechanic clicks.
  A *fall* from Run 1 to Run 3 can mean novelty/guessing stopped working
  as speed and decoys arrive, or fatigue/frustration.
- **Check:** compare Run 1→2 and Run 2→3 separately; a plateau by Run 3 is
  the steadier estimate of "true" play level for balancing. Note whether
  assistance was needed only on Run 1.
- **Do not conclude:** anything about difficulty from Run 1 alone, and do
  not average the three runs into one number per participant — the average
  hides exactly the learning effect a booth (one-shot players) vs a
  returning player cares about. Report them separately (§11 table).

### Players repeatedly choosing the same positions

- **May mean (player side):** a deliberate or habitual heuristic — e.g.
  favouring the previous node, the first shown node, centre cells, or
  whatever is nearest the finger/cursor home position.
- **May also mean (generation side — known S6 biases, measured in Round 5
  audits at 200,000 samples/phase and deliberately left unchanged):**
  correct answers are not uniform — centre-4 cells ≈38% of answers
  (corners ≈3.5% each vs ≈9.6% for the most frequent centre cells);
  the *previous-node* heuristic would be right ≈23.7% of the time and
  the *first-node* heuristic ≈23.9% early/mid-run (0% late-run);
  diagonal movement ≈42.8% vs ≈28.5% each for horizontal/vertical.
  A player "exploiting the centre" may partly be *reading a real bias*.
- **Check:** Appendix B position tally across **all** participants, not one
  player's habits; compare chosen-position distribution against the known
  answer distribution above; check whether the favoured position keeps
  paying late-run (where the first-node heuristic is worth 0%) or stops
  paying — a strategy that only works early is a teaching moment, one
  that works all run is a balancing proposal candidate (§11), with the
  S6 biases named as the likely mechanism.
- **Do not conclude:** "generation is rigged" or "players are cheating"
  from position tallies alone, and do not change generation (S6) on booth
  impressions. Distribution changes are a design decision needing the
  Round 5-style statistical evidence, in a later round.

---

## Appendix A — Verbatim questions

Ask exactly as written; record the 1–5 number for Q0 and short verbatim
answers for the rest in `AdditionalFeedback` (prefix `Q:` / `Final:`).

- **Q0 (after every run, immediately):** "Would you play again right now —
  one to five, five being definitely yes?"
- **Q1 (after Runs 1 and 2):** "What was happening in that run, in your own
  words?" / "Was there any moment you weren't sure what to do?"
- **Q2 (after Runs 1 and 2):** "Anything confusing, annoying, or broken?"
- **Q3 (after Run 3):** "Which run felt best, and why?"
- **Q4 (after Run 3):** "Was there a point where it felt unfair — or just hard?"
  *(their answer helps §10 classification; their word "unfair" alone does
  not make it a defect)*
- **Q5 (after Run 3):** "How did the controls feel?" (+ device-specific
  prompt from §6/§7)
- **Q6 (after Run 3):** "In one sentence, what would you tell a friend this
  game is?" *(comprehension check on the mechanic)*

## Appendix B — Optional chosen-position tally

Observer tallies every call's chosen node (skip only if it would disrupt
observation). Grid = node positions as displayed, 1–16 left-to-right,
top-to-bottom. This is the raw evidence for §12's same-position analysis;
aggregate across participants before interpreting.

| Run | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P___ R1 correct | | | | | | | | | | | | | | | |
| P___ R1 wrong/timeout-choice | | | | | | | | | | | | | | | |

(Timeouts with no choice: tally separately as `No call`.)

## Appendix C — Pre-session checklist (administrator)

- ☐ Production build served; build/URL/browser recorded above
- ☐ §9 offline checklist completed (or explicitly Blocked with reason)
- ☐ Fresh copy of the CSV log file created from the template
- ☐ §5 observation sheets printed/ready; Participant IDs assigned in order
- ☐ Neutral-tag-or-skip decision made (§1/§3) and consistent all session
- ☐ Device(s) charged/plugged in; sound setting set; fullscreen decided
- ☐ Room setup lets observer see screen + participant's hands/input without
  coaching distance being violated (close enough to observe, far enough
  not to hint)
- ☐ No code, constants, or settings will be changed mid-session (§10–§11)
