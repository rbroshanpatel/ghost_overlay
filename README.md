# Ghost Overlay

A transparent AI assistant for macOS that sits on your screen but stays invisible in screen shares and recordings.

![Ghost Overlay demo](docs/demo.gif)

## Why I built this

I present on YouTube and in meetings, and I wanted live fact-checks and AI help while talking, without my audience seeing it. Ghost Overlay listens, looks at your screen when you ask, and answers in a small window that only you can see.

## Features

- **Five modes:** Text, Audio (push-to-talk), Conversation (always listening), Screen, and Screen + Audio
- **Invisible in screen shares:** hidden from Zoom, Meet, Teams and screen recordings
- **Claude, GPT or Auto:** Auto picks the best model for each question
- **Profiles:** answers shaped by your own notes, role and preferred style
- **Hotkeys:** control everything without touching the mouse
- **Click-through:** clicks pass through the overlay to the app behind it

## Requirements

- macOS [version you tested on, e.g. macOS 15 Sequoia] on [Apple Silicon / Intel]
- [Node.js](https://nodejs.org) (LTS version)
- At least one API key: OpenAI, Anthropic or Groq (see below)

## Getting started

1. **Download the project.** Click the green **Code** button above, then **Download ZIP**, and unzip it. Or clone it:
```
   git clone https://github.com/rbroshanpatel/ghost_overlay.git
```
2. **Install dependencies.** Open Terminal in the project folder and run:
```
   npm install
```
3. **Launch it.** Double-click `start.command`. If macOS blocks it, right-click the file and choose **Open**, or run `npm start` in Terminal.
4. **Add your API keys.** Open **Settings** in the overlay, paste your keys and press **Save**.
   - **OpenAI key (recommended):** the most accurate speech-to-text for the audio modes, and powers GPT answers.
   - **Anthropic key (optional):** adds Claude models.
   - **Groq key (free alternative for speech):** get one at console.groq.com (starts with `gsk_`). Choose it under "Transcribe speech with".
   
   Tip: set the language you speak and add names or jargon under "Words to get right" to improve transcription.
5. **Set up your profiles.** See the next section.
6. **Test the invisibility.** Before relying on it, share your screen in the app you actually use (Zoom, Meet, Teams) and record a short clip in OBS or QuickTime. Check that the overlay doesn't appear. Behaviour can differ by app and macOS version.

## Profiles

The **Profile** menu (right of the mode buttons) makes the overlay answer using your own notes and persona. Personal profile files are not included in this repo, so create your own inside the `profiles` folder:

```
profiles/
├── about-me.md          shared by every profile
├── Product Manager/
│   └── profile.md
├── Communication/
│   └── profile.md
└── Youtube/
    └── profile.md
```

- **about-me.md (recommended):** background about you, like what you do, your projects, your skills and how you like answers written. Every profile uses it.
- **profile.md:** one per folder. Describe the role, tone, level of detail and what to fact-check for that persona.
- You can drop extra `.md` or `.txt` files into a profile folder as more context. See `profiles/README.md` for details.

The more context you give, the more personal and accurate the answers get.

## Hotkeys

All hotkeys use **Ctrl + Option + key**.

| Key | Action |
|-----|--------|
| H | Hide / show the overlay |
| S | Capture the screen, then type a question or press Enter for the default |
| A | Push-to-talk: press, speak, press again |
| C | Start / stop continuous listening |
| P | Cycle Auto / Claude / GPT |
| T | Click-through on / off |
| Q | Quit |

## Modes

- **Text:** type and press Enter.
- **Audio:** press Talk, speak, press again. Your speech is transcribed and answered.
- **Conversation:** listens continuously and replies only when it hears a question or a claim worth checking. Turn on "system audio" in Settings to also hear other people on a call (experimental; without it, use speakers instead of headphones).
- **Screen:** captures your screen and waits. Type a question and press Enter, or press Enter with an empty box to ask the default. Esc discards the screenshot.
- **Screen + Audio:** continuous listening, with a fresh screenshot for every reply.

## Claude, GPT or Auto

The **Answer with** menu in the top bar picks who answers: Auto, Claude only, GPT only, or one specific model for everything. Every answer shows which model wrote it.

**Auto** picks the provider and model for each question:

| Task | Answered by |
|------|-------------|
| Conversation replies, push-to-talk | GPT-6 Luna |
| Screenshots | GPT-6.1 Terra |
| Typed questions | Claude Sonnet 5.5 |
| Long (400+ characters) or analytical questions | Claude Opus 5.5 |
| Anything except live speech, with web search on | Claude (same tier) |

If the first choice fails or its key is missing, the same tier on the other provider answers instead. "Analytical" means words like analyze, compare, trade-offs, step by step, calculate, debug or code. You can edit the routing in `AUTO_ROUTE` in `main.js`.

## Permissions

macOS will ask for:
- **Microphone:** the first time you use an audio mode.
- **Screen Recording:** the first time you capture the screen. After allowing it, quit and restart the app.

When started with `start.command`, these permissions appear under the name "Electron".

## Privacy and where data is stored

- **The app** lives only in this folder.
- **Settings and API keys** are saved in `~/Library/Application Support/ghost-overlay/config.json`, readable only by your user account and stored as plain text. They are never inside the project folder, so they never get pushed to GitHub.
- **What gets sent out:** your typed questions, transcribed audio and screenshots are sent to the AI provider you use (OpenAI, Anthropic or Groq) to generate answers. Nothing is sent anywhere else.

## Responsible use

Ghost Overlay is built for presenting, content creation and personal productivity. Please don't use it where hidden assistance breaks the rules, such as job interviews, exams or proctored tests.

## Uninstall

Double-click `uninstall.command` and type YES. It quits the app and deletes the saved settings and keys.

> ⚠️ **It also deletes this entire project folder, including your profile files.** Back up your `profiles` folder first if you want to keep it.

Nothing else is installed on your Mac.

## How it works

- Built with **Electron** (JavaScript, HTML, CSS)
- Screen-share invisibility uses Electron's `setContentProtection`, which asks macOS to exclude the window from screen capture
- `main.js` handles the window, hotkeys, screen capture and the Auto model router
- `renderer/` holds the overlay interface

## Roadmap

- [ ] Packaged `.app` build so no Terminal is needed
- [ ] More reliable system audio capture
- [Add anything else you're planning]

## License

This project is licensed under the MIT License. You are free to use, copy, modify and share it, as long as you keep the original copyright notice. See the [LICENSE](LICENSE) file for full details.