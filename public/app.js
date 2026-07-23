// AMS Trio frontend: chat panels + Setup UI (first-run wizard / control panel).

const panelsEl = document.getElementById('panels');
const panelTemplate = document.getElementById('panel-template');
const rowTemplate = document.getElementById('avatar-row-template');
const authEl = document.getElementById('auth');

let roles = [];
let models = [];
let images = [];

init();

async function init() {
  checkAuth();
  [roles, models, images] = await Promise.all([
    fetch('/api/roles').then((r) => r.json()),
    fetch('/api/models').then((r) => r.json()),
    fetch('/api/images').then((r) => r.json()),
  ]);
  wireSetup();
  await buildPanels();

  const cfg = await fetch('/api/config').then((r) => r.json());
  if (!cfg.setupComplete) openSetup(true);
}

// ---------- auth pill ----------
async function checkAuth() {
  try {
    const h = await (await fetch('/api/health')).json();
    if (h.ok) {
      authEl.className = 'auth ok';
      authEl.textContent = '● Claude login active';
    } else {
      authEl.className = 'auth bad';
      authEl.textContent = h.auth
        ? 'No Claude login — run `claude login` or set ANTHROPIC_API_KEY, then reload.'
        : `Claude not reachable: ${h.detail || 'unknown error'}`;
    }
  } catch {
    authEl.className = 'auth bad';
    authEl.textContent = 'Could not reach the server health check.';
  }
}

// ---------- chat panels ----------
async function buildPanels() {
  const avatars = await (await fetch('/api/avatars')).json();
  panelsEl.innerHTML = '';
  for (const avatar of avatars) await buildPanel(avatar);
}

async function buildPanel(avatar) {
  const node = panelTemplate.content.firstElementChild.cloneNode(true);
  node.style.setProperty('--accent', avatar.accent);
  const scrollback = node.querySelector('.scrollback');
  const img = node.querySelector('.avatar img');
  img.src = avatar.image;
  img.alt = avatar.name;
  node.querySelector('.nameplate-name').textContent = avatar.name;
  node.querySelector('.nameplate-role').textContent = avatar.role;

  const form = node.querySelector('.composer');
  const input = node.querySelector('.composer-input');
  const send = node.querySelector('.composer-send');
  const cliBtn = node.querySelector('.cli-btn');
  panelsEl.appendChild(node);

  cliBtn.addEventListener('click', async () => {
    const { command } = await fetch(`/api/${avatar.id}/session`).then((r) => r.json());
    if (!command) {
      cliBtn.setAttribute('title', 'Send a message first to start the session');
      cliBtn.classList.add('cli-btn--inactive');
      setTimeout(() => {
        cliBtn.setAttribute('title', 'Connect with CLI');
        cliBtn.classList.remove('cli-btn--inactive');
      }, 2000);
      return;
    }
    await navigator.clipboard.writeText(command);
    const orig = cliBtn.textContent;
    cliBtn.textContent = 'Copied!';
    setTimeout(() => { cliBtn.textContent = orig; }, 1500);
  });

  // Multi-line composer: auto-grow, Enter sends, Shift+Enter inserts a newline.
  autoGrow(input);
  input.addEventListener('input', () => autoGrow(input));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  const history = await (await fetch(`/api/${avatar.id}/history`)).json();
  for (const m of history) addMessage(scrollback, m.role, m.text);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    autoGrow(input);
    input.disabled = true;
    send.disabled = true;
    addMessage(scrollback, 'user', text);
    let bubble = null;
    try {
      const res = await fetch(`/api/${avatar.id}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      for await (const ev of readSSE(res.body)) {
        if (ev.type === 'text') {
          if (!bubble) bubble = addMessage(scrollback, 'assistant', '');
          bubble.textContent += ev.text;
          scrollToBottom(scrollback);
        } else if (ev.type === 'tool_use') {
          addMessage(scrollback, 'tool', `· using ${ev.text}…`);
        } else if (ev.type === 'error') {
          addMessage(scrollback, 'error', ev.text);
        }
      }
    } catch (err) {
      addMessage(scrollback, 'error', String(err));
    } finally {
      input.disabled = false;
      send.disabled = false;
      input.focus();
    }
  });
}

function addMessage(scrollback, role, text) {
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.textContent = text;
  scrollback.appendChild(el);
  scrollToBottom(scrollback);
  return el;
}
function scrollToBottom(el) { el.scrollTop = el.scrollHeight; }

// Grow the textarea to fit its content; CSS max-height caps it and adds a scrollbar.
function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

async function* readSSE(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const line = chunk.split('\n').find((l) => l.startsWith('data: '));
      if (line) { try { yield JSON.parse(line.slice(6)); } catch { /* skip */ } }
    }
  }
}

// ---------- Setup UI ----------
const overlay = document.getElementById('setup-overlay');
const rowsEl = document.getElementById('avatar-rows');
const errEl = document.getElementById('setup-error');

function wireSetup() {
  document.getElementById('setup-btn').addEventListener('click', () => openSetup(false));
  document.getElementById('setup-close').addEventListener('click', closeSetup);
  document.getElementById('setup-cancel').addEventListener('click', closeSetup);
  document.getElementById('add-avatar').addEventListener('click', () => addRow());
  document.getElementById('setup-save').addEventListener('click', saveSetup);
}

async function openSetup(isWizard) {
  const cfg = await fetch('/api/config').then((r) => r.json());
  document.getElementById('setup-title').textContent = isWizard ? 'Welcome — set up your team' : 'Setup';
  document.getElementById('setup-intro').textContent = isWizard
    ? 'Name your colleagues and assign each a role. You can change any of this later from the ⚙ Setup button. Changes apply on your next message — no restart needed.'
    : 'Adjust your team and settings. Changes apply on your next message.';

  document.getElementById('cfg-projectroot').value = cfg.projectRoot || '';
  document.getElementById('cfg-permission').value = cfg.permissionMode || 'acceptEdits';
  const note = document.getElementById('cfg-projectroot-note');
  if (cfg.projectOverridden) {
    note.textContent = 'Currently overridden by a --project flag or AMS_TRIO_PROJECT_ROOT env var; this field is ignored until that is removed.';
  } else {
    note.textContent = 'Relative paths resolve against the ams-trio folder. With permissionMode acceptEdits, agents edit real files here.';
  }

  rowsEl.innerHTML = '';
  for (const a of cfg.avatars) addRow(a);
  hideError();
  overlay.classList.remove('hidden');
}

function closeSetup() { overlay.classList.add('hidden'); }

function addRow(avatar) {
  const row = rowTemplate.content.firstElementChild.cloneNode(true);
  const nameEl = row.querySelector('.row-name');
  const roleEl = row.querySelector('.row-role');
  const modelEl = row.querySelector('.row-model');
  const avatarEl = row.querySelector('.row-avatar');
  const accentEl = row.querySelector('.row-accent');
  const thumb = row.querySelector('.row-thumb');

  for (const r of roles) roleEl.add(new Option(r.title, r.key));
  modelEl.add(new Option('Role default', ''));
  for (const m of models) modelEl.add(new Option(m.label, m.id));
  for (const img of images) avatarEl.add(new Option(img, img));

  nameEl.value = avatar?.name || '';
  roleEl.value = avatar?.role || roles[0]?.key;
  modelEl.value = avatar?.model || '';
  avatarEl.value = avatar?.avatar || roleDefault(roleEl.value)?.defaultAvatar || images[0];
  accentEl.value = avatar?.accent || '#888888';
  if (avatar?.id) row.dataset.id = avatar.id;
  thumb.src = `/avatars/${avatarEl.value}`;

  roleEl.addEventListener('change', () => {
    // When role changes, suggest that role's default avatar if the user hasn't picked one specially.
    const def = roleDefault(roleEl.value);
    if (def?.defaultAvatar && images.includes(def.defaultAvatar)) {
      avatarEl.value = def.defaultAvatar;
      thumb.src = `/avatars/${avatarEl.value}`;
    }
  });
  avatarEl.addEventListener('change', () => { thumb.src = `/avatars/${avatarEl.value}`; });
  row.querySelector('.row-remove').addEventListener('click', () => row.remove());

  rowsEl.appendChild(row);
}

function roleDefault(key) { return roles.find((r) => r.key === key); }

function gather() {
  const avatars = [...rowsEl.querySelectorAll('.avatar-row')].map((row) => ({
    id: row.dataset.id || '',
    name: row.querySelector('.row-name').value.trim(),
    role: row.querySelector('.row-role').value,
    model: row.querySelector('.row-model').value,
    avatar: row.querySelector('.row-avatar').value,
    accent: row.querySelector('.row-accent').value,
  }));
  return {
    projectRoot: document.getElementById('cfg-projectroot').value,
    permissionMode: document.getElementById('cfg-permission').value,
    setupComplete: true,
    avatars,
  };
}

async function saveSetup() {
  hideError();
  const saveBtn = document.getElementById('setup-save');
  saveBtn.disabled = true;
  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(gather()),
    });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || 'Save failed');
    closeSetup();
    await buildPanels();
    checkAuth();
  } catch (err) {
    showError(String(err.message || err));
  } finally {
    saveBtn.disabled = false;
  }
}

function showError(msg) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
function hideError() { errEl.classList.add('hidden'); }
