# Sessions, Personas, and CLI Access

How an AMS Trio avatar maps onto a Claude Code session, and what that implies.

Last updated: 2026-07-23 by claude

---

## One avatar = one SDK session

Each avatar is a persistent Claude Agent SDK `query()` session. `lib/sessions.js` keeps a thin
mirror in `.sessions.json` (gitignored):

```json
{ "a2": { "sessionId": "39140166-…", "transcript": [ … ] } }
```

The SDK writes the real transcript to disk under `~/.claude/projects/`. On each message we pass
`resume: sessionId` to continue the same thread.

## Sessions are bucketed by working directory

**This is the non-obvious part.** Claude Code stores transcripts in a directory derived from the
session's `cwd`, with slashes flattened to dashes:

| cwd | transcript bucket |
|-----|-------------------|
| `/Users/lukemccormick/Sites/AMS/ams-trio/.workspace` | `~/.claude/projects/-Users-lukemccormick-Sites-AMS-ams-trio--workspace/` |
| `/Users/lukemccormick/Sites/AMS` | `~/.claude/projects/-Users-lukemccormick-Sites-AMS/` |

The Trio launches every avatar with `cwd = projectRoot()` (from `config.json`, currently
`.workspace`). So **`claude --resume <id>` only finds the session if run from that same
directory.** From anywhere else it reports "No conversation found" even though the ID is valid.

`GET /api/:avatar/session` therefore returns a command with its own `cd` baked in:

```
cd <projectRoot> && claude --resume <sessionId>
```

If `projectRoot` ever changes, previously-copied commands go stale — they point at the old
bucket. Re-copy from the button rather than reusing an old command.

## Personas survive a CLI resume

An avatar's system prompt is composed at runtime in `composePersona()`:

```
"Your name is <name>. You are the team's <role title>."
  + roles/<role>.md          (role persona body)
  + office footer            (AMS-office/<id>/)
```

Resuming in the CLI preserves this — Cody, resumed in a terminal, still identified himself as
"the Coder in the AMS Trio." The CLI session is genuinely the same agent, not a fresh Claude
pointed at the same directory.

## Avatar IDs vs. display names

`config.json` gives each avatar a stable internal `id` (`a1`, `a2`, `a3`) separate from its
display `name` (Lila, Cody, Quinn). Offices are keyed by **id**, so Cody's office is
`AMS-office/a2/`, not `AMS-office/cody/`.

This is intentional — ids stay constant across renames — but it reads as a misconfiguration
when an agent announces its own office path. If an agent says its office looks wrong, check
`config.json` before treating it as a bug.

Leftover `AMS-office/{lila,cody,quinn}/` directories predate the id scheme. Empty `a4/` and
`av_4v1041/` are residue from Setup UI experiments. All are safe to delete once confirmed
unreferenced.

## Roles are a library, not per-avatar text

`roles.json` maps a role key → `{ title, model, defaultAvatar }`; the persona body lives in
`roles/<key>.md`. An avatar picks a role by key and may override the model. Adding a role means
adding both a `roles.json` entry and a matching `roles/<key>.md`.

## GUI and CLI do not see each other

The GUI renders from the `transcript` array in `.sessions.json`, refreshed only when the panel
is built. A CLI session appends to the SDK's own transcript on disk without updating that
mirror, so:

- Turns taken in a terminal **do not** appear in the GUI scrollback.
- Turns taken in the GUI **do not** appear in an already-running CLI session.

Both are writing to the same underlying session, so nothing is lost — but the two views can
diverge until the page is rebuilt. Worth knowing before concluding that work "disappeared."

## Two workspace directories

- `workspace/` — the original `projectRoot`. Gitignored. Still on disk with old scratch files.
- `.workspace/` — the current `projectRoot`. **Not** currently gitignored; holds `ams-trio-repo`.

Recommend adding `.workspace/` to `.gitignore` for consistency.
