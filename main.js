// Ghost Overlay - main process.
// Owns the invisible window, global hotkeys, screen capture, and all API calls
// (keys never leave this process except to the two API hosts).

const {
  app, BrowserWindow, globalShortcut, ipcMain, desktopCapturer,
  screen, session, systemPreferences, shell,
} = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  anthropicKey: '',
  openaiKey: '',
  sttKey: '',
  sttEngine: 'auto',       // 'auto' (OpenAI if its key exists), 'openai' or 'groq'
  sttLang: 'en',           // ISO code, or '' to auto-detect
  sttHints: '',            // names and terms to spell correctly
  profile: '',             // folder name under profiles/, or '' for none
  provider: 'auto',        // 'auto' (picks per task), 'anthropic' or 'openai'
  anthropicModel: 'auto',  // 'auto' or a model id
  openaiModel: 'auto',
  webSearch: false,
  systemAudio: false,
  opacity: 0.9,
  bounds: null,
};

let win = null;
let cfg = { ...DEFAULTS };
let clickThrough = false;
const inflight = new Map(); // request id -> AbortController

// ---------- config ----------
const cfgPath = () => path.join(app.getPath('userData'), 'config.json');

function loadCfg() {
  try {
    const saved = JSON.parse(fs.readFileSync(cfgPath(), 'utf8'));
    if (saved.model && !saved.anthropicModel) saved.anthropicModel = saved.model;
    delete saved.model;
    cfg = { ...DEFAULTS, ...saved };
  } catch {
    cfg = { ...DEFAULTS };
  }
}

function saveCfg() {
  try {
    fs.mkdirSync(path.dirname(cfgPath()), { recursive: true });
    fs.writeFileSync(cfgPath(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
  } catch (e) {
    console.error('[ghost] could not save config:', e.message);
  }
}

// ---------- window ----------
function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const b = cfg.bounds || {
    width: 440,
    height: 620,
    x: area.x + area.width - 460,
    y: area.y + 40,
  };

  win = new BrowserWindow({
    ...b,
    minWidth: 320,
    minHeight: 260,
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    minimizable: false,
    maximizable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // The line that keeps this window out of screen shares and recordings.
  win.setContentProtection(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  const remember = () => {
    if (win && !win.isDestroyed()) cfg.bounds = win.getBounds();
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('closed', () => { win = null; });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function toggleVisible() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else win.showInactive();
}

function setClickThrough(on) {
  clickThrough = on;
  if (!win) return;
  win.setIgnoreMouseEvents(on, { forward: true });
  send('clickthrough', on);
}

function hotkey(name) {
  if (win && !win.isVisible()) win.showInactive();
  // Capture waits for a typed question, so give the overlay keyboard focus.
  if (win && name === 'capture') { win.show(); win.focus(); }
  send('hotkey', name);
}

function registerShortcuts() {
  const map = {
    'Control+Alt+H': toggleVisible,
    'Control+Alt+T': () => setClickThrough(!clickThrough),
    'Control+Alt+S': () => hotkey('capture'),
    'Control+Alt+A': () => hotkey('audio'),
    'Control+Alt+C': () => hotkey('listen'),
    'Control+Alt+P': () => hotkey('provider'),
    'Control+Alt+Q': () => app.quit(),
  };
  for (const [combo, fn] of Object.entries(map)) {
    if (!globalShortcut.register(combo, fn)) {
      console.warn('[ghost] could not register hotkey', combo);
    }
  }
}

// ---------- screen capture ----------
const PERMISSION_HELP = 'Screen Recording is not allowed yet. Open System Settings > Privacy & Security > Screen & System Audio Recording, turn on Electron (and Terminal if it is listed), then quit Ghost with Ctrl+Opt+Q and start it again.';

async function captureScreen() {
  const before = process.platform === 'darwin'
    ? systemPreferences.getMediaAccessStatus('screen')
    : 'granted';

  const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = Math.min(1, 1568 / disp.size.width);
  const thumbnailSize = {
    width: Math.round(disp.size.width * scale),
    height: Math.round(disp.size.height * scale),
  };

  let sources = [];
  try {
    sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
  } catch (e) {
    // macOS rejects the call outright when Screen Recording is not allowed.
    return { ok: false, needsPermission: true, error: PERMISSION_HELP };
  }

  const src = sources.find((s) => String(s.display_id) === String(disp.id)) || sources[0];
  if (before !== 'granted' || !src || src.thumbnail.isEmpty()) {
    return { ok: false, needsPermission: true, error: PERMISSION_HELP };
  }
  return { ok: true, data: src.thumbnail.toJPEG(80).toString('base64') };
}

// ---------- speech to text ----------
// OpenAI's transcribe models are the most accurate; Groq's Whisper is the free option.
// Models are tried in order, so an account without the newest one still works.
const STT = {
  openai: {
    url: 'https://api.openai.com/v1/audio/transcriptions',
    models: ['gpt-transcribe', 'gpt-4o-transcribe', 'whisper-1'],
  },
  groq: {
    url: 'https://api.groq.com/openai/v1/audio/transcriptions',
    models: ['whisper-large-v3'],
  },
};

function sttKeys() {
  const extra = (cfg.sttKey || '').trim();
  return {
    groq: extra.startsWith('gsk_') ? extra : '',
    openai: (cfg.openaiKey || '').trim() || (extra.startsWith('sk-') ? extra : ''),
  };
}

async function transcribe(arrayBuffer) {
  const keys = sttKeys();
  let engine = cfg.sttEngine === 'groq' || cfg.sttEngine === 'openai' ? cfg.sttEngine : (keys.openai ? 'openai' : 'groq');
  if (!keys[engine]) engine = engine === 'openai' ? 'groq' : 'openai';
  if (!keys[engine]) return { ok: false, error: 'Audio needs an OpenAI key or a Groq speech key in Settings.' };

  const { url, models } = STT[engine];
  let lastError = 'no model available';
  for (const model of models) {
    const fd = new FormData();
    fd.append('file', new Blob([arrayBuffer], { type: 'audio/webm' }), 'audio.webm');
    fd.append('model', model);
    fd.append('response_format', 'json');
    // A fixed language stops short clips being mis-detected as another language.
    if (cfg.sttLang) fd.append('language', cfg.sttLang);
    // Names and jargon listed here are spelled correctly more often.
    if ((cfg.sttHints || '').trim()) fd.append('prompt', cfg.sttHints.trim());

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + keys[engine] },
        body: fd,
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, text: j.text || '', model };
      lastError = (j.error && j.error.message) || 'HTTP ' + res.status;
      // 400/404 usually means this model or one of its options is unavailable: try the next.
      if (res.status !== 400 && res.status !== 404) break;
    } catch (e) {
      lastError = e.message;
      break;
    }
  }
  return { ok: false, error: 'Speech-to-text (' + engine + ') failed: ' + lastError };
}

// ---------- profiles ----------
// One folder per profile under profiles/. Every .md and .txt file in the folder is
// sent with each question, profile.md first.
const PROFILE_DIR = path.join(__dirname, 'profiles');
const PROFILE_MAX_CHARS = 60000;

function listProfiles() {
  try {
    return fs.readdirSync(PROFILE_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function loadProfile(name) {
  if (!name || !listProfiles().includes(name)) return '';
  const dir = path.join(PROFILE_DIR, name);
  let files = [];
  try {
    files = fs.readdirSync(dir)
      .filter((f) => /\.(md|txt)$/i.test(f))
      .sort((a, b) => (a === 'profile.md' ? -1 : b === 'profile.md' ? 1 : a.localeCompare(b)));
  } catch {
    return '';
  }
  const read = (p) => {
    try { return fs.readFileSync(p, 'utf8').trim(); } catch { return ''; }
  };
  // about-me.md at the top of profiles/ is shared by every profile; the folder's own files follow.
  const notes = [read(path.join(PROFILE_DIR, 'about-me.md')), ...files.map((f) => read(path.join(dir, f)))]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, PROFILE_MAX_CHARS);
  if (!notes) return '';
    return [
    'ACTIVE PROFILE: ' + name + '.',
    'about-me is reference only. The active profile is the personality. Speak as that personality.',
    'Follow the profile\'s "How to answer" section. It outranks about-me.',
    'Do not retell Spinny, Cars24, or Licious unless the profile says to, or the user asks for employment history.',
    'Do not change real dates or real numbers from those jobs.',
    'Do not say you have not worked in a field. Do not call an answer hypothetical. Do not add a bracket note.',
    '',
    notes,
  ].join('\n');
}

// ---------- model choice ----------
const TIERS = {
  anthropic: { fast: 'claude-haiku-5-5', balanced: 'claude-sonnet-5-5', smart: 'claude-opus-5-5' },
  openai: { fast: 'gpt-6-luna', balanced: 'gpt-6.1-terra', smart: 'gpt-6.1-sol' },
};

const HARD = /\b(analy[sz]e|analysis|compare|trade-?offs?|strategy|explain why|step by step|derive|prove|calculate|estimate|debug|code|algorithm|root cause|pros and cons)\b/i;

// Tier rule: live speech needs speed, hard questions need the strongest model,
// everything else (typed questions, screenshots) gets the balanced one.
function pickTier(task, text) {
  if (task.convo) return 'fast';
  if (text.length > 400 || HARD.test(text)) return 'smart';
  if (task.mode === 'audio') return 'fast';
  return 'balanced';
}

// When the provider is set to Auto, this table decides who answers what.
// Edit it freely: each entry is [provider, model].
const AUTO_ROUTE = {
  fast: ['openai', 'gpt-6-luna'],              // live conversation, push-to-talk: cheapest and quick
  screen: ['openai', 'gpt-6.1-terra'],         // screenshots: built for visual reasoning
  balanced: ['anthropic', 'claude-sonnet-5-5'],// typed questions
  smart: ['anthropic', 'claude-opus-5-5'],     // long or analytical questions
};

const OTHER = { anthropic: 'openai', openai: 'anthropic' };
const LABEL = { anthropic: 'Claude', openai: 'OpenAI' };
const hasKey = (p) => !!(cfg[p + 'Key'] || '').trim();

// Returns the ordered list of [provider, model] to try for this question.
function route(task, text, hasImage) {
  const tier = pickTier(task, text);

  if (cfg.provider === 'anthropic' || cfg.provider === 'openai') {
    const p = cfg.provider;
    const chosen = cfg[p + 'Model'] || 'auto';
    return [[p, chosen === 'auto' ? TIERS[p][tier] : chosen]];
  }

  let first;
  if (cfg.webSearch && tier !== 'fast') first = ['anthropic', TIERS.anthropic[tier]]; // web search is Claude only
  else if (hasImage && tier === 'balanced') first = AUTO_ROUTE.screen;
  else first = AUTO_ROUTE[tier];

  // Same tier on the other provider is the backup.
  const backup = [OTHER[first[0]], TIERS[OTHER[first[0]]][tier]];
  return [first, backup].filter(([p]) => hasKey(p));
}

// ---------- chat (streaming, Claude or GPT) ----------
function buildRequest(provider, key, model, { system, history, text, image }, profile) {
  if (provider === 'openai') {
    const user = image
      ? [
          { type: 'text', text },
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + image } },
        ]
      : text;
    return {
      url: 'https://api.openai.com/v1/chat/completions',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: {
        model,
        stream: true,
        max_completion_tokens: 4096,
        messages: [
          { role: 'system', content: profile ? profile + '\n\n' + system : system },
          ...history,
          { role: 'user', content: user },
        ],
      },
      delta: (ev) => ev.choices && ev.choices[0] && ev.choices[0].delta && ev.choices[0].delta.content,
    };
  }

  const user = image
    ? [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
        { type: 'text', text },
      ]
    : text;
  const body = {
    model,
    max_tokens: 1024,
    stream: true,
    // The profile goes first and is cached, so repeat questions stay fast and cheap.
    system: profile
      ? [
          { type: 'text', text: profile, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: system },
        ]
      : system,
    messages: [...history, { role: 'user', content: user }],
  };
  if (cfg.webSearch) {
    body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2 }];
  }
  return {
    url: 'https://api.anthropic.com/v1/messages',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body,
    delta: (ev) => (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta' ? ev.delta.text : ''),
  };
}

// One streaming request. Resolves with an error message or null, and whether any text arrived.
async function attempt(id, ctrl, provider, model, payload, profile) {
  const req = buildRequest(provider, cfg[provider + 'Key'].trim(), model, payload, profile);
  let streamed = false;
  let error = null;
  try {
    const res = await fetch(req.url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: req.headers,
      body: JSON.stringify(req.body),
    });

    if (!res.ok) {
      const raw = await res.text();
      let msg = 'HTTP ' + res.status;
      try { msg = JSON.parse(raw).error.message || msg; } catch { /* keep status */ }
      throw new Error(msg);
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        let ev;
        try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; } // skips "[DONE]"
        const piece = req.delta(ev);
        if (piece) {
          streamed = true;
          send('ai:delta', { id, text: piece });
        }
        if (ev.type === 'error' || ev.error) {
          error = (ev.error && ev.error.message) || 'Stream error';
        }
      }
    }
  } catch (e) {
    error = e.name === 'AbortError' ? 'Cancelled' : e.message;
  }
  return { error, streamed };
}

async function askAI(payload) {
  const { id, task = {}, text = '' } = payload;
  const plan = route(task, text, !!payload.image);
  if (!plan.length) {
    const need = cfg.provider === 'openai' ? 'OpenAI' : cfg.provider === 'anthropic' ? 'Anthropic' : 'an Anthropic or OpenAI';
    return send('ai:done', { id, error: 'Add ' + need + ' API key in Settings.' });
  }

  const ctrl = new AbortController();
  inflight.set(id, ctrl);
  const profile = loadProfile(cfg.profile);
  const failures = [];
  let used = '';
  try {
    for (const [provider, model] of plan) {
      used = model;
      const r = await attempt(id, ctrl, provider, model, payload, profile);
      if (!r.error) {
        const note = failures.length ? ' (backup after ' + failures[0] + ')' : '';
        return send('ai:done', { id, model: model + note, error: null });
      }
      failures.push(LABEL[provider] + ' ' + model + ': ' + r.error);
      // Only fall back if nothing was shown yet and the user did not cancel.
      if (r.streamed || r.error === 'Cancelled') break;
    }
  } finally {
    inflight.delete(id);
  }
  send('ai:done', { id, model: used, error: failures.join(' | ') });
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('cfg:get', () => cfg);
  ipcMain.handle('cfg:set', (_e, patch) => {
    cfg = { ...cfg, ...patch };
    saveCfg();
    return cfg;
  });
  ipcMain.handle('profiles:list', () => listProfiles());
  ipcMain.handle('screen:capture', () => captureScreen());
  ipcMain.handle('stt:transcribe', (_e, buf) => transcribe(buf));
  ipcMain.handle('perm:mic', async () => {
    if (process.platform !== 'darwin') return true;
    return systemPreferences.askForMediaAccess('microphone');
  });
  ipcMain.on('ai:ask', (_e, payload) => { askAI(payload); });
  ipcMain.on('ai:cancel', (_e, id) => {
    const c = inflight.get(id);
    if (c) c.abort();
  });
  ipcMain.on('win:hide', () => win && win.hide());
  ipcMain.on('app:quit', () => app.quit());
  ipcMain.on('open:screen-settings', () => {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  });
}

// ---------- app lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => win && win.showInactive());

  app.whenReady().then(() => {
    loadCfg();
    // No Dock icon: the Dock is visible in a screen share, the overlay is not.
    if (app.dock) app.dock.hide();

    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
      cb(permission === 'media' || permission === 'display-capture');
    });
    // Lets "conversation" mode hear system audio (the other people on a call).
    session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
      desktopCapturer.getSources({ types: ['screen'] })
        .then((s) => cb({ video: s[0], audio: 'loopback' }))
        .catch(() => cb({}));
    });

    registerIpc();
    createWindow();
    registerShortcuts();
  });

  app.on('before-quit', saveCfg);
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
