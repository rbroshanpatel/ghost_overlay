# Ghost Overlay: full project overview

This document explains what Ghost Overlay is, why it exists, and exactly how it works.
It is written so that another person or an AI assistant can understand the whole project
without reading the code first.

Built by Roshan Patel, November 2026.

---

## 1. What it is

Ghost Overlay is a desktop AI assistant for macOS. It is a small, semi-transparent window
that floats on top of every other app. I can see it, but it does not show up when I share
my screen or record it. That lets me use AI in the background while I present, record a
YouTube video or sit in a meeting: to check a fact, get a talking point, or understand
something on my screen, without the audience seeing the tool.

It can take input five ways: typed text, my voice, a live conversation it listens to, a
screenshot, or a screenshot plus live listening. It answers using either Claude (Anthropic)
or GPT (OpenAI), and it can pick the right model for each question automatically. It can
also answer in my own voice and context using "profiles": notes about me and the role I am
speaking as.

It runs only on my laptop. There is no server and no account system. It uses my own API keys.

## 2. The problem it solves

During a live presentation or call I sometimes need a fact, a number, or a better way to
say something, in seconds. Switching to a browser or a chat app is visible to everyone and
breaks my flow. Ghost Overlay keeps help in the corner of my screen, invisible to the
audience, and driven by keyboard shortcuts so I never have to click it mid-sentence.

## 3. Tech stack

| Part | Technology |
| --- | --- |
| App framework | Electron 45 (Chromium + Node.js in one desktop app) |
| Language | Plain JavaScript, HTML and CSS. No frameworks, no build step |
| Answer models | Anthropic Messages API (Claude) and OpenAI Chat Completions API (GPT), both streamed |
| Speech to text | OpenAI transcription API (gpt-transcribe, falling back to gpt-4o-transcribe, then whisper-1) or Groq (Whisper Large v3) |
| Audio | Web Audio API for level detection, MediaRecorder for recording (WebM/Opus) |
| Screen capture | Electron desktopCapturer |
| Storage | One JSON settings file on disk |

## 4. File structure

```
ghost-overlay/
├── start.command        Double-click launcher. Installs Electron on first run, starts the app in the background.
├── uninstall.command    Double-click remover. Quits the app, deletes saved settings and keys, deletes the folder.
├── package.json         App name, Electron dependency, packaging settings.
├── main.js              The "main process": window, hotkeys, screen capture, all API calls, model routing, profiles.
├── preload.js           A narrow, safe bridge that lets the window talk to main.js.
├── renderer/
│   ├── index.html       The overlay's layout: top bar, mode buttons, settings panel, chat log, input box.
│   ├── style.css        Dark, semi-transparent look with adjustable opacity.
│   └── app.js           The "renderer": the five modes, audio recording, prompts, chat history, settings UI.
├── profiles/
│   ├── about-me.md      Shared background sent with every profile.
│   ├── README.md        How profiles work.
│   └── <Profile name>/profile.md   One folder per profile: Product Manager, Analytics, AI Engineer,
│                                   Freelance, Youtube, Communication.
├── README.md            User guide.
└── PROJECT_OVERVIEW.md  This document.
```

Settings and API keys are stored outside the folder, at
`~/Library/Application Support/ghost-overlay/config.json`, readable only by my user account.

## 5. Architecture

Electron apps have two sides, and I kept a strict line between them.

**Main process (`main.js`)** has full access to the computer. It owns:
- the window and its invisibility settings,
- global keyboard shortcuts,
- screen capture,
- every network call to Anthropic, OpenAI and Groq,
- the API keys,
- loading profile files from disk,
- reading and writing the settings file.

**Renderer (`renderer/app.js`)** is the web page inside the window. It owns the user
interface, the five modes, microphone recording, voice detection, chat history and the
prompts. It has no direct access to the disk, the network keys or Node.js.

**Preload (`preload.js`)** connects the two with a small, fixed list of functions exposed
as `window.ghost` (get/save settings, capture screen, transcribe audio, ask the AI, cancel,
list profiles, hide, quit, and listeners for streamed answers and hotkeys). Context
isolation is on and Node integration is off.

Why this matters: the API keys never reach the web page. Even if something odd were loaded
into the page, it could not read the keys or call arbitrary system functions.

### How a question flows through the app

1. I type, speak or capture. The renderer builds the request: the question text, an
   optional screenshot, the last 16 chat messages for context, and the task type
   (which mode, live conversation or not).
2. The renderer sends it to the main process through `window.ghost.ask`.
3. The main process decides which provider and model should answer (section 9), adds the
   active profile (section 11), and calls the API with streaming turned on.
4. As text arrives, the main process forwards each piece to the window, so the answer
   appears word by word.
5. When it finishes, the window shows a small tag with the model that wrote the answer.

Requests are queued and run one at a time, in order, so answers never overlap.

## 6. The invisible window

The core trick is one Electron call, `win.setContentProtection(true)`. On macOS this marks
the window as excluded from screen capture, so screen sharing in apps like Zoom, Google Meet
and Teams, and screen recorders, leave it out while it stays visible on my own display.

Other window settings that make it behave like an overlay:
- frameless and transparent, with a semi-transparent dark panel (opacity adjustable from 30% to 100%);
- always on top at the highest level, so it stays above full-screen apps and slides;
- visible on every desktop space, including full-screen spaces;
- no Dock icon and no taskbar entry, because the Dock itself is visible in a screen share;
- optional click-through mode, where mouse clicks pass through the overlay to the app behind it;
- default size 440 x 620 in the top-right corner, draggable and resizable, and it remembers
  its position;
- only one copy can run at a time.

Limits I am honest about: this only hides it from software capture. A camera pointed at
the screen still sees it, and behaviour can vary by app and macOS version, so I test it
with the actual app before relying on it.

## 7. The five modes

### Mode 1: Text
I type a question and press Enter. The answer streams in.

### Mode 2: Audio (push to talk)
I press Talk (or Ctrl+Opt+A), speak, and press again. The recording is sent for
transcription, the text appears in the chat, and the AI answers it.

### Mode 3: Conversation (continuous listening)
I press Start listening (or Ctrl+Opt+C) and the app listens nonstop. It works like this:
- **Voice detection:** every 100 ms it measures the microphone's loudness. Sound above a
  threshold counts as speech.
- **Segmenting:** a segment ends after 1.3 seconds of silence, or after 30 seconds of
  continuous talking. A segment needs at least 0.4 seconds of speech to count, and silent
  stretches of 10 seconds are thrown away without being sent.
- **Transcription:** each finished segment is transcribed and shown in grey italics.
  Common phantom phrases that transcription models invent on near-silent audio
  ("thank you", "thanks for watching") are filtered out.
- **Deciding when to speak:** each segment goes to the AI with the previous 11 segments as
  context, plus an instruction to reply only if the newest segment contains a question,
  a factual claim worth checking or correcting, or a topic where a key fact would help.
  Otherwise the model replies with the single word SKIP, which the app hides. This stops
  the overlay from answering every sentence.
- **Keeping up:** if two requests are already waiting, new segments are still added to the
  transcript but do not trigger a new answer, so the app never falls minutes behind.
- **Optional system audio:** a setting lets it also capture the computer's own sound (the
  other people on a call), mixed with the microphone. This is experimental; if it is not
  available the app falls back to the microphone and says so.

### Mode 4: Screen
I press Ctrl+Opt+S. The app takes a screenshot of the display my mouse is on, then waits.
I can type my own question and press Enter, press Enter with the box empty (or the hotkey
again) to ask a default question ("answer any question on screen or give the key facts"),
or press Esc to discard it. Because the overlay is excluded from capture, it never appears
in its own screenshot. The screenshot is resized to at most 1,568 pixels wide and sent as
JPEG to keep it fast and cheap.

### Mode 5: Screen + Audio
Continuous listening as in Mode 3, but every answer also includes a fresh screenshot, so
the AI can connect what is being said with what is on screen.

## 8. Speech to text

Neither Claude nor the answer models transcribe audio here, so the app uses a dedicated
transcription service. There is a setting to choose which one:

| Choice | What it uses |
| --- | --- |
| Auto | OpenAI if an OpenAI key is saved, otherwise Groq |
| OpenAI | Most accurate. Tries gpt-transcribe first, then gpt-4o-transcribe, then whisper-1, so it still works if an account lacks the newest model |
| Groq | Free tier. Whisper Large v3 |

Two settings improve accuracy with either service:
- **Language:** fixed to English by default (Hindi or auto-detect available). On short
  clips, auto-detect often guesses the wrong language, so pinning it removes a whole class
  of errors.
- **Words to get right:** a list of names, brands and jargon, passed to the transcriber as
  a hint so they are spelled correctly.

## 9. Choosing which model answers

The "Answer with" menu in the top bar has three kinds of options:

1. **Auto: Claude + GPT by task.** The app picks both the provider and the model.
2. **Claude, auto model** or **GPT, auto model.** One provider, model picked by task.
3. **A single fixed model** that answers everything: Claude Haiku 5.5, Sonnet 5.5 or Opus
   5.5, or GPT-6 Luna, GPT-6.1 Terra, GPT-6.1 Sol or GPT-6 Astra.

### Step 1: what kind of task is it?

Every question is sorted into a tier:
- **fast:** anything from live conversation, or push-to-talk. Speed matters most.
- **smart:** longer than 400 characters, or containing words like analyze, compare,
  trade-offs, strategy, step by step, calculate, estimate, debug, code, algorithm,
  root cause, pros and cons.
- **balanced:** everything else, such as normal typed questions and screenshots.

### Step 2: who answers?

With a single provider, each tier maps to that provider's model:

| Tier | Claude | GPT |
| --- | --- | --- |
| fast | Haiku 5.5 | GPT-6 Luna |
| balanced | Sonnet 5.5 | GPT-6.1 Terra |
| smart | Opus 5.5 | GPT-6.1 Sol |

In full Auto mode the routing table is:

| Task | Answered by |
| --- | --- |
| Live conversation, push to talk | GPT-6 Luna (cheapest, quick) |
| Screenshot questions | GPT-6.1 Terra (strong at visual reasoning) |
| Typed questions | Claude Sonnet 5.5 |
| Long or analytical questions | Claude Opus 5.5 |
| Any non-live question while web search is on | Claude at the same tier, because web search is Claude-only here |

### Step 3: backup

In Auto mode, if the first choice fails before any text appears (an outage, a rate limit,
a missing key), the same tier on the other provider answers instead, and the answer's tag
shows that a backup was used. If text had already started streaming, it does not switch,
to avoid mixing two answers.

### API details
- Claude: Messages API, streamed, up to 1,024 output tokens, optional web search tool
  (up to 2 searches per answer). The profile is sent as a cached system block, so repeat
  questions in a session are faster and cheaper.
- GPT: Chat Completions API, streamed, up to 4,096 output tokens, profile placed in the
  system message.
- Both support screenshots as image input.

## 10. How answers are written

Every request carries a set of standing instructions:
- Plain, simple English with short sentences, unless the active profile asks for a more
  technical level.
- **Factual questions:** the answer in one line first, then at most 3 to 5 short bullets
  with concrete facts, numbers and names.
- **Questions aimed at me** (about me, my work, my views, how I would handle something):
  written as something I can say out loud, in first person, warm and confident, told as a
  short story: the situation, what I did, the result with a number, and why it matters,
  in 4 to 7 sentences.
- **Target role tailoring:** when I name a role or paste a job description, the latest one
  becomes the active target role. Answers then pick out what that role needs, surface the
  matching skills shown by my real projects, and use the role's language. If I paste a job
  description with no question, it lists the role's key skills, matches them to my
  evidence and names the gaps I should practise.
- **Honesty rules:** it never claims a skill, responsibility, achievement or experience
  that my profile or the conversation does not support, and never invents employers,
  titles, projects, clients, dates or numbers. For a requirement my notes do not cover,
  it connects my closest real transferable experience and explains how I would approach
  the work, and it adds a short bracketed note, only for me, naming what to add to my notes.
  If I ask to practise an answer that needs experience I have not provided, it gives a
  clearly labelled hypothetical version with placeholders.
- If it is not sure of a fact about the world, it says so instead of guessing.
- No preamble, no closing remarks, no em dashes.

## 11. Profiles

Profiles make the overlay answer as me, for a specific role or situation. I pick one from
the Profile menu before a session.

How they work:
- Each profile is a folder inside `profiles/`. The folder name is what appears in the menu.
- `profiles/about-me.md` is shared by every profile: my background, career, results,
  projects, interests and real answers to common personal questions.
- On every question, the app reads `about-me.md`, then the folder's `profile.md`, then any
  other `.md` or `.txt` files in that folder in name order, and sends them as context,
  capped at 60,000 characters.
- Files are re-read on every question, so editing or dropping in a new file takes effect
  immediately without a restart. A new folder appears in the menu after a restart.

Each role profile has two sections that change how answers sound:
- **Level and language:** the depth and vocabulary for that role. For example, the same
  project is told through users and outcomes in Product Manager, through metrics, data
  grain and method in Analytics, through architecture, failure modes and cost in AI
  Engineer, and through time and money saved in Freelance.
- **How to answer:** the structure for that role, such as problem, options, trade-off and
  metric for product questions.

Current profiles: Product Manager, Analytics, AI Engineer, Freelance, Youtube, Communication.

Privacy note: whatever is in a profile is sent to Anthropic or OpenAI with every question,
so it should not contain anything confidential.

## 12. Keyboard shortcuts

All use Ctrl + Option + a key and work even when another app is in front.

| Key | Action |
| --- | --- |
| H | Hide or show the overlay |
| S | Capture the screen, then type a question or press Enter for the default |
| A | Push to talk (or start/stop listening in the listening modes) |
| C | Start or stop continuous listening |
| P | Cycle Auto, Claude, GPT |
| T | Click-through on or off |
| Q | Quit |

## 13. Settings

Saved in the settings file and editable in the Settings panel:
- Anthropic API key, OpenAI API key, optional Groq key.
- Answer provider (Auto, Claude only, GPT only) and the model for each provider.
- Speech engine, spoken language, words to get right.
- Web search for fact checks (Claude only).
- System audio in conversation modes (experimental).
- Background opacity.
- Active profile, window position and size.

## 14. Permissions

macOS asks for two permissions the first time they are needed:
- **Microphone**, for the audio modes.
- **Screen Recording**, for screen capture. After allowing it, the app must be restarted.
When started through `start.command`, the permission may need to be granted to Terminal as
well as Electron, because Terminal launches it.

## 15. Install, run and remove

- **Requirements:** a Mac (built and used on Apple Silicon), Node.js, an internet
  connection on first run, and at least one API key.
- **Start:** double-click `start.command`. First run installs Electron into the folder
  (about 300 MB, one minute or two), then the app starts in the background. Logs go to
  `/tmp/ghost-overlay.log`.
- **Remove:** double-click `uninstall.command` and type YES. It quits the app, deletes the
  settings and keys, and deletes the folder. Nothing else is installed on the system.
- **Optional:** `npm run dist` packages it as a normal `.app`.

## 16. Costs

There is no subscription. I pay the AI providers per use:
- Claude and GPT bill per token. Auto mode keeps live conversation on the cheapest model
  and saves the expensive models for hard questions.
- Transcription with OpenAI is roughly $0.27 per hour of speech. Groq has a free tier.
- A Claude or ChatGPT chat subscription does not include API access; API usage is billed
  separately on each provider's developer console.

## 17. Design decisions worth explaining

- **Keys stay in the main process.** The web page can ask for an answer but can never read
  a key.
- **No framework, no build step.** Fewer moving parts, easy to read, easy to change.
- **Streaming everywhere.** In a live setting, the first words in one second matter more
  than the full answer in five.
- **SKIP protocol in conversation mode.** Silence is the default; the model has to earn
  the right to interrupt.
- **Automatic routing with fallback.** Cheap and fast where speed matters, strong where
  quality matters, and still answers if one provider has a problem.
- **Fallbacks in transcription.** Tries the best model first and steps down if the account
  cannot use it.
- **Screenshot first, question second.** Capturing does not send anything until I confirm,
  so I control exactly what is asked.
- **Profiles as plain files.** Anyone can edit them in a text editor; the AI rereads them
  live.
- **Easy, complete removal.** One script removes every trace.

## 18. How it was tested, and known limits

Tested in a Linux test environment with a virtual display: startup, settings save,
mode switching, every routing path (Auto, single provider, pinned model, backup after a
failed provider), hotkeys, screenshot flow (custom question, default question, cancel,
double-press), profile loading for both providers, and the transcription routing with a
simulated API.

Not testable there, and checked on the Mac itself: invisibility in real screen shares,
microphone and Screen Recording permissions, and real answers from the live APIs.

Known limits:
- Invisibility depends on the capturing app and macOS version, and does not hide it from a camera.
- System audio capture is experimental.
- Each audio answer takes about 1 to 3 seconds (transcription plus the answer).
- Model names are written into the code; when providers release new models the lists in
  `main.js` and `renderer/index.html` need updating.

## 19. Ideas for next versions

- Upload documents (PDF, slides) into a profile directly from the overlay.
- A hotkey to copy the last answer.
- Show running cost per session.
- On-device transcription for offline use.
- A packaged, signed `.app` so permissions show under its own name.
