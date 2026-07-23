# Handoff — Connect with CLI

**Date:** 2026-07-23
**Agent:** claude (Opus 4.8; session began on Sonnet 4.6)
**Task:** Add a per-agent "Connect with CLI" button so each Trio avatar can be resumed in a terminal.

---

## Goal

Luke wanted to reach the team-member agents from the command line — primarily to answer
approval prompts that the GUI couldn't surface, but also to run each agent in its own
terminal window: GUI front-and-center on one monitor, three terminals on another. (This is
roughly how Russell Aaron is thought to run his similar "Three Man Team" setup.)

## Outcome — working

Each avatar's nameplate now carries a `⌘ CLI` button. Clicking it copies a ready-to-paste
command to the clipboard. Pasting that into a terminal drops you into that specific agent's
live session, persona intact.

Verified end-to-end with Cody: he answered "Yes — I'm Cody, the Coder in the AMS Trio,"
and the CLI status line showed `45390 tokens · 23% ctx · $0.27` — per-agent cost and context
pressure that the GUI does not currently display.

## The one real bug

The obvious implementation — `claude --resume <sessionId>` — **fails**:

```
No conversation found with session ID: 39140166-e3bc-435c-87fd-4030c0790562
```

**Cause:** Claude Code buckets session transcripts by working directory. The Trio runs its
agents with `cwd = projectRoot` (currently `.workspace`), so their transcripts live under
`~/.claude/projects/-Users-lukemccormick-Sites-AMS-ams-trio--workspace/`. Running the command
from `~/Sites/AMS` made the CLI look in a different bucket and find nothing. The session ID
was correct the whole time.

**Fix:** the endpoint now returns a self-contained command with its own `cd`:

```
cd /Users/lukemccormick/Sites/AMS/ams-trio/.workspace && claude --resume <sessionId>
```

**Worth remembering:** no amount of `curl`-testing would have caught this. The endpoint
returned a valid session ID at every point. It only surfaced when a human pasted the command
into a real terminal — an argument for keeping human checkpoints in the loop.

## Files changed (this session)

| File | Change |
|------|--------|
| `lib/sessions.js` | Added `getSessionId(id)` — reads `sessionId` from the in-memory state mirror. |
| `server.js` | Added `GET /api/:avatar/session` → `{ sessionId, command }`; `command` is `null` when the avatar has no session yet. |
| `public/index.html` | Added `<button class="cli-btn">⌘ CLI</button>` inside the panel template's `<figcaption>`. |
| `public/app.js` | Click handler in `buildPanel()`: fetch → `navigator.clipboard.writeText` → "Copied!" flash; null-session path dims the button. |
| `public/styles.css` | `.cli-btn` (accent-colored outline, fills on hover) and `.cli-btn--inactive`. |

## Known gaps

- **Null-session path is untested.** All three avatars had live sessions, so the
  "Send a message first" branch never ran. Testing it means adding a fourth member via Setup
  and clicking CLI before sending anything.
- **Clipboard needs a secure context.** `navigator.clipboard` works on `localhost`, but would
  fail over plain `http://` to another host. Not a problem today; would be if the UI is ever
  served remotely.
- **No "open a terminal for me" action.** The button copies; the user pastes. Auto-launching
  Terminal.app or iTerm was never in scope.
- **Two-way visibility is still absent.** Messages exchanged in a CLI session do not appear in
  the GUI scrollback, and vice versa. This bit us live during the session — see below.

## Open questions

- Should the GUI poll and re-render transcripts so CLI-side turns show up in the panels?
  Right now the two views can silently diverge.
- Should the button offer a "show command" popover in addition to clipboard copy, for users
  who want to see what they're about to run?
- Is `.workspace/` meant to be committed? It's currently untracked and holds `ams-trio-repo`.
  Recommend gitignoring it alongside the already-ignored `workspace/`.

## Session notes worth carrying forward

**GUI/CLI divergence, demonstrated accidentally.** Mid-session Luke resumed this very
conversation in the CLI to read token counts. An instance of me there began Sprint 0 and
reported "Server is up," but those turns never rendered in the Mac app, even though both were
writing to the same session file. Returning to the app, the work appeared to have vanished.
This is the same visibility gap the feature addresses for the Trio agents — and it argues for
the polling question above.

**Token counts in the Mac app** are visible in the per-tool-call disclosures *while* a tool
runs, then collapse when it finishes. Readings captured this session: 162, 489, and a cluster
of 1.2k–1.7k during the frontend edits.

**Cody's "wrong office."** Cody reports his office as `AMS-office/a2/` rather than
`AMS-office/cody/`. This is *correct behavior* under the current config — see
`DOC/sessions-and-cli.md`. Not a bug from this session.

## Estimated vs. actual tokens

Luke asked for per-sprint estimates up front and actuals recorded against them.

| Sprint | Estimated | Actual |
|--------|-----------|--------|
| 0 — Baseline demo | ~500 | ~500 |
| 1 — Backend endpoint | ~500 | ~300 |
| 2 — Frontend button | ~10,600 | ~8,800 |
| 3 — Polish | ~900 | ~0 (folded into Sprint 2) |
| **Total** | **~12,500** | **~9,600** |

Roughly 23% under. The overestimate sat almost entirely in Sprint 2: reading the three
frontend files cost ~7,500, while the three edits together came to under 1,000. **Reading the
code you intend to change dominates; the edits themselves are cheap.** Useful calibration for
future estimates.

Full step-by-step records, including per-step estimates and actuals, are in the session task
list (tasks 1–12).

## References

- `DOC/sessions-and-cli.md` — how sessions, personas, and cwd-scoping fit together.
- Prior handoffs: none — `HANDOFF/` was created during this session.
