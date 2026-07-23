# AMS Trio

A lightweight, conversational interface for the **trio-pattern**: one chat panel
per avatar, each backed by its own Claude session — its own name, role, model,
and "office" — all working in a shared project directory.

Out of the box you get a trio:

| Name | Role | Model |
| ---- | ---- | ----- |
| **Lila** | Librarian (specs & docs) | `claude-opus-4-8` |
| **Cody** | Coder (implementation) | `claude-sonnet-4-6` |
| **Quinn** | QA / Tester (verification) | `claude-haiku-4-5` |

…but the names, roles, models, and team size are all configurable (see below).

## How it works

Each panel is a [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript)
`query()` session. The SDK uses your **local Claude Code login** and runs against
the real filesystem. Per avatar we set:

- `cwd` → the shared project root (`projectRoot`) — every avatar's "home"
- `systemPrompt` → composed at runtime: the avatar's name + its role persona
  (`roles/<role>.md`) + its office
- `model` → the avatar's model (or the role default)
- `resume` → the stored session id, so conversations persist across restarts

The server streams replies to the browser over SSE. A thin `.sessions.json`
mirrors each avatar's session id + transcript so panels repopulate on reload.

## Install & run

```sh
npm install        # writes node_modules INTO this ams-trio folder only
npm start          # http://localhost:3000
```

**You install once, here.** `npm install` does not touch the project you want to
work on — it only populates `node_modules/` inside `ams-trio/`. The project the
agents operate on is just a path (`projectRoot`), set separately. So clone
`ams-trio` once, and point it at whatever project you like.

### Authentication

Auth comes from your existing **Claude Code login** — no API key needed. If
`ANTHROPIC_API_KEY` is set in the environment, it takes precedence. On load, the
top bar shows whether a login is active; if not, run `claude login` (or set the
key) and reload. There's no separate login step inside this app.

### Choosing the working directory (`projectRoot`)

The directory the trio works in. Resolved relative to the `ams-trio` folder if
not absolute. Precedence (first wins):

```sh
npm start -- --project=/path/to/your/project      # CLI flag
AMS_TRIO_PROJECT_ROOT=/path/to/project npm start  # env var
# else: "projectRoot" in config.json (default ./workspace)
```

> ⚠️ With `permissionMode: "acceptEdits"` (the default) the agents **create and
> modify real files** in `projectRoot`. It defaults to a scratch `./workspace`
> dir; point it at a real project only when you're ready for that.

## Configuring the team

Edit `config.json`. Each avatar:

```json
{ "id": "a1", "name": "Lila", "role": "librarian", "accent": "#6D5BD0", "avatar": "lila.png" }
```

- **`id`** — stable internal handle (session + office). Keep it constant even if
  you rename the avatar.
- **`name`** — the display name. Yours to choose.
- **`role`** — a key from `roles.json`. Built-in roles:
  `librarian`, `coder`, `qa`, `marketer`, `strategist`.
- **`accent`** — hex color for the panel.
- **`avatar`** — image filename from `assets/avatars/`
  (`lila`, `cody`, `quinn`, `maya`, `stacey`, `priya`, `eric`).
- **`model`** *(optional)* — overrides the role's default model.

Rename someone, swap a role, drop the team to two or grow it to five — it's all
config. (A visual avatar picker is intentionally deferred; for now `avatar` is a
filename.)

### Roles

A role defines an avatar's behavior. Each is a markdown persona in `roles/` plus
an entry in `roles.json` (display title + default model). To add your own role,
drop a `roles/<key>.md` file and add a matching entry to `roles.json`.

## Layout

```
ams-trio/
  server.js            Express: static hosting + SSE chat + /api/health
  lib/sessions.js      per-avatar query() sessions, persona composition, resume
  config.json          projectRoot, port, permission mode, the team
  roles.json           role library (title + default model per role)
  roles/<role>.md      role personas (behavior), name injected at runtime
  assets/avatars/      avatar image pool
  AMS-office/<id>/      each avatar's artifacts/   (working files it produces)
  public/              index.html, styles.css, app.js
```
