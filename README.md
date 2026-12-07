# InterviewClaudePilte

## What is this?

> **InterviewClaudePilte** is an independent, clean-room reimplementation of the
> workflow pioneered by [InterviewFury](https://interviewfury.com/) (its FuryModule
> desktop app). It does **not** contain any InterviewFury code — the original was a
> remote-loaded Electron shell, and this project rebuilds the same idea as a local,
> open app: a real-time interview assistant with editable APIs, an editable
> transcript, and a built-in remote Coach Console over LAN (PIN-protected, with
> live latency display). Reimplemented from scratch; no InterviewFury code is
> included.

InterviewClaudePilte is a desktop interview assistant: a transparent, always-on-top
overlay that listens to interview audio, transcribes it locally, and generates
answers with an AI model you configure yourself.

> **New here?** Read **[USER_GUIDE.md](./USER_GUIDE.md)** — the full how-to-use
> manual (first run, hotkeys, Coach Console step-by-step, troubleshooting).

The UI is a desktop overlay — a floating command bar, a white dashboard card,
a dark chat bar, and an answer card — not a browser page.

> Historical note: this documentation was adapted from the upstream
> **InterviewCopilot** project. Verification results quoted below (e.g. the Groq
> end-to-end check) describe the upstream baseline unless marked otherwise.

## What it does

| Action | Shortcut | Behavior |
| --- | --- | --- |
| Generate Answer | `Ctrl+Enter` | Answers the question just asked, using the live transcript as context |
| Analyse Screen | `Ctrl+Shift+Enter` | Captures the screen, then answers using what is visible plus the transcript |
| Chat with AI | `Ctrl+Alt+Enter` | Opens the chat bar (optional "Use Screen" toggle for vision models) |
| Reset Context | `Ctrl+R` | Clears transcript, screenshots, answers, and chat |
| Start / Stop Listening | `Ctrl+Shift+L` | Toggles live transcription |
| Take Screenshot | `Ctrl+H` | Manual capture; each press shows a toast confirming the shot was captured (keeps the newest 10) |
| Delete Last Screenshot | `Ctrl+Delete` | Removes the newest screenshot from context (toast confirms) |
| Force Transcribe | `Ctrl+Shift+T` | Re-transcribes the last seconds from the 30 s ring buffer (recovers a missed question) |
| Panic Hide | `Ctrl+Shift+H` | Hides the overlay, stops capture and cancels a pending auto-answer instantly |
| Show / Hide App | `Ctrl+\` | Hides the overlay completely; press again to bring it back |
| Move App | `Ctrl+←` / `Ctrl+→` | Slides the overlay horizontally — both directions, ±75% of the screen |
| Transparency | `Ctrl+[` / `Ctrl+]` | Lowers / raises overlay opacity |
| Scroll Answers | `Ctrl+Shift+↑/↓` | Scrolls the answer, then jumps to the previous/next answer at the edges |
| Quit | `Ctrl+Q` | Exits (also available from the tray menu) |

Clicking anywhere outside the app's own widgets passes the click through to the
window underneath, so the overlay never gets in the way during an interview.

## InterviewClaudePilte additions

Everything above is inherited from the original feature set. On top of it,
InterviewClaudePilte adds:

- **(a) Editable transcript** — add, edit, and delete transcript segments live.
  The transcript is treated as editable working state, not a read-only log, so
  you can fix a mis-heard word or drop a stray segment before it reaches the model.
- **(b) Custom API providers** — add, edit, and delete OpenAI-compatible
  endpoints from the dashboard (**Settings → API**). No rebuild or config-file
  editing required; changes apply to the next request.
- **(c) Coach Console** — a PIN-protected web page served over your LAN
  (e.g. `http://<your-pc-ip>:47821/`) that a friend or coach on the same Wi-Fi
  can open on a phone or a second PC. The coach can watch the live transcript
  and the streaming answers, send hints/chat messages, see the live connection
  latency (RTT), edit the transcript, and toggle auto-answer / tone / session
  controls remotely. The candidate sees the connected coaches and their RTT
  in the dashboard. The console page is plain HTML/JS (v1.0.3 fixes the page so
  it connects reliably). If a phone shows "connecting…" forever on the same
  Wi-Fi, the Coach tab shows all detected addresses, a `http://localhost:<port>/`
  self-test hint, router-isolation / mobile-data warnings, and a one-click
  **Allow through Windows Firewall** button (elevated `netsh` rule for TCP
  `47821`, private profile — a UAC prompt appears). Step-by-step instructions
  for the coach flow: [USER_GUIDE.md](./USER_GUIDE.md).
- **(d) 10-screenshot context** — `Ctrl+H` keeps the newest **10** screenshots
  for vision models (upstream kept 5); oldest are dropped past the cap, and
  `Ctrl+Delete` removes the newest. The capture toast shows `n/10`. **v1.0.4:
  all 10 screenshots are now sent to the vision model simultaneously** (not just
  the last one), enabling multi-image context for coding, debugging, and
  comparison tasks.
- **(e) Refreshed IC logo** — a gradient **IC** tile (replacing the old shield)
  in the floating command bar. It is drawn inside the overlay window, so when
  Ultra Undetectable Mode is on (default) it disappears from screen shares and
  recordings together with everything else in the window.
- **(f) Vision status indicator** — CommandBar shows a 🟢 green eye (vision ON)
  or ⚪ gray eye (vision OFF) with a screenshot count badge, so you always know
  if screen analysis is active.
- **(g) Interview scenario templates** — Settings → Instructions now offers
  six one-click templates (Coding, System Design, Line-by-Line, Modify Code,
  Architecture, Behavioral STAR) that auto-fill proven instructions for each
  interview format.
- **(h) Model capability badges** — Settings → API → Custom API: when adding a custom model,
  declare its capabilities with four checkboxes — **C** (coding/refactoring), **T** (text generation),
  **I** (image/vision/multimodal), **R** (reasoning/chain-of-thought). Badges appear on the model card
  (e.g., `C T I R`) so you instantly know what each endpoint can do. Works with any combination
  (CT, CTI, CTIR, etc.).

### v1.0.11 — all v1.0.10 fixes + 5 critical bug fixes verified in packaged build

| Addition | Why it matters |
| --- | --- |
| **Two system-audio source modes** | *Windows loopback* (automatic, no cable) **and** *Input device (VB-Cable)* for the Realtek / Intel SST laptops where loopback silently returns nothing. This was the #1 cause of "the app hears nothing". |
| **Audio monitoring to your headphones** | When Windows output is routed into `CABLE Input` you stop hearing the meeting. Monitoring replays the captured call audio to a chosen output device (never the microphone — no feedback loop). |
| **Silence watchdog** | Four seconds of digital silence while listening raises one actionable toast naming the exact setting to change, instead of leaving you waiting. |
| **16 kHz resampling fallback** | Drivers that refuse a 16 kHz `AudioContext` used to produce sped-up, unintelligible audio. The hook now resamples linearly from the device rate. |
| **Overlap-deduplicated transcription** | The transcriber remembers the words it already emitted and only pushes the new tail of each overlapping ASR window. This is what stops duplicate transcript lines and repeated answers. |
| **Keyterms glossary** | A comma-separated list of names and jargon is sent as an ASR prompt, so "Kubernetes", "Kafka" and your own name are spelled correctly. |
| **Turn-based question assembly** | Consecutive interviewer sentences are stitched into one question, backchannels ("okay", "right") are ignored, and questions older than 90 s are dropped. Auto-answer waits 1.8 s for the interviewer to pause. |
| **Anti-repetition + anti-fabrication** | A unique request marker, a "stories you already used" ledger, and explicit grounding rules that forbid inventing metrics. |
| **Encrypted API keys at rest** | Keys are stored as `enc:v1:` blobs protected by the Windows keychain (DPAPI), not plaintext in the settings JSON. |
| **Transcript copy / save** | Copy the transcript to the clipboard or save it as a `.txt` file from the Transcript tab. |
| **Panic key** | `Ctrl+Shift+H` hides everything and stops capture immediately. |
| **Never-empty toasts** | Any provider error without a message now shows readable text instead of an empty red box. |
| **App opens on all machines** | Delayed stealth until `ready-to-show`, graceful native module fallback — no more launch failures |
| **Mouse works everywhere** | `data-ui` on all 10 components, debounced IPC (16ms), 500ms init delay, high-DPI safe hit-testing |
| **Realtek/Intel SST audio works** | `isLoopback` detection, Stereo Mix guidance, better silent-audio watchdog |
| **Overlay never disappears** | `DWM_CLOAK` panic-mode only; `DWM_UNCLOAK` + `WDA_EXCLUDEFROMCAPTURE` normal |
| **Screen analysis works correctly** | OCR mandatory, "screenshot is ONLY source of truth", transcript demoted, buffer cleared |

## Configure the AI

Open the dashboard (IC logo in the command bar, or `Ctrl+\`), then the **API** tab. On first run
this tab opens automatically.

- **Custom API** — any OpenAI-compatible endpoint: base URL (for example
  `https://openrouter.ai/api/v1`, `http://localhost:11434/v1`, Groq, NVIDIA NIM,
  LM Studio, LiteLLM, vLLM, your own server), an API key, and the model name.
  Press **Add**, then **Test** to confirm.
- **Provider API Keys** — optional built-in providers (OpenAI, Anthropic, Google,
  NVIDIA). Any provider with a key appears in the model dropdown.

Nothing is sent anywhere except the endpoint you configure.

> **Free providers & models:** see [PROVIDERS.md](./PROVIDERS.md) — a list (verified
> Nov 2026, upstream InterviewCopilot baseline) of fast **free** endpoints for
> answers, vision/image upload, coding and reasoning (Gemini, Groq, NVIDIA NIM,
> OpenRouter, Cerebras), with exact Base URLs and model IDs you can paste into
> Custom API.

> **Interview answer style:** see [INSTRUCTIONS.md](./INSTRUCTIONS.md) — a
> paste-ready **Instructions** prompt for Settings → Instructions (resume
> anchoring, technical vs behavioural/HR vs non-tech handling, speakable
> plain-English answers, 1,489 chars). Applies to the very next answer.

## Transcription

You choose how speech becomes text in **Settings → API → Transcription**:

- **Local (offline)** — [whisper.cpp](https://github.com/ggerganov/whisper.cpp), no cloud, no key. This is the default.
  - The **Base** model (~142 MB) ships with the installer and works offline.
  - Larger models (small / medium / large-v3) download once into
    `%APPDATA%\interviewclaudepilte\whisper-models` the first time they are selected.
- **API (cloud)** — the last **3.5 s** of audio is POSTed every second to an
  OpenAI‑compatible `…/audio/transcriptions` endpoint (multipart WAV). Works with
  OpenAI `whisper-1`, **Groq `whisper-large-v3`** (recommended; free tier at
  console.groq.com), or any self‑hosted faster‑whisper server. The Groq setup was
  verified end‑to‑end in the upstream InterviewCopilot project (Nov 2026 — Base
  URL `https://api.groq.com/openai/v1`, Model `whisper-large-v3`); re-verify with
  **Test connection** on your own key. Keyless self-hosted servers work too — the
  `Authorization` header is only sent when a key exists.
  **Multiple saved endpoints** are supported: **Add** a named API (name,
  Base URL, key, model), **Use** to switch the active one, **Edit** / **Delete**
  as needed. **Test connection** checks the active saved API. Your flat Base
  URL / key / model from earlier versions is migrated into a saved profile on
  first launch — nothing is lost. Use this when the local models mis-hear
  technical vocabulary/accents.
  Note: NVIDIA NIM has **no** transcription endpoint (verified — HTTP 404), so
  NVIDIA keys work for answers only, not for speech.

Either way:

- Speech is transcribed from a rolling **30 s / 960 KB ring buffer** at 16 kHz;
  a 3.5 s window is submitted every second, and overlapping words are
  de-duplicated so the transcript does not repeat itself.
- Silent audio is discarded before transcription (WebRTC VAD when available,
  RMS fallback), which prevents phantom segments on quiet stretches.
- **Keyterms** (Settings → API → Transcription) bias the decoder toward your
  names and jargon — the cheapest accuracy win available.

## Audio sources

**Settings → API → Audio Sources** has two capture modes for the interviewer /
call output:

- **Windows loopback** (default) — Electron's `desktopCapturer` loopback of the
  default output. No cable, no Stereo Mix. Works on most machines.
- **Input device (VB-Cable)** — captures a real input device instead (VB-Cable
  `CABLE Output`, Stereo Mix, or a USB interface). Use this on laptops whose
  Realtek / Intel SST driver blocks loopback capture, and on Bluetooth headsets.

There is also an optional **microphone** input for your own voice, and an
**audio monitoring** toggle that replays the captured call audio to a chosen
output device (required when Windows output is routed into `CABLE Input`,
otherwise you cannot hear the meeting). The microphone is never monitored.

Device selection stores the **device id**, not the name — names change between
machines and caused `NotFoundError` in earlier builds. If nothing is routed in,
a 4-second silence watchdog explains exactly which setting to change.

The full VB-Cable walkthrough is in [USER_GUIDE.md](./USER_GUIDE.md#21-audio-setup-for-meetings-read-this-once).

## Customize answers

**Settings** tab:

- **Output Language** for AI responses.
- **Resume Context** — pick a PDF/DOCX/TXT resume; its text is added to every prompt.
- **Instructions** — up to 2000 characters, auto-saved.
- **Ultra Undetectable Mode** — hides the window from screen capture/recording.
  The cursor never changes over the overlay either (always a plain arrow — no
  hand/pointer/I-beam over invisible widgets during a screen share), and
  provider errors are sanitized so no API key can appear in the UI (v1.2.1).
  Hover hints ("Click to open dashboard", "Start listening") are in-page
  tooltips hidden by the same protection — native OS tooltips are never shown
  (v1.2.2). Pressing Answer with no audio captured shows a small neutral
  toast, not a red error card.
- **Screen vision control** (v1.2.3) — choose whether "Analyse Screen" sends
  screenshots to the model, and optionally dedicate a multimodal model to
  screenshots (Settings → Screen analysis). If your endpoint rejects images
  (e.g. vLLM without `--enable-multimodal`), the app automatically answers
  from the transcript instead of failing.

## Development

### Requirements

- Windows 10/11 (x64) — the installer is Windows-only.
- Node.js (LTS, 18+) and npm.
- ~500 MB free disk for the build; the resulting installer is ~212 MB.
- A PC that can play audio through its speakers (loopback capture), with or
  without a microphone.
- Visual Studio 2022 with "Desktop development with C++" workload (for native addons)

### Run from source

```powershell
npm install
npm run dev            # run from source (Vite renderer + electron)
npm run build          # typecheck, bundle main/preload, build renderer
npm run package        # build release/InterviewClaudePilte Setup <version>.exe (NSIS)
```

`npm run package` produces a Windows NSIS installer in `release/`
(`release/InterviewClaudePilte Setup <version>.exe`, per-user install, no admin
prompt). The build bundles `resources/whisper` (CLI + Base model) as extra
resources; nothing else is downloaded at install time. (`npx electron-builder
--win nsis` is the underlying command if you prefer calling it directly.)

### Native Addons (built separately)

```powershell
native\stealth\build_stealth.bat   # builds stealth.node into resources/native/
native\wasapi\build_wasapi.bat     # builds wasapi.node into resources/native/
```

Both addons are compiled against the **Electron 28** Node-API headers with the
standard Node **delay-load hook** (`node.exe` is a *delay* import, not a hard
one). Without that hook the addon hard-links `node.exe`, which does not exist in
Electron, and the main process dies the moment it is `require()`d.

### Model Downloads

```powershell
npm run download-models        # Tesseract OCR data (eng, osd, deu, fra, spa)
```

### Verification status (v1.0.11, Dec 2026)

- `npm run build` (typecheck + bundles) is **clean** — renderer bundle
  contains the IC logo, no shield assets, **zero native `title=` attributes**
  (all tooltips are capture-protected in-page `data-tip` — native OS/browser
  tooltips visible on screen shares).
- **Native addons built & verified loading inside Electron:** `stealth.node`
  (WDA_EXCLUDEFROMCAPTURE, click-through, opacity) and `wasapi.node`.
  Boot log shows `[Stealth] Loaded Windows native module` +
  `[Main] Stealth applied: WDA_EXCLUDEFROMCAPTURE, DWM_UNCLOAK, …`.
  `DWMWA_CLOAK` is **panic-mode only** — it hides the window from the user, it is
  not a capture-exclusion API, so `applyStealth()` always uncloaks.
- **Tesseract OCR fully bundled:** `tesseract.exe` + its DLLs + `configs/` +
  `tessconfigs/` + 5 traineddata files live in `resources/tesseract/` (≈209 MB)
  and ship via `extraResources`. Verified OCR of a rendered PNG in both dev and
  the packaged build: `Hello OCR 12345 / def solve(n): return n*2`.
- **Overlay is actually on screen.** A Win32/DWM probe reports
  `Visible=True, Cloaked=0, Alpha=255` for the full-screen window
  (`scripts\check-overlay-visibility.ps1`). Screen captures cannot confirm this —
  `WDA_EXCLUDEFROMCAPTURE` hides the overlay from every capture API by design, so
  an empty screenshot is the expected, correct result.
- **"Analyse Screen" answers the on-screen question.** End-to-end test: a verbal
  question was injected (`"Tell me about a time you had to optimise a slow
  database query."`), answered, then a two-sum coding prompt was displayed and
  `Ctrl+Shift+Enter` pressed. Log showed `[Answer] OCR chars=508`,
  `mode=screen images=1` and the reply was a correct O(n) Python solution — not a
  repeat of the verbal answer. The screenshot buffer resets to `images=1` on
  every run instead of accumulating.
- **Global shortcuts: 27/27 registered.** Boot log reports
  `[Main] global shortcuts registered: 27/27`; a synthetic `Ctrl+Q` was sent to
  both the dev and packaged builds and the app exited, proving the OS-level
  grabs fire. (An earlier duplicate `ipcMain.handle` registration threw inside
  `setupIPC()`, which aborted `app.whenReady()` before `registerShortcuts()` —
  that was the reason *no* hotkey worked.)
- **App launches on all machines** — Delayed stealth until `ready-to-show`, graceful native module fallback.
- **Mouse works everywhere** — `data-ui` on all 10 components, debounced IPC (16ms), 500ms init delay, high-DPI safe.
- **Realtek/Intel SST audio works** — `isLoopback` detection, Stereo Mix guidance, better silent-audio watchdog.
- **Overlay never disappears** — `DWM_CLOAK` panic-mode only; `DWM_UNCLOAK` + `WDA_EXCLUDEFROMCAPTURE` normal.
- **Screen analysis works correctly** — OCR mandatory, "screenshot is ONLY source of truth", transcript demoted, buffer cleared.
- **Audio capture path is reported honestly:** the renderer captures Windows
  system audio with `getDisplayMedia({ audio: { mandatory: { chromeMediaSource:
  'desktop' } } })` and streams 16 kHz PCM to main over
  `desktop-capturer-audio-chunk`. Boot log:
  `[Main] Audio capture: Windows system audio (renderer loopback)`.
- **pyannote ONNX models bundled:** `pyannote-segmentation.onnx` (5.9 MB)
  and `pyannote-embedding.onnx` (17.4 MB) in `resources/models/`
  (`[Diarizer] Loaded segmentation model` / `Loaded embedding model`).

- **v1.0.10 audio rework:** dual source modes (`loopback` | `input`),
  monitoring sink, 16 kHz resampling fallback, 4 s silence watchdog, device-id
  selection. Transcription cadence: **1 s interval / 3.5 s window / max 2
  in flight**, longest-suffix overlap de-duplication, 45 s context reset.
- **v1.0.10 answer correctness:** turn-based question assembly (backchannel
  filter, 8-segment limit, 90 s TTL), 1.8 s auto-answer debounce, in-flight
  and 45 s same-question guards, "answers already given" ledger, explicit
  anti-fabrication grounding rules.
- **v1.0.10 secrets:** API keys encrypted at rest with DPAPI (`enc:v1:<base64>`
  via `safeStorage`). In-memory settings stay plaintext; unusable keychains
  pass through instead of destroying.
- **Coach Console fixed & verified live in v1.0.3** — page loads with zero
  console errors, WebSocket Connected (readyState 1), RTT **6 ms**, hint sent
  console→overlay end-to-end.
- **Vision / Screen Analysis (v1.0.4):** All screenshots (up to 10) sent to
  vision model simultaneously — verified with multi-image endpoints
  (GPT-4o, NVIDIA Nemotron Ultra Omni). Text-only fallback works cleanly.
- **Transcription error (v1.0.4):** "No audio captured yet" shows
  `Listening: ON/OFF | Transcript segments: N` + 3-step fix checklist.
- **Interview templates (v1.0.4):** Six scenario templates in Settings →
  Instructions (Coding, System Design, Line-by-Line, Modify Code, Architecture,
  Behavioral STAR) auto-fill and persist.
- **Continuous Rolling Transcription (v1.0.8, cadence superseded in v1.0.10):**
  30 s ring buffer (960 KB) always captures; WebRTC VAD (@ricky0123/vad-web)
  replaces RMS silence gate; Force Transcribe (`Ctrl+Shift+T`) reads from 30 s
  ring buffer. v1.0.10 uses 3.5 s windows every 1 s with overlap de-duplication.
- `tools/cdp_check_screenshot_limit.cjs` passes: 10 captures stick, 11th/12th
  clipped, tray restored to empty (Ctrl+H cap = 10).
- **Full mock interview passes end-to-end** (`tools/cdp_mock_interview.cjs` +
  `tools/mock_provider.cjs`): 3 rounds × 10 questions (HR/intro, technical,
  behavioral & close) through real `ask(mode: 'chat')` pipeline — **30/30
  streamed answers**, ~3.4–4.7 s each, 0 errors, 0 empty; provider log shows
  30 × `POST /v1/chat/completions` with `stream: true`.
- Live run: Whisper ready, overlay created, Coach Console HTTP 200; wrong PIN
  rejected; coach → candidate transcript add verified end-to-end over CDP.
- Tabs (Commands / Transcript / Coach Console / Settings / API) render and
  accept clicks; Ultra Undetectable Mode on by default
  (`undetectableMode` / `invisibleOnScreenShare` → `setContentProtection`).
- **Not yet covered by automated tests:** real loopback audio transcription,
  live answers against a paid endpoint, actual invisibility inside real
  screen-sharing session — verify in your own meeting setup.
- Global hotkeys unavailable while InterviewCopilot (or any app with same
  accelerators) is running — run one at a time.

### Layout

```
src/main/       Electron main process: overlay window, IPC, shortcuts, tray,
                screenshots, answer orchestration
src/main/ai/    Provider manager (OpenAI/Anthropic/Google/NVIDIA/custom, streaming + vision)
src/main/whisper/  whisper.cpp wrapper (lazy model download, WAV wrapping, silence gate)
src/main/bridge/   LAN Coach Console hub (HTTP + WebSocket, PIN auth, RTT tracking)
src/preload/    contextBridge API (types.ts re-exports src/shared/types.ts)
src/renderer/   React + Tailwind overlay UI
src/shared/     Shared types
tools/          Verification tools (cdp_check_screenshot_limit.cjs: fires 12 synthetic captures, asserts the
                10-shot cap, restores the tray; mock_provider.cjs + cdp_mock_interview.cjs: 3-round × 10-question
                mock interview through the real ask pipeline)
```

### Settings location

`%APPDATA%\interviewclaudepilte\interview-claudepilte-settings.json`
