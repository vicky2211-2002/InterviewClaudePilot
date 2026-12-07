# InterviewClaudePilte — Engineering Guide

Version 1.0.11 · Windows 10/11 x64 · Electron + React + TypeScript

This is the technical reference for the shipped code. It explains how audio
becomes text, how text becomes an answer, what is encrypted, what is verified,
and what is still missing.

| Document | Audience | Purpose |
| --- | --- | --- |
| `README.md` | everyone | What the product is, install, features |
| `USER_GUIDE.md` | end users | Step-by-step setup and interview-day usage |
| `INSTALL_UPDATE.md` | end users | Installer, updates, uninstall, troubleshooting |
| `ENGINEERING_GUIDE.md` | developers | Architecture, invariants, verification, release |
| `CLAUDE.md` | AI coding agents | Short brief + hard constraints |
| `PROVIDERS.md` | everyone | Verified model/API endpoints |
| `COMPETITIVE_RESEARCH.md` | product | Competitor teardown + prioritised roadmap |

---

## 1. What this app is

A transparent, always-on-top Windows overlay that:

1. Captures the **interviewer's audio** (system loopback, or a routed virtual
   cable) and optionally your **microphone**.
2. Transcribes it continuously, locally (whisper.cpp) or through any
   OpenAI-compatible `/audio/transcriptions` endpoint.
3. Generates a ready-to-speak answer from a **user-supplied** AI endpoint,
   grounded in the uploaded resume and the live transcript.
4. Can read the screen through OCR (bundled Tesseract) plus an optional vision
   model ("Analyse Screen").
5. Stays out of screen shares and recordings (`WDA_EXCLUDEFROMCAPTURE`).
6. Offers a PIN-protected **Coach Console** over LAN so a second person can
   watch the transcript and push hints in real time.

There is no bundled subscription and no account. Every AI call uses a key the
user provides.

---

## 2. Tech stack

| Layer | Choice |
| --- | --- |
| Shell | Electron 28 (`executableName: SystemHost`) |
| Main process | TypeScript bundled by esbuild → `dist/main/main.js` (CJS, Node 18 target) |
| Renderer | React 18 + Vite 5 + Tailwind 3 |
| STT | whisper.cpp CLI (bundled) or OpenAI-compatible API |
| LLM SDKs | `openai`, `@anthropic-ai/sdk`, `@google/generative-ai`, raw `fetch` for custom endpoints |
| Settings | `electron-store` (JSON in `%APPDATA%\interviewclaudepilte`) |
| Documents | `pdf-parse` v1, `mammoth` (DOCX), plain text |
| Coach bridge | Node `http` + `ws`, QR via `qrcode` |
| Packaging | electron-builder → NSIS per-user installer |

---

## 3. Repository layout

```text
src/
├─ main/                     Electron main process (Node context)
│  ├─ main.ts                window, IPC, shortcuts, tray, screenshots, ask orchestration
│  ├─ paths.ts               packaged-aware resource paths
│  ├─ ai/AIProviderManager.ts       providers, model resolution, streaming, vision
│  ├─ whisper/WhisperTranscriber.ts ring buffer, micro windows, overlap dedupe, WAV, API
│  ├─ settings/SettingsManager.ts   electron-store defaults, migrations, secret encryption
│  ├─ context/ContextManager.ts     resume/JD parsing + prompt context
│  ├─ stealth/StealthManager.ts     Win32 helpers (capture exclusion, tool window)
│  └─ bridge/{server,lan,coachConsoleHtml}.ts  Coach Console over LAN
├─ preload/
│  ├─ preload.ts             contextBridge → window.electronAPI
│  └─ types.ts               re-exports ../shared/types (no duplicate copy)
├─ renderer/
│  ├─ index.html             transparent background, Inter font, CSP
│  └─ src/
│     ├─ App.tsx             overlay state machine + UI command dispatch
│     ├─ components/         CommandBar, Dashboard, CommandsTab, SettingsTab,
│     │                      ApiTab, TranscriptTab, CoachTab, AnswerView, ChatPanel, Keycap
│     ├─ hooks/useAudioCapture.ts   capture, monitoring, resampling, silence watchdog
│     └─ index.css           design tokens, markdown styles, animations
├─ shared/
│  ├─ types.ts               IPC contract + Settings shape (single source of truth)
│  └─ bridge.ts              Coach Console protocol types
└─ types/pdf-parse.d.ts      local typings for pdf-parse v1

resources/
├─ whisper/                  whisper-cli.exe + DLLs + models/ggml-base.bin (+ tiny)
├─ icon.ico / icon.png / tray-icon.png
└─ ffmpeg/                   LEGACY — not packaged, safe to delete

tools/                       CDP/mock verification scripts
dist/                        build output
release/                     electron-builder output (installer + win-unpacked)
```

---

## 4. Runtime architecture

### 4.1 Process model

- **Main** owns windows, shortcuts, settings, transcription, AI calls, the LAN
  bridge, and the answer log.
- **Renderer** owns the UI, audio capture (Web Audio), and screenshot display.
- The renderer streams raw PCM to main over `audio-chunk`; main returns
  transcript segments over `transcript-update`, streamed answer deltas over
  `ai-response-chunk`, and UI intents over `ui-command`.
- Answers are created in main first (`answer-start`), so auto-answers and
  coach-triggered answers appear in the overlay even though the renderer did not
  start the request.

### 4.2 Window, click-through, stealth

- `BrowserWindow({ transparent, frame: false, alwaysOnTop, skipTaskbar, show: false })`
  sized to the primary work area; `showInactive()` so it never steals focus.
- `setIgnoreMouseEvents(true, { forward: true })` by default; the renderer
  hit-tests `[data-ui]` on `mousemove` and toggles ignore when over a widget.
- `setContentProtection(true)` applies `WDA_EXCLUDEFROMCAPTURE`, so the overlay is
  absent from screen shares and recordings.
- Cursor shape is forced to a plain arrow (no hand/I-beam over invisible widgets).
- Task-manager hiding uses a generic `AppUserModelId` (`Windows.System.Host`) when
  the setting is on.
- **Panic key `Ctrl+Shift+H`** hides the overlay, stops capture, and cancels any
  pending auto-answer.

### 4.3 Audio capture (v1.0.10)

Two capture modes, both implemented in `useAudioCapture.ts`:

| Mode | How | When to use |
| --- | --- | --- |
| `loopback` (default) | Electron `desktopCapturer` loopback of the default render endpoint | Most machines — no cable |
| `input` | `getUserMedia` on a real input device (VB-Cable "CABLE Output", Stereo Mix, USB) | Realtek / Intel SST laptops where loopback returns silence, Bluetooth headsets |

Flow:

```text
system source (loopback or input) ─┐
                                   ├─ GainNode(0.7) ─ ScriptProcessor ─ IPC 'audio-chunk'
microphone (optional) ─────────────┘                          │
                                                              └─ RMS → level meter
                                                                 + 4 s silence watchdog

system source ── hidden <audio> element ── setSinkId(output)   (monitoring, optional)
```

Key properties:

- **16 kHz mono s16le** is the contract. The browser may refuse `sampleRate:16000`;
  in that case the hook captures at the device rate and linearly resamples to
  16 kHz, so the transcript never plays back sped-up.
- **Monitoring**: when Windows output is routed to `CABLE Input`, the user stops
  hearing the call. Enabling *Play captured call audio to my headphones* replays
  the system stream to a chosen output device. The microphone is never monitored
  (feedback).
- **No audio track** from the screen source is treated as a loud failure, not a
  silent one, with an actionable VB-Cable message.
- **Silence watchdog**: 4 s of digital silence while listening raises a one-time
  toast explaining the VB-Cable route instead of leaving the user waiting.
- **Device ids**, not names, are stored (`AudioDevice.deviceId`); using a name
  caused `NotFoundError` and killed capture in earlier builds.
- **Enumeration** briefly requests mic permission so Windows exposes friendly
  device labels, then stops the probe tracks.

Virtual-cable routing (documented in `USER_GUIDE.md`):

```text
Windows output ──▶ CABLE Input ──▶ [VB-Cable] ──▶ CABLE Output ──▶ app (input mode)
                                   │
                                   └─▶ monitoring element ──▶ your headphones
Meeting app speaker = CABLE Input · meeting app mic = your real mic
```

### 4.4 Transcription pipeline

`WhisperTranscriber` keeps a **30 s / 960 KB ring buffer** of 16 kHz PCM and
transcribes overlapping windows continuously:

- a window is submitted every **1 s**, covering the last **3.5 s**;
- at most **2** requests are in flight;
- silence is rejected before any request (WebRTC VAD when available, RMS
  fallback);
- known Whisper fillers ("thank you", "music", bracketed noise) are dropped.

**Overlap de-duplication.** Streaming ASR re-transcribes the same words in every
overlapping window. The transcriber remembers the words it has already emitted
and finds the longest suffix of the committed transcript that matches the prefix
of the new window; only the remainder is emitted. After a 45 s pause the context
is reset. This is what prevents the AI from seeing the same question dozens of
times (and answering repeatedly).

**Keyterms.** `transcriptionKeyterms` (comma-separated names/jargon) is sent as a
glossary prompt: `prompt` for the API, `--prompt` for whisper.cpp. This is the
cheapest accuracy win for Indian English, product names, and tech stacks.

**Providers.**

- `local`: `whisper-cli.exe` from `resources/whisper`, models downloaded once into
  `%APPDATA%\interviewclaudepilte\whisper-models`.
- `api`: multipart WAV to `{baseUrl}/audio/transcriptions`. The `Authorization`
  header is only sent when a key exists, so self-hosted whisper servers work
  keyless. Multiple named endpoints can be saved and switched.

### 4.5 Question assembly and auto-answer

Streaming ASR emits fragments. Answering the last fragment alone truncates the
question, so main assembles a question from **consecutive interviewer segments**:

1. Walk backwards from the newest segment while the speaker stays `interviewer`.
2. Skip backchannels ("okay", "right", "mm-hmm", "got it", "thanks").
3. Stop at a non-interviewer segment, 8 segments, or a sentence ending in `?`.
4. Reject anything older than **90 s** (TTL) so a stale question is never answered.

Auto-answer is then **debounced by 1.8 s**: every new interviewer fragment resets
the timer, so the answer fires only after the interviewer pauses, and it uses the
fully assembled question. An in-flight guard plus a 45 s same-question guard
prevents duplicate and parallel answers. Only segments after the last answered
index are considered, so the next question cannot drag the previous one along.

When only system audio is captured (`microphoneEnabled === false`), every segment
is labelled `interviewer` — meeting mode. With the mic enabled, question-word
heuristics are used.

### 4.6 Model resolution (AI)

- `selectedModel` looks like `openai:gpt-4o` or `custom:<model>`.
- Custom models carry their own `baseUrl`, `apiKey`, and capability flags
  (C / T / I / R).
- `resolveProvider` picks the SDK adapter; unknown prefixes fall back to the
  OpenAI-compatible adapter.
- Vision requests use `visionModel` when set, otherwise `selectedModel`. If the
  endpoint rejects images (`--enable-multimodal` missing), the request is retried
  text-only with a neutral toast.
- If the saved model no longer exists, startup picks the first available model.

### 4.7 Ask pipeline

`handleAsk(request)` in `main.ts`:

1. Pre-flight: model configured, vision enabled, screenshots present.
2. Build the prompt (see below).
3. Push an `answer-start` UI command + a streaming `PublicAnswer` skeleton for
   the LAN hub.
4. Stream deltas from the provider (`ai-response-chunk`), with a 120 s watchdog.
5. Finalise: store the answer text, broadcast `answer_end`, remember the answer.

Prompt structure (answer mode):

```text
A question was just asked in a live interview…
[REQ:<id>|<timestamp>|Q#<n>]        ← unique marker, defeats prompt caching
CANDIDATE RESUME SUMMARY: …         ← resumé facts only
ANSWERS YOU ALREADY GAVE …          ← last 3 answers, to prevent recycling stories
Conversation so far: …
GROUNDING RULES: never invent numbers, percentages, years, team sizes,
company names or metrics. Only cite facts in the resume or transcript.
Answer directly as the candidate…
Tone: professional | technical | confident | humble
```

The unique `[REQ:…|Q#n]` marker, the "already gave" ledger, and the grounding
rules are the three anti-repetition / anti-fabrication controls.

### 4.7.1 Screen mode (`mode: 'screen'`)

Screen mode has different invariants because the question is on the display,
not in the transcript:

```text
The attached screenshot is the ONLY source of truth. …
[REQ:<id>|<timestamp>|Q#<n>]
PRIORITY RULES — follow them exactly:
  1. Answer what is ON THE SCREENSHOT …
  3. Do NOT answer an earlier spoken question and do NOT repeat a previous answer …
TEXT EXTRACTED FROM THE SCREENSHOT (OCR — this is literally what the candidate
is looking at):
"""
<tesseract output>
"""
BACKGROUND ONLY — spoken transcript, do NOT answer these:
<recent transcript>
```

Three rules keep this honest:

1. **OCR is mandatory.** The newest screenshot is run through the bundled
   Tesseract (`screenReader.ocrImage`) and the text is inserted verbatim
   (capped at 6000 chars). A vision model that silently ignores the image can
   therefore never produce a transcript-only answer — the code is in the prompt
   as text.
2. **The transcript is demoted.** It is labelled `BACKGROUND ONLY … do NOT
   answer these`. The old prompt said "answer the question shown *or asked*",
   which is why a screenshot taken after a verbal question replayed the verbal
   answer.
3. **The buffer is consumed.** After a successful screen answer the screenshot
   buffer is cleared, so `[Answer] mode=screen … images=1` stays `1` instead of
   growing `2, 3, 4…` and dragging old questions into the next request.

Every answer logs `[Answer] mode=… images=… imageKB=… promptChars=…`, plus a
`[Answer] WARNING: response is identical to the previous answer` line when the
model recycles text — that warning is what surfaces a regression here.

### 4.8 Settings and secret storage

`SettingsManager` (electron-store) holds every setting, including the new
`audioSourceMode`, `systemInputDeviceId`, `monitorAudioEnabled`,
`monitorOutputDeviceId`, and `transcriptionKeyterms`.

**API keys are encrypted at rest** with Electron `safeStorage`
(DPAPI on Windows → `enc:v1:<base64>`), for:

- `openaiApiKey`, `anthropicApiKey`, `googleApiKey`, `nvidiaApiKey`,
  `customApiKey`, `transcriptionApiKey`
- `customModels[].apiKey`
- `transcriptionProfiles[].apiKey`

In-memory settings stay plaintext; only the on-disk JSON is encrypted. If the OS
keychain is unavailable (or the store came from another machine), values pass
through unchanged instead of being lost.

`settingsVersion` migrations: v2 moves a legacy `large-v3` default to the bundled
`base` model; v3 seeds a named transcription profile from the old flat fields.

### 4.9 Shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+Shift+L` | Start / stop listening |
| `Ctrl+Enter` | Answer from transcript |
| `Ctrl+Shift+Enter` | Analyse screen |
| `Ctrl+Alt+Enter` | Chat bar |
| `Ctrl+H` / `Ctrl+Delete` | Capture / delete screenshot (max 10) |
| `Ctrl+R` | Reset context |
| `Ctrl+\` | Show / hide overlay |
| `Ctrl+Shift+H` | **Panic** — hide + stop capture |
| `Ctrl+←/→`, `Ctrl+[/]` | Move / opacity |
| `Ctrl+Shift+↑/↓` | Scroll, then previous/next answer |
| `Ctrl+Q` | Quit |

Registration failures are reported once at startup (another app may own the
chord). `Ctrl+Shift+H` is deliberately rare to avoid meeting-app collisions.

---

## 5. Invariants — do not break these

1. `src/shared/types.ts` is the single source of truth. `src/preload/types.ts`
   only re-exports it; never reintroduce a copy.
2. Audio is **16 kHz mono s16le** at the IPC boundary. Any new capture path must
   resample before sending.
3. `audio-chunk` is ignored unless `isListening` is true.
4. Never echo the microphone to the speakers (feedback); monitoring is
   system-audio only.
5. Never put an API key in a toast, log, or bridge message — `sanitizeProviderMessage`
   must wrap provider errors.
6. The transcript is capped at 200 segments; the answer log at 200; screenshots
   at 10.
7. `answer-start` must be sent before streaming so overlay cards exist for
   non-UI-originated answers.
8. Secrets are encrypted only at persist time; keep `this.settings` plaintext.
9. The overlay must stay click-through except over `[data-ui]` elements.
10. Do not add FFmpeg back for audio.

---

## 6. Change playbook

```powershell
npm run typecheck     # tsc across main/preload/renderer
npm run build         # esbuild main+preload, vite renderer
npm run package       # NSIS installer in release/
```

Release checklist:

1. Bump `version` in `package.json`.
2. `npm run build` — must be clean.
3. `npm run package`.
4. Smoke test the packaged `release/win-unpacked/SystemHost.exe`:
   - start listening on a machine with sound;
   - play speech, confirm transcript;
   - press Answer, confirm streaming;
   - toggle monitoring and confirm audio reaches the chosen output;
   - panic key hides everything.
5. Update docs (`README`, `USER_GUIDE`, `INSTALL_UPDATE`, this file, `CLAUDE`).
6. Commit, push, tag `v<version>`, upload the installer to the GitHub release.

---

## 7. Verification toolkit

Offline checks that do not require keys:

```powershell
npm run typecheck
npm run build
node tools/cdp_check_screenshot_limit.cjs 9228   # 10-screenshot cap
node tools/mock_provider.cjs 8787                # fake streaming endpoint
node tools/cdp_mock_interview.cjs 9228           # 30-question mock interview
```

Manual audio checks (the part automation cannot cover):

1. Play a YouTube interview while listening — transcript must appear within ~2 s.
2. Watch the level meter: silence means the wrong endpoint (switch source mode).
3. Switch Windows output to `CABLE Input`, enable monitoring, confirm you hear it.
4. Unplug the audio device mid-session — capture must fail loudly, not silently.
5. Speak through the mic with the system source disabled — confirm mic-only works.

---

## 8. Packaging and release

- electron-builder `nsis`, per-user, `asInvoker`, executable renamed to
  `SystemHost.exe`.
- `extraResources` bundle `resources/whisper` (CLI + DLLs + `ggml-base.bin`) and
  the icons.
- Installer output: `release/InterviewClaudePilte Setup <version>.exe`.
- Release assets must be uploaded with a non-space-safe name; GitHub converts
  spaces to dots.

---

## 9. Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Ctrl+Shift+L turns off immediately | capture threw: no loopback audio track / mic `NotFoundError` | read the toast; switch **System audio source** to *Input device (VB-Cable)* and pick `CABLE Output`; re-pick the microphone |
| Listening but no transcript | silent endpoint, muted system, or transcription API unconfigured | play audio, unmute, configure **Settings → API → Transcription**, press **Test connection** |
| You cannot hear the meeting | Windows output routed to `CABLE Input` | enable **Play captured call audio to my headphones** and choose your real output |
| Repeated answers | old build without overlap dedupe | upgrade to 1.0.10+; confirm one answer per question |
| Answers invent numbers | model ignoring grounding rules | keep the resume uploaded; the prompt forbids unsourced metrics |
| `NotFoundError` on start | stale device id from another machine | re-select the device in Audio Sources (ids are per-machine) |
| Coach Console unreachable from phone | Windows Firewall / AP isolation | use **Allow firewall**, same Wi-Fi, disable AP isolation |
| Installer flags `SystemHost.exe` | unsigned binary with a generic name | expected; code signing is not configured |

---

## 🛠️ Debug It Yourself with OpenCode (Best Way)

**Don't guess — let OpenCode diagnose and fix it:**

```powershell
# 1. Install OpenCode
winget install OpenCode.OpenCode
# or https://opencode.ai

# 2. Open project
cd C:\Users\Shivani Babar\interviewclaudepilte
opencode

# 3. Ask OpenCode to diagnose & fix:
# "Run SystemHost.exe and show me why it won't start on Mi laptop"
# "Audio not captured on ASUS ROG Realtek. Fix useAudioCapture.ts and AudioCaptureManager.ts"
# "Mouse clicks pass through overlay. Fix click-through logic in App.tsx"
# "Overlay disappears. Check StealthManager.applyStealth and DWM_CLOAK logic"
```

**What OpenCode does automatically:**
- Runs `SystemHost.exe` and captures **real stdout/stderr** (not browser console)
- Searches entire codebase for root cause (native modules, audio hooks, click-through, stealth)
- Applies fixes directly to source files
- Runs `npm run build && npm run package` and verifies in packaged build
- No manual log copy-paste needed

---

## 10. Known limitations and roadmap

Shipped in 1.0.10: dual audio source modes, monitoring, silence watchdog, 16 kHz
resampling, overlap-deduplicated transcription, keyterms, turn-based question
assembly, anti-fabrication prompts, used-answer ledger, encrypted secrets,
transcript export, panic key, and a never-empty toast.
**Native addons built & verified loading inside Electron:** `stealth.node`
(WDA_EXCLUDEFROMCAPTURE, click-through, opacity) and `wasapi.node` in
`resources/native/`. Both are linked against Electron 28's Node-API headers with
the Node delay-load hook — without it the addon hard-links `node.exe` and kills
the Electron main process on `require()`.
**`DWMWA_CLOAK` is panic-only.** Cloaking hides a window from the *user*, it is
not a capture-exclusion API. `applyStealth()` therefore explicitly uncloaks at
every apply (`DWM_UNCLOAK` in the boot log) and only `panicMode()` may cloak.
Applying cloak during normal operation made the overlay invisible on screen
while `IsWindowVisible()` still reported `true`.
**Tesseract OCR is bundled and working:** `tesseract.exe` + DLLs + `configs/` +
5 traineddata files in `resources/tesseract/` (shipped via `extraResources`);
`[Main] Screen reader: Tesseract OCR ready` at boot.
**pyannote ONNX models bundled:** `pyannote-segmentation.onnx` (5.9 MB)
and `pyannote-embedding.onnx` (17.4 MB) in `resources/models/`.

Boot-time diagnostics to check after any change (each printed once at startup):

```
[Main] Audio capture: Windows system audio (renderer loopback)
[Diarizer] Loaded segmentation model / Loaded embedding model
[Main] Screen reader: Tesseract OCR ready
[Stealth] Loaded Windows native module from: …\resources\native\stealth.node
[Main] Native stealth modules: loaded
[Main] global shortcuts registered: 27/27
[Main] renderer loaded
[Main] Stealth applied: WDA_EXCLUDEFROMCAPTURE, DWM_UNCLOAK, …
```

`global shortcuts registered: N/27` with `N < 27` means another application has
claimed an accelerator; the overlay shows a toast listing the conflicts.

Every overlay hide is logged with its cause — `[Main] overlay hidden — <reason>`
plus a stack, and `[Main] toggleVisibility(<source>)` names the hotkey/tray path.
If the overlay disappears unexpectedly, grep the log for `overlay hidden` instead
of guessing. `scripts\check-overlay-visibility.ps1` prints the live Win32/DWM
state (`Visible`, `Cloaked`, `Alpha`) — screen captures cannot be used for this
because `WDA_EXCLUDEFROMCAPTURE` hides the window from every capture API.

Not yet implemented (ranked in `COMPETITIVE_RESEARCH.md`):

- AEC3 using loopback as the far-end reference (echo/misattribution).
- A numbers validator that rejects unsourced figures after generation.
- Speculative generation on interim transcripts (latency).
- Process-scoped loopback to exclude notifications and your own TTS.
- Local STT fallback beyond whisper.cpp (Vulkan / Parakeet).
- 2FA / session encryption beyond API-key DPAPI.
- Automated end-to-end audio tests (current suite is offline + manual).

---

## 11. Competitive reference

`COMPETITIVE_RESEARCH.md` contains a full InterviewFury teardown, 2026 table
stakes, 15 ranked user pain points with root causes, and the prioritised fix
list this guide's roadmap is derived from.
