// AMS Trio server: static frontend, per-avatar SSE chat, health check, Setup API.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import * as sessions from './lib/sessions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fileConfig = JSON.parse(
  await readFile(path.join(__dirname, 'config.json'), 'utf8'),
);

// projectRoot / port overrides: CLI flag wins, then env var, then config.json.
const argProject = process.argv
  .find((a) => a.startsWith('--project='))?.slice('--project='.length);
const projectOverride = argProject || process.env.AMS_TRIO_PROJECT_ROOT || null;
const port = process.env.AMS_TRIO_PORT || fileConfig.port || 3000;

await sessions.init({ overrides: projectOverride ? { projectRoot: projectOverride } : {} });

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/avatars', express.static(path.join(__dirname, 'assets', 'avatars')));

app.get('/api/avatars', (req, res) => {
  res.json(
    sessions.listAvatars().map((a) => ({ ...a, image: `/avatars/${a.avatar}` })),
  );
});

app.get('/api/health', async (req, res) => {
  res.json(await sessions.checkAuth({ force: req.query.force === '1' }));
});

// --- Setup / config API ---
app.get('/api/config', (req, res) => {
  res.json({ ...sessions.getConfig(), projectOverridden: Boolean(projectOverride) });
});
app.get('/api/roles', (req, res) => res.json(sessions.listRoles()));
app.get('/api/models', (req, res) => res.json(sessions.listModels()));
app.get('/api/images', async (req, res) => res.json(await sessions.listImages()));

app.post('/api/config', async (req, res) => {
  try {
    const result = await sessions.saveConfig(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: String(err?.message || err) });
  }
});

app.get('/api/:avatar/history', (req, res) => {
  res.json(sessions.getTranscript(req.params.avatar));
});

// The CLI scopes sessions by cwd, so the command must cd into the same
// projectRoot the SDK ran the agent in or --resume won't find the transcript.
app.get('/api/:avatar/session', (req, res) => {
  const sessionId = sessions.getSessionId(req.params.avatar);
  const cwd = sessions.projectRootPath();
  res.json({
    sessionId,
    command: sessionId ? `cd ${cwd} && claude --resume ${sessionId}` : null,
  });
});

app.post('/api/:avatar/message', async (req, res) => {
  const text = (req.body?.text ?? '').toString();
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  try {
    for await (const ev of sessions.sendMessage(req.params.avatar, text)) {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    }
  } catch (err) {
    res.write(
      `data: ${JSON.stringify({ type: 'error', text: String(err?.message || err) })}\n\n`,
    );
  }
  res.end();
});

app.listen(port, () => {
  console.log(`AMS Trio running at http://localhost:${port}`);
  console.log(`Shared project root (cwd): ${sessions.projectRootPath()}`);
  console.log(`Permission mode: ${sessions.getConfig().permissionMode}`);
});
