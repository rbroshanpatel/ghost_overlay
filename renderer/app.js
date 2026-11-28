// Ghost Overlay - UI logic for the five modes.
const $ = (id) => document.getElementById(id);
const api = window.ghost;

const SYSTEM = [
  'You are a discreet on-screen assistant helping the user during a live presentation, recording or meeting.',
  'Write in plain, simple English: short sentences, everyday words, no jargon unless the active profile asks for that level.',
  'For factual questions: lead with the answer in one line, then at most 3 to 5 short bullets with concrete facts, numbers and names.',
  'For questions aimed at the user (about them, their work, their views, or how they would handle something):',
  'write what they can say out loud, in first person, warm and confident, like a real person talking.',
  'Tell it as a short story: the situation, what they did, the result with a number, and why it matters. 4 to 7 sentences.',
  'When the user names a role, describes a job, or shares a job description, treat the latest one in the conversation as the active target role until they change it. A role title or brief description is enough; do not require a full job description.',
  'Tailor answers to that role: identify the relevant requirements, surface matching skills demonstrated by the user\'s real projects, and use the role\'s language naturally.',
  'Do not claim the user has a skill, responsibility, achievement or experience unless the profile or conversation supports it.',
  'For an uncovered requirement, connect the closest real transferable experience and explain how the user would approach the work.',
  'If the user asks to practice an answer requiring experience they have not provided, offer a clearly labeled hypothetical practice version with placeholders or a reminder to replace any untrue details.',
  'When a job description is pasted without a question, briefly identify the role\'s key skills, match them to the user\'s evidence, and name any gaps to practice.',
  'If you are not sure of a fact about the world, say so plainly instead of guessing.',
  'No preamble, no closing remarks, no em dashes.',
].join(' ');

const CONVO = [
  'You are receiving a live transcript of what is being said.',
  'Respond only when the newest segment contains a question, a factual claim worth verifying or correcting,',
  'or a topic where a key fact would clearly help the user. Otherwise reply with exactly SKIP and nothing else.',
].join(' ');

const SCREEN_DEFAULT = 'Look at my screen and help: answer any question shown, or give the key facts I should know about what is on screen.';

// Whisper tends to invent these on near-silent audio.
const NOISE = new Set(['you', 'thank you.', 'thank you', 'thanks for watching!', 'thanks for watching.', 'bye.', '.']);

const NAMES = { anthropic: 'Anthropic', openai: 'OpenAI' };
const provider = () => (cfg.provider === 'openai' || cfg.provider === 'anthropic' ? cfg.provider : 'auto');
const PROV_LABEL = { auto: 'Auto', anthropic: 'Claude', openai: 'GPT' };
const ready = () => (provider() === 'auto' ? !!(cfg.anthropicKey || cfg.openaiKey) : !!cfg[provider() + 'Key']);
const missingMsg = () => (provider() === 'auto' ? 'an Anthropic or OpenAI' : 'your ' + NAMES[provider()]) + ' API key'

let cfg = {};
let mode = 'text';
const history = [];        // completed {role, content} pairs sent back as context
let queue = Promise.resolve();
let reqSeq = 0;
const pending = new Map(); // request id -> {onDelta, onDone}
let convoBacklog = 0;

const log = $('log');
const input = $('input');
const statusEl = $('status');
const dot = $('dot');

// ---------- small helpers ----------
function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function md(s) {
  let h = esc(s);
  h = h.replace(/```\w*\n?([\s\S]*?)```/g, (_m, c) => '<pre><code>' + c + '</code></pre>');
  h = h.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/^#{1,4} (.+)$/gm, '<b>$1</b>');
  h = h.replace(/^[-*] (.+)$/gm, '• $1');
  return h;
}

function setStatus(text, kind) {
  statusEl.textContent = text || '';
  statusEl.className = kind || '';
}

function idleStatus() {
  setStatus(listening ? 'Listening...' : '');
}

function addMsg(role, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + role;
  el.innerHTML = role === 'assistant' ? md(text) : esc(text);
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}

// ---------- Claude ----------
api.onDelta(({ id, text }) => {
  const p = pending.get(id);
  if (p) p.onDelta(text);
});
api.onDone(({ id, error, model }) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  p.onDone(error, model);
});

// Resolves with the id of the model that answered.
function callAI(payload, onDelta) {
  return new Promise((resolve, reject) => {
    const id = ++reqSeq;
    pending.set(id, { onDelta, onDone: (err, model) => (err ? reject(new Error(err)) : resolve(model)) });
    api.ask({ id, ...payload });
  });
}

// All requests run one at a time, in order.
function ask(text, opts) {
  queue = queue.then(() => doAsk(text, opts || {})).catch((e) => setStatus(e.message, 'err'));
  return queue;
}

async function doAsk(text, { image, convo, transcript }) {
  if (!ready()) {
    openSettings(true);
    throw new Error('Add ' + missingMsg() + ' in Settings first.');
  }
  const userText = convo
    ? 'Earlier transcript:\n' + transcript + '\n\nNewest segment:\n"' + text + '"'
    : text;

  let full = '';
  let el = null;
  const show = () => {
    if (!el) el = addMsg('assistant', '');
    el.innerHTML = md(full);
    log.scrollTop = log.scrollHeight;
  };

  setStatus('Thinking...');
  let model = '';
  try {
    model = await callAI({
      system: convo ? SYSTEM + '\n\n' + CONVO : SYSTEM,
      history: history.slice(-16),
      text: userText,
      image,
      task: { mode, convo: !!convo },
    }, (d) => {
      full += d;
      // In conversation mode, hold back until we know it is not a SKIP.
      if (convo && (full.length < 5 || full.trimStart().startsWith('SKIP'))) return;
      show();
    });
  } finally {
    idleStatus();
  }

  const out = full.trim();
  if (convo && (out === '' || out.startsWith('SKIP'))) return;
  if (!out) throw new Error('The model returned an empty answer.');
  show();
  if (model) {
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = model;
    el.appendChild(tag);
  }
  history.push(
    { role: 'user', content: (image ? '[screenshot was attached] ' : '') + text },
    { role: 'assistant', content: out },
  );
}

// ---------- text + screen ----------
function sendTyped() {
  const t = input.value.trim();
  if (pendingShot) {
    input.value = '';
    sendShot(t);
    return;
  }
  if (!t) return;
  input.value = '';
  if (mode === 'screen' || mode === 'both') {
    captureAndAsk(t);
    return;
  }
  addMsg('user', t);
  ask(t);
}

async function captureAndAsk(question) {
  setStatus('Capturing screen...');
  const r = await api.capture();
  if (!r.ok) {
    setStatus(r.error, 'err');
    if (r.needsPermission) openSettings(true);
    return;
  }
  addMsg('user', '[screen] ' + (question || 'What is on my screen?'));
  ask(question || SCREEN_DEFAULT, { image: r.data });
}

// Capture now, ask after: the screenshot waits while you type your own question.
// Enter with an empty box (or the capture hotkey again) sends the default question.
let pendingShot = null;

async function captureAndHold() {
  if (pendingShot) {
    sendShot('');
    return;
  }
  const typed = input.value.trim();
  if (typed) {
    input.value = '';
    captureAndAsk(typed);
    return;
  }
  setStatus('Capturing screen...');
  const r = await api.capture();
  if (!r.ok) {
    setStatus(r.error, 'err');
    if (r.needsPermission) openSettings(true);
    return;
  }
  pendingShot = r.data;
  input.placeholder = 'Screenshot ready. Type your question, or press Enter to ask the default';
  input.focus();
  setStatus('Screenshot captured. Enter to send, Esc to cancel.', 'warn');
}

function sendShot(question) {
  const image = pendingShot;
  pendingShot = null;
  input.placeholder = HINTS[mode];
  addMsg('user', '[screen] ' + (question || 'What is on my screen?'));
  ask(question || SCREEN_DEFAULT, { image });
}

function cancelShot() {
  if (!pendingShot) return;
  pendingShot = null;
  input.placeholder = HINTS[mode];
  setStatus('Screenshot discarded.');
}

// ---------- audio plumbing ----------
let micStream = null;
let extraStreams = [];
let audioCtx = null;
let analyser = null;
let recDest = null;

async function openAudio(withSystem) {
  if (!cfg.sttKey && !cfg.openaiKey) {
    openSettings(true);
    throw new Error('Audio modes need an OpenAI key or a Groq speech key in Settings.');
  }
  const allowed = await api.micPermission();
  if (!allowed) throw new Error('Microphone permission was denied. Allow it in System Settings > Privacy & Security > Microphone.');

  micStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  audioCtx = new AudioContext();
  recDest = audioCtx.createMediaStreamDestination();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  const connect = (stream) => {
    const node = audioCtx.createMediaStreamSource(stream);
    node.connect(recDest);
    node.connect(analyser);
  };
  connect(micStream);

  if (withSystem) {
    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      ds.getVideoTracks().forEach((t) => t.stop());
      if (!ds.getAudioTracks().length) throw new Error('no system audio track');
      connect(new MediaStream(ds.getAudioTracks()));
      extraStreams.push(ds);
    } catch (e) {
      setStatus('System audio is not available here, using the mic only.', 'warn');
    }
  }
}

function closeAudio() {
  [micStream, ...extraStreams].forEach((s) => s && s.getTracks().forEach((t) => t.stop()));
  micStream = null;
  extraStreams = [];
  if (audioCtx) audioCtx.close().catch(() => {});
  audioCtx = null;
  analyser = null;
  recDest = null;
  dot.classList.remove('live', 'voice');
}

function level() {
  const b = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(b);
  let sum = 0;
  for (const v of b) sum += v * v;
  return Math.sqrt(sum / b.length);
}

function newRecorder() {
  const chunks = [];
  const r = new MediaRecorder(recDest.stream, { mimeType: 'audio/webm;codecs=opus' });
  r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((res) => { r.onstop = () => res(new Blob(chunks, { type: 'audio/webm' })); });
  r.start();
  return {
    stop() {
      if (r.state !== 'inactive') r.stop();
      return done;
    },
  };
}

async function transcribe(blob) {
  const r = await api.transcribe(await blob.arrayBuffer());
  if (!r.ok) throw new Error(r.error);
  const text = (r.text || '').trim();
  return NOISE.has(text.toLowerCase()) ? '' : text;
}

// ---------- mode 2: push-to-talk ----------
let ptt = null;

async function togglePTT() {
  if (listening) return;
  if (!ptt) {
    try {
      await openAudio(false);
      ptt = newRecorder();
      dot.classList.add('live');
      $('btnMic').classList.add('on');
      $('btnMic').textContent = 'Stop and send';
      setStatus('Recording... press again to send');
    } catch (e) {
      closeAudio();
      setStatus(e.message, 'err');
    }
    return;
  }
  const rec = ptt;
  ptt = null;
  $('btnMic').classList.remove('on');
  $('btnMic').textContent = 'Talk';
  setStatus('Transcribing...');
  try {
    const blob = await rec.stop();
    closeAudio();
    const text = await transcribe(blob);
    if (!text) {
      setStatus('Did not catch that, try again.', 'warn');
      return;
    }
    if (mode === 'screen' || mode === 'both') {
      const r = await api.capture();
      if (r.ok) {
        addMsg('user', '[mic + screen] ' + text);
        ask(text, { image: r.data });
        return;
      }
    }
    addMsg('user', '[mic] ' + text);
    ask(text);
  } catch (e) {
    closeAudio();
    setStatus(e.message, 'err');
  }
}

// ---------- modes 3 and 5: continuous listening ----------
let listening = false;
let vadTimer = null;
let seg = null;
const transcript = [];
const VOICE_LEVEL = 0.012;   // RMS above this counts as speech
const END_SILENCE_MS = 1300; // pause that ends a spoken segment
const MAX_SEG_MS = 30000;

function startSeg() {
  seg = { rec: newRecorder(), start: Date.now(), voiceMs: 0, lastVoice: 0 };
}

function tick() {
  if (!seg || !analyser) return;
  const now = Date.now();
  if (level() > VOICE_LEVEL) {
    seg.voiceMs += 100;
    seg.lastVoice = now;
    dot.classList.add('voice');
  } else {
    dot.classList.remove('voice');
  }
  const spoke = seg.voiceMs >= 400;
  const age = now - seg.start;
  if (spoke && (now - seg.lastVoice > END_SILENCE_MS || age > MAX_SEG_MS)) cut(true);
  else if (!spoke && age > 10000) cut(false); // drop silent stretches
}

function cut(sendIt) {
  const old = seg;
  startSeg();
  const p = old.rec.stop();
  if (sendIt) p.then(handleSegment).catch((e) => setStatus(e.message, 'err'));
}

async function handleSegment(blob) {
  const text = await transcribe(blob);
  if (!text || text.length < 3) return;
  transcript.push(text);
  if (transcript.length > 40) transcript.shift();
  addMsg('heard', text);
  // If Claude is falling behind, keep the transcript but skip this request.
  if (convoBacklog >= 2) return;
  const earlier = transcript.slice(-12, -1).join('\n') || '(nothing yet)';
  let image;
  if (mode === 'both') {
    const r = await api.capture();
    if (r.ok) image = r.data;
  }
  convoBacklog++;
  ask(text, { convo: true, transcript: earlier, image }).finally(() => { convoBacklog--; });
}

async function toggleListen() {
  if (ptt) return;
  if (listening) {
    stopListen();
    return;
  }
  try {
    await openAudio(!!cfg.systemAudio);
  } catch (e) {
    closeAudio();
    setStatus(e.message, 'err');
    return;
  }
  listening = true;
  dot.classList.add('live');
  $('btnListen').classList.add('on');
  $('btnListen').textContent = 'Stop listening';
  if (!statusEl.classList.contains('warn')) setStatus('Listening...');
  startSeg();
  vadTimer = setInterval(tick, 100);
}

function stopListen() {
  clearInterval(vadTimer);
  vadTimer = null;
  listening = false;
  if (seg) {
    seg.rec.stop();
    seg = null;
  }
  closeAudio();
  $('btnListen').classList.remove('on');
  $('btnListen').textContent = 'Start listening';
  setStatus('');
}

// ---------- modes ----------
const HINTS = {
  text: 'Type a question, Enter to send',
  audio: 'Press Talk (Ctrl+Opt+A), speak, press again to send',
  convo: 'Start listening (Ctrl+Opt+C). I reply when I hear a question or a claim',
  screen: 'Capture screen (Ctrl+Opt+S), then type your question or press Enter',
  both: 'Listening plus a fresh screenshot with every reply',
};

function setMode(m) {
  mode = m;
  if (listening && m !== 'convo' && m !== 'both') stopListen();
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('btnMic').hidden = !(m === 'audio' || m === 'screen');
  $('btnListen').hidden = !(m === 'convo' || m === 'both');
  $('btnShot').hidden = !(m === 'screen' || m === 'both');
  if (!pendingShot) input.placeholder = HINTS[m];
}

// ---------- settings ----------
function fillSettings() {
  $('sProvider').value = provider();
  $('sAnthropic').value = cfg.anthropicKey || '';
  $('sOpenai').value = cfg.openaiKey || '';
  $('sStt').value = cfg.sttKey || '';
  $('sAModel').value = cfg.anthropicModel || 'auto';
  $('sSttEngine').value = cfg.sttEngine || 'auto';
  $('sLang').value = cfg.sttLang == null ? 'en' : cfg.sttLang;
  $('sHints').value = cfg.sttHints || '';
  $('sOModel').value = cfg.openaiModel || 'auto';
  $('sWeb').checked = !!cfg.webSearch;
  $('sSys').checked = !!cfg.systemAudio;
  $('sOpacity').value = cfg.opacity;
}

function openSettings(force) {
  const s = $('settings');
  s.hidden = force ? false : !s.hidden;
  if (!s.hidden) fillSettings();
}

async function saveSettings() {
  cfg = await api.setCfg({
    provider: $('sProvider').value,
    anthropicKey: $('sAnthropic').value.trim(),
    openaiKey: $('sOpenai').value.trim(),
    sttKey: $('sStt').value.trim(),
    anthropicModel: $('sAModel').value,
    sttEngine: $('sSttEngine').value,
    sttLang: $('sLang').value,
    sttHints: $('sHints').value.trim(),
    openaiModel: $('sOModel').value,
    webSearch: $('sWeb').checked,
    systemAudio: $('sSys').checked,
    opacity: Number($('sOpacity').value),
  });
  applyOpacity();
  showProvider();
  $('settings').hidden = true;
  setStatus(ready() ? 'Saved. Ready.' : 'Saved, but ' + missingMsg() + ' is still missing.', ready() ? '' : 'warn');
}

// The top-bar menu is a view over provider + per-provider model in the saved settings.
function currentChoice() {
  const p = provider();
  return p === 'auto' ? 'auto' : p + ':' + (cfg[p + 'Model'] || 'auto');
}

function showProvider() {
  const sel = $('selModel');
  const v = currentChoice();
  // A model typed into the config by hand still shows up as an option.
  if (![...sel.options].some((o) => o.value === v)) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = v.split(':')[1];
    sel.appendChild(o);
  }
  sel.value = v;
}

$('selModel').addEventListener('change', async (e) => {
  const v = e.target.value;
  const [p, model] = v === 'auto' ? ['auto'] : v.split(':');
  const patch = { provider: p };
  if (p !== 'auto') patch[p + 'Model'] = model;
  cfg = await api.setCfg(patch);
  showProvider();
  const label = e.target.selectedOptions[0].textContent;
  setStatus(ready() ? 'Answering with: ' + label : 'Selected ' + label + ', but ' + missingMsg() + ' is missing in Settings.', ready() ? '' : 'warn');
  e.target.blur();
});

async function switchProvider() {
  const next = { auto: 'anthropic', anthropic: 'openai', openai: 'auto' }[provider()];
  cfg = await api.setCfg({ provider: next });
  showProvider();
  setStatus(
    ready() ? 'Now using ' + PROV_LABEL[next] + '.' : 'Switched, but ' + missingMsg() + ' is missing in Settings.',
    ready() ? '' : 'warn',
  );
}

function applyOpacity() {
  document.documentElement.style.setProperty('--op', String(cfg.opacity || 0.9));
}

// ---------- profiles ----------
async function initProfiles() {
  const sel = $('selProfile');
  const names = await api.listProfiles();
  sel.innerHTML = '';
  for (const [value, label] of [['', 'No profile'], ...names.map((n) => [n, n])]) {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    sel.appendChild(o);
  }
  sel.value = names.includes(cfg.profile) ? cfg.profile : '';
  sel.hidden = names.length === 0;
}

$('selProfile').addEventListener('change', async (e) => {
  cfg = await api.setCfg({ profile: e.target.value });
  setStatus(cfg.profile ? 'Profile: ' + cfg.profile : 'Profile off.');
});

// ---------- wiring ----------
document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('btnSend').addEventListener('click', sendTyped);
$('btnMic').addEventListener('click', togglePTT);
$('btnListen').addEventListener('click', toggleListen);
$('btnShot').addEventListener('click', captureAndHold);
$('btnSettings').addEventListener('click', () => openSettings(false));
$('btnSave').addEventListener('click', saveSettings);
$('btnScreenPerm').addEventListener('click', () => api.openScreenSettings());
$('sOpacity').addEventListener('input', (e) => {
  document.documentElement.style.setProperty('--op', e.target.value);
});
$('btnClear').addEventListener('click', () => {
  log.innerHTML = '';
  history.length = 0;
  transcript.length = 0;
  idleStatus();
});
$('btnHide').addEventListener('click', () => api.hide());
$('btnQuit').addEventListener('click', () => api.quit());

input.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') cancelShot();
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendTyped();
  }
});

api.onHotkey((name) => {
  if (name === 'capture') {
    captureAndHold();
  } else if (name === 'provider') {
    switchProvider();
  } else if (name === 'audio') {
    if (mode === 'convo' || mode === 'both') toggleListen();
    else togglePTT();
  } else if (name === 'listen') {
    if (mode !== 'convo' && mode !== 'both') setMode('convo');
    toggleListen();
  }
});

api.onClickThrough((on) => { $('ct').hidden = !on; });

(async function init() {
  cfg = await api.getCfg();
  applyOpacity();
  setMode('text');
  showProvider();
  await initProfiles();
  if (cfg.profile) setStatus('Profile: ' + cfg.profile);
  if (!cfg.anthropicKey && !cfg.openaiKey) {
    openSettings(true);
    setStatus('Paste an Anthropic or OpenAI API key and press Save to start.');
  }
})();
