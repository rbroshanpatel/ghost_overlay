# Ghost Overlay

A transparent AI window for macOS that you can see but that stays out of screen
shares and recordings. Five modes: Text, Audio, Conversation, Screen, Screen + Audio.

## Setup before you run it

### 1. Add your API keys
Open Settings in the overlay and paste your keys there.

- **OpenAI key (required):** used for audio transcription, so the Audio, Conversation and Screen + Audio modes need it to work properly.
- **Anthropic key (optional):** add it if you also want to use Claude models.

Your keys are saved in the app's settings on your Mac, not inside this project folder, so they never get pushed to GitHub.

### 2. Add your own profiles
Personal profile files are not included in this repo. Create your own inside the `profiles` folder, one folder per persona, each with a `profile.md` file:

```
profiles/
├── about-me.md
├── Product Manager/
│   └── profile.md
├── Communication/
│   └── profile.md
└── Youtube/
    └── profile.md
```

In each `profile.md`, describe how the AI should help you in that mode: your role, the tone you want, what to focus on, and what to fact-check.

### 3. Add an about-me.md (recommended)
Create `profiles/about-me.md` with some background about yourself: what you do, your projects, your skills and how you like answers written. The more context you give, the better and more personal the answers get.


## Start

1. Double-click `start.command`. The first run installs Electron (1-2 minutes).
   If macOS blocks it, right-click the file and choose Open, or run in Terminal:
   `cd ~/Documents/ghost-overlay && npm install && npm start`
2. In Settings, paste an Anthropic API key, an OpenAI API key, or both, and press Save.
3. Audio modes need speech-to-text: the OpenAI key (most accurate, paid) or a free Groq key
   (`gsk_...` from console.groq.com). Pick which one to use under "Transcribe speech with".
   Setting the language you speak and listing names or jargon under "Words to get right"
   improves accuracy with either.

Needs Node.js (LTS) from https://nodejs.org.

## Test the invisibility first

Before relying on it, share your screen in the app you actually use (Zoom, Meet,
Teams) and record a short clip in OBS or QuickTime. Check the overlay is absent
from the recording. Behaviour can differ by app and macOS version.

## Hotkeys (Ctrl + Option + key)

| Key | Action |
| --- | --- |
| H | Hide / show the overlay |
| S | Capture the screen, then type a question or press Enter for the default |
| A | Push-to-talk: press, speak, press again |
| C | Start / stop continuous listening |
| P | Cycle Auto / Claude / GPT |
| T | Click-through on / off (clicks pass to the app behind) |
| Q | Quit |

## Modes

- **Text**: type, Enter to send.
- **Audio**: press Talk, speak, press again. Your speech is transcribed and answered.
- **Conversation**: listens continuously. Replies only when it hears a question or a
  claim worth checking. Turn on "system audio" in Settings to also hear other people
  on a call (experimental; without it, use speakers instead of headphones).
- **Screen**: captures your screen and waits. Type your own question and press Enter, or press
  Enter (or the hotkey again) with an empty box to ask the default. Esc discards the screenshot.
- **Screen + Audio**: continuous listening, with a fresh screenshot on every reply.

## Claude, GPT or Auto

The "Answer with" menu in the top bar picks who answers: Auto, Claude or GPT with the model
chosen by task, or any single model to answer everything. Ctrl+Opt+P cycles Auto / Claude / GPT.
Each answer shows the model that wrote it.

**Auto** picks the provider and model per question:

| Task | Answered by |
| --- | --- |
| Conversation replies, push-to-talk | GPT-6 Luna |
| Screenshots | GPT-6.1 Terra |
| Typed questions | Claude Sonnet 5.5 |
| Long (400+ characters) or analytical questions | Claude Opus 5.5 |
| Anything except live speech, when web search is on | Claude (same tier) |

If the first choice fails before any text appears, or its key is missing, the same tier on the
other provider answers instead. "Analytical" means words like analyze, compare, trade-offs,
step by step, calculate, debug or code. The table is `AUTO_ROUTE` in `main.js`.

**Claude only / GPT only** use that provider for everything, with the model menu in Settings
(Auto there picks fast / balanced / strong by the same task rules).

## Profiles

The Profile menu (right of the mode buttons) makes the overlay answer with your own notes
and persona. `profiles/about-me.md` is shared by every profile; each folder in `profiles/`
adds its own role, level and answer style. Edit them or drop more `.md` / `.txt` files in;
see `profiles/README.md`.

## Permissions macOS will ask for

- Microphone: first time you use an audio mode.
- Screen Recording: first time you capture. After allowing it, quit and restart.

When started with `start.command`, these appear under the name "Electron".

## Where things are stored

- The app: this folder only.
- Settings and API keys: `~/Library/Application Support/ghost-overlay/config.json`
  (readable only by your user account, stored as plain text).

## Download and run

1. Click the green **Code** button above, then **Download ZIP**, and unzip it. Or clone it:
   `git clone https://github.com/rbroshanpatel/ghost_overlay.git`
2. Install [Node.js](https://nodejs.org) if you don't have it.
3. Open Terminal in the project folder and run `npm install`.
4. Double-click `start.command` to launch the overlay.
5. Add your API keys in Settings and set up your profiles (see below).

## Remove

Double-click `uninstall.command` and type YES. It quits the app, deletes the saved
settings and keys, and deletes this folder. Nothing else is installed on your Mac.

## License

This project is licensed under the MIT License. You are free to use, copy, modify and share it, as long as you keep the original copyright notice. See the [LICENSE](LICENSE) file for full details.
