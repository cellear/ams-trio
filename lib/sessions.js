// Session manager: one persistent Claude Agent SDK session per avatar.
//
// Each avatar's conversation is a Claude Agent SDK `query()` session, scoped to
// the shared project root (cwd). An avatar's behavior is composed at runtime:
//   identity preamble (chosen name + role title)
//   + role persona body (roles/<role>.md)
//   + office footer (its own AMS-office/<id>/ working dir)
// The SDK persists the real transcript to disk and lets us resume by sessionId.
// We keep a thin mirror in `.sessions.json`: { sessionId, transcript } per avatar.
//
// Config is read from config.json and can be hot-reloaded (reload/saveConfig) so
// the Setup UI's changes take effect without a process restart (port excepted).
import { query } from '@anthropic-ai/claude-agent-sdk';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'config.json');
const ROLES_PATH = path.join(ROOT, 'roles.json');
const STATE_PATH = path.join(ROOT, '.sessions.json');

// Models offered in the Setup UI dropdowns.
const KNOWN_MODELS = [
  { id: 'claude-opus-4-8', label: 'Opus 4.8' },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6' },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5' },
];

let config;
let roles;
let state; // { [avatarId]: { sessionId: string|null, transcript: [{role,text}] } }
let overrides = {}; // { projectRoot? } from CLI/env — survive reloads
let authCache = null;

export async function init(opts = {}) {
  overrides = opts.overrides || {};
  state = existsSync(STATE_PATH)
    ? JSON.parse(await readFile(STATE_PATH, 'utf8'))
    : {};
  await reload();
}

// Re-read config.json + roles.json from disk and ensure per-avatar scaffolding.
export async function reload() {
  config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  roles = JSON.parse(await readFile(ROLES_PATH, 'utf8'));
  if (overrides.projectRoot) config.projectRoot = overrides.projectRoot;
  for (const a of config.avatars) {
    if (!state[a.id]) state[a.id] = { sessionId: null, transcript: [] };
    await mkdir(path.join(ROOT, 'AMS-office', a.id, 'artifacts'), { recursive: true });
  }
  await mkdir(projectRoot(), { recursive: true });
  await persistState();
}

function projectRoot() {
  return path.resolve(ROOT, config.projectRoot);
}

function getAvatar(id) {
  const a = config.avatars.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown avatar: ${id}`);
  return a;
}

function roleKeys() {
  return Object.keys(roles).filter((k) => !k.startsWith('_'));
}

function getRole(roleKey) {
  const r = roles[roleKey];
  if (!r || typeof r !== 'object' || !r.title) {
    throw new Error(`Unknown role "${roleKey}" — valid roles: ${roleKeys().join(', ')}`);
  }
  return r;
}

function modelFor(avatar) {
  return avatar.model || getRole(avatar.role).model;
}

async function composePersona(avatar) {
  const role = getRole(avatar.role);
  const body = await readFile(path.join(ROOT, 'roles', `${avatar.role}.md`), 'utf8');
  const preamble = `Your name is ${avatar.name}. You are the team's ${role.title}.\n\n`;
  const office = `\n\n## Your office\nYour office is the \`AMS-office/${avatar.id}/\` directory; keep your notes and artifacts in \`AMS-office/${avatar.id}/artifacts/\`. The shared project the whole team works in is your current working directory.`;
  return preamble + body + office;
}

async function persistState() {
  await writeFile(STATE_PATH, JSON.stringify(state, null, 2));
}

export function listAvatars() {
  return config.avatars.map((a) => ({
    id: a.id,
    name: a.name,
    role: getRole(a.role).title,
    model: modelFor(a),
    accent: a.accent,
    avatar: a.avatar || getRole(a.role).defaultAvatar,
  }));
}

// Raw config for the Setup UI (avatars as stored, not display-resolved).
export function getConfig() {
  return {
    projectRoot: config.projectRoot,
    permissionMode: config.permissionMode || 'acceptEdits',
    port: config.port || 3000,
    setupComplete: config.setupComplete === true,
    avatars: config.avatars.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      accent: a.accent,
      avatar: a.avatar || getRole(a.role).defaultAvatar,
      model: a.model || '',
    })),
  };
}

export function listRoles() {
  return roleKeys().map((k) => ({
    key: k,
    title: roles[k].title,
    model: roles[k].model,
    defaultAvatar: roles[k].defaultAvatar,
  }));
}

export function listModels() {
  return KNOWN_MODELS;
}

export async function listImages() {
  const files = await readdir(path.join(ROOT, 'assets', 'avatars'));
  return files.filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f)).sort();
}

// Validate + persist a new config from the Setup UI, then hot-reload.
export async function saveConfig(incoming) {
  const valid = roleKeys();
  if (!Array.isArray(incoming.avatars) || incoming.avatars.length === 0) {
    throw new Error('At least one avatar is required.');
  }
  const seen = new Set();
  const avatars = incoming.avatars.map((a, i) => {
    const name = (a.name || '').trim();
    if (!name) throw new Error(`Avatar ${i + 1}: name is required.`);
    if (!valid.includes(a.role)) throw new Error(`Avatar "${name}": unknown role "${a.role}".`);
    let id = (a.id || '').trim() || `av_${Math.random().toString(36).slice(2, 8)}`;
    while (seen.has(id)) id = `av_${Math.random().toString(36).slice(2, 8)}`;
    seen.add(id);
    const out = {
      id,
      name,
      role: a.role,
      accent: a.accent || '#888888',
      avatar: a.avatar || getRole(a.role).defaultAvatar,
    };
    if (a.model) out.model = a.model;
    return out;
  });

  // Preserve everything else in the file (comments, port, etc.).
  const onDisk = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  onDisk.avatars = avatars;
  if (typeof incoming.projectRoot === 'string' && incoming.projectRoot.trim()) {
    onDisk.projectRoot = incoming.projectRoot.trim();
  }
  if (incoming.permissionMode) onDisk.permissionMode = incoming.permissionMode;
  onDisk.setupComplete = incoming.setupComplete === true;

  await writeFile(CONFIG_PATH, JSON.stringify(onDisk, null, 2));
  await reload();
  return { ok: true, projectRootOverridden: Boolean(overrides.projectRoot) };
}

export function getTranscript(id) {
  return state[id]?.transcript ?? [];
}

export function getSessionId(id) {
  return state[id]?.sessionId ?? null;
}

export function projectRootPath() {
  return projectRoot();
}

// Verify Claude auth with one cheap, side-effect-free probe (cached on success).
export async function checkAuth({ force = false } = {}) {
  if (authCache?.ok && !force) return authCache;
  try {
    const q = query({
      prompt: 'Reply with the single word: ok',
      options: { model: 'claude-haiku-4-5', maxTurns: 1, permissionMode: 'plan', cwd: projectRoot() },
    });
    for await (const m of q) {
      if (m.type === 'assistant') { authCache = { ok: true, detail: 'Claude login active' }; return authCache; }
      if (m.type === 'result') { authCache = { ok: m.subtype === 'success', detail: m.subtype }; return authCache; }
    }
    authCache = { ok: true, detail: 'ok' };
    return authCache;
  } catch (err) {
    const msg = String(err?.message || err);
    const isAuth = /auth|401|403|login|credential|unauthor|api key/i.test(msg);
    return { ok: false, auth: isAuth, detail: msg };
  }
}

// Async generator of UI events: {type:'text'|'tool_use'|'error'|'done', text}
export async function* sendMessage(id, text) {
  const avatar = getAvatar(id);
  const persona = await composePersona(avatar);
  const s = state[id];

  s.transcript.push({ role: 'user', text });
  await persistState();

  const options = {
    cwd: projectRoot(),
    model: modelFor(avatar),
    systemPrompt: persona,
    permissionMode: config.permissionMode || 'acceptEdits',
    ...(s.sessionId ? { resume: s.sessionId } : {}),
  };

  let assistantText = '';
  try {
    for await (const message of query({ prompt: text, options })) {
      if (message.session_id) s.sessionId = message.session_id;
      if (message.type === 'assistant') {
        for (const block of message.message.content) {
          if (block.type === 'text' && block.text) {
            assistantText += block.text;
            yield { type: 'text', text: block.text };
          } else if (block.type === 'tool_use') {
            yield { type: 'tool_use', text: block.name };
          }
        }
      }
    }
  } catch (err) {
    yield { type: 'error', text: String(err?.message || err) };
  }

  if (assistantText) s.transcript.push({ role: 'assistant', text: assistantText });
  await persistState();
  yield { type: 'done', text: '' };
}
