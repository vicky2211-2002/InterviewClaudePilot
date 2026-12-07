# InterviewClaudePilte — User Guide

How the software works, how to set it up, and what to do on interview day.
Windows 10/11 x64 · version 1.0.11 · **Native addons & pyannote models ready · All v1.0.10 fixes + 5 critical bug fixes**

---

## 1. What it does

InterviewClaudePilte sits invisibly on top of your screen. It:

1. **Hears the interviewer** — captures your meeting's audio output (Teams, Zoom,
   Meet, Webex, a phone call on speaker), transcribes it live, and shows the
   transcript.
2. **Answers for you** — generates a ready-to-speak answer from your resume and
   the live conversation, or on demand with a hotkey.
3. **Reads the screen** — "Analyse Screen" reads the screenshot (OCR text plus the
   image itself) and answers the question that is *on screen*, so a coding test
   is solved from the code you are looking at, not from the last thing that was
   said out loud.
4. **Stays hidden** — invisible to screen shares and recordings by default.

Nothing is pre-bundled: you connect your own AI endpoint and, optionally, your
own cloud transcription endpoint.

---

## 2. First run (about 5 minutes)

1. **Install** the Windows installer from the GitHub release. It is per-user, so
   no admin rights are needed.
2. On first launch the **API** tab opens automatically.
3. **Connect an AI model** — either:
   - **Custom API** (recommended): any OpenAI-compatible endpoint. Enter Base URL
     (for example `https://integrate.api.nvidia.com/v1`,
     `https://api.groq.com/openai/v1`, or `http://localhost:11434/v1` for Ollama),
     the API key, and the model name, then **Add** and **Test**.
   - or a provider key under **Provider API Keys** (OpenAI / Anthropic / Google /
     NVIDIA).
4. **Choose transcription** in **Settings → API → Transcription**:
   - **Local (offline)** is the default. It uses whisper.cpp with the bundled
     Base model — no cloud and no key. Larger models download on first use.
   - **API (cloud)** is more accurate for accents and technical vocabulary. Add a
     saved API (name, Base URL, key, model), press **Use**, then **Test
     connection**. Groq `whisper-large-v3` is a good free-tier choice:
     Base URL `https://api.groq.com/openai/v1`.
5. **Add keyterms (recommended)** — a comma-separated list of names and jargon
   ("Kubernetes, Kafka, PostgreSQL, your name, gen AI"). Whisper is biased toward
   these spellings. This is the cheapest accuracy improvement available.
6. **Upload your resume** in **Settings → Resume** (PDF, DOCX or TXT). Every
   answer is anchored to it.
7. **Add instructions** — paste the ready-made block from
   [INSTRUCTIONS.md](./INSTRUCTIONS.md) into **Settings → Instructions**.
8. **Smoke test** — press `Ctrl+Shift+L`, play a spoken question, and watch the
   transcript appear. Press `Ctrl+Enter` for an answer.

### 2.1 Audio setup for meetings (read this once)

The app needs to hear **what your meeting plays**. There are two ways.

**Option A — Windows loopback (default, no cable).**
Leave **Settings → API → Audio Sources → System audio source** on
*Windows loopback*. Works on most machines.

**Option B — VB-Cable (works on laptops where loopback is blocked).**
Many gaming and business laptops (ASUS ROG, Dell XPS, Lenovo Legion, anything
with Realtek or Intel SST audio) block loopback capture: you hear the meeting but
the app records silence. Use a virtual cable:

1. Install VB-Cable from <https://vb-audio.com/Cable/> (`VB-CABLE_Driver_Pack43.zip`),
   then restart Windows.
2. **Windows Sound settings**
   - Output = `CABLE Input (VB-Audio Virtual Cable)`
   - Input = `CABLE Output (VB-Audio Virtual Cable)`
3. **Meeting app** (Teams / Zoom / Meet)
   - Speaker = `CABLE Input`
   - Microphone = your real microphone
4. **This app → Settings → API → Audio Sources**
   - System audio source = **Input device (VB-Cable)**
   - Device = **CABLE Output**
5. **Tick "Play captured call audio to my headphones"** and choose your real
   headphones/speakers. Without this you will not hear the meeting, because
   Windows is sending the sound into the cable.

```text
Windows output -> CABLE Input -> [VB-Cable] -> CABLE Output -> app (transcription)
                                          \-> monitoring -> your headphones
```

**Stereo Mix** is an alternative if your sound driver exposes it: enable it in
Windows Recording devices and pick it as the input device.

If nothing is routed in, the app tells you: after 4 seconds of digital silence a
toast explains exactly which setting to change. It no longer pretends to listen.

---

## 3. Interview-day cheat sheet

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+L` | Start / stop live transcription |
| `Ctrl+Enter` | Generate an answer from the transcript |
| `Ctrl+Shift+Enter` | Analyse Screen — capture and answer from what is visible |
| `Ctrl+Alt+Enter` | Toggle the chat bar |
| `Ctrl+H` | Capture a screenshot into context (up to 10; the badge shows the count) |
| `Ctrl+Delete` | Delete the newest screenshot |
| `Ctrl+Shift+T` | Force-transcribe the last seconds from the ring buffer |
| `Ctrl+R` | Reset context (transcript, screenshots, answers, chat) |
| `Ctrl+\` | Show / hide the overlay |
| `Ctrl+Shift+H` | **Panic** — hide the overlay and stop capture instantly |
| `Ctrl+←` / `Ctrl+→` | Slide the overlay sideways |
| `Ctrl+[` / `Ctrl+]` | Overlay opacity down / up |
| `Ctrl+Shift+↑/↓` | Scroll the answer; at the edges, previous / next answer |
| `Ctrl+Q` | Quit (also in the tray menu) |

If the transcript mishears something, edit or delete the segment live in the
**Transcript** tab. Changes sync to any connected coach.

---

## 4. How answers are produced (and why they do not repeat)

- A question is assembled from the interviewer's consecutive sentences, ignoring
  fillers like "okay" and "right". A stale question older than 90 seconds is
  never answered.
- With **Auto-answer** on, the app waits about 1.8 seconds after the interviewer
  stops speaking, then answers the complete question once.
- Every request carries a unique marker, and the prompt includes the last three
  answers with an instruction not to reuse their stories, examples or metrics.
- The prompt forbids inventing numbers, percentages, years, team sizes or company
  names. Only facts from your resume or the transcript may be cited.

Tone (professional / technical / confident / humble) is set in Settings and can
also be changed live from the Coach Console.

---

## 5. Ultra Undetectable Mode (on by default)

- The overlay is excluded from screen capture and recording
  (`WDA_EXCLUDEFROMCAPTURE`).
- The cursor never changes shape over the overlay, so invisible widgets do not
  give themselves away.
- Provider errors shown in the UI are sanitized — an API key can never leak onto
  your screen. Hover hints are in-page tooltips, never native OS tooltips.
- **Limits:** invisibility depends on your screen-share software and capture
  path. Do a trial run in your own meeting setup before relying on it. Global
  hotkeys can collide with other apps that claimed the same chords; run one
  assistant at a time.

### 5.1 Vision status indicator

The CommandBar shows the vision state at all times:

- a coloured eye icon — Screen Vision is ON or OFF;
- a badge with a count — number of screenshots captured (`Ctrl+H`, max 10).

So you can confirm at a glance whether "Analyse Screen" will send images.

### 5.1.1 What "Analyse Screen" actually does

1. Captures the screen (`Ctrl+Shift+Enter` captures automatically; `Ctrl+H` only
   adds a screenshot to the buffer).
2. Runs **Tesseract OCR** on the newest screenshot and puts that text in the
   prompt verbatim — so a coding question, the code, an error or an MCQ reaches
   the model as *text*, even if the model cannot see images.
3. Sends the screenshot itself as well, and instructs the model to treat the
   screenshot as the only source of truth and to ignore the spoken transcript.
4. Clears the screenshot buffer once the answer succeeds, so the next question
   never carries screenshots of the previous one.

The boot log and every request log it:

```
[Answer] OCR chars=508
[Answer] mode=screen model=… images=1 imageKB=97 promptChars=5582
```

`images=1` on every screen analysis is correct — if it grows to 2, 3, 4… the
buffer is not being cleared.

### 5.2 Interview scenario templates

**Settings → Instructions** has a dropdown with six one-click templates:

| Template | Best for |
| --- | --- |
| Coding Interview | Algorithms, clean code, complexity analysis |
| System Design | Requirements → architecture → scaling → trade-offs |
| Line-by-Line Explanation | Explaining code that is on screen |
| Modify Code with Approach | "Use DP / thread-safety / Strategy pattern / caching" |
| Architecture Discussion | Open-ended design questions |
| Behavioral (STAR) | Situation / Task / Action / Result with metrics |

Selecting one fills the Instructions box; you can edit it before it saves.

### 5.3 Model capability badges

When you add a custom model you can declare its capabilities. Coloured badges
appear on the model card:

| Badge | Meaning |
| --- | --- |
| **C** | Code — generation, refactoring, algorithms |
| **T** | Text — chat, summaries, general answers |
| **I** | Image — vision / multimodal |
| **R** | Reason — chain-of-thought |

Any combination works (`C T`, `C T I`, `C T I R`, `T I`, `I R`). This prevents
sending screenshots to a model that cannot see them.

---

## 6. Continuous transcription and Force Transcribe

The transcription engine keeps a **30-second ring buffer** of audio at 16 kHz and
transcribes it continuously:

1. **Ring buffer** — the last 30 seconds (960 KB) are always in memory, even
   during silence.
2. **Continuous micro-transcription** — every second a 3.5-second window is
   transcribed. Overlapping words are de-duplicated, so the transcript reads
   naturally instead of repeating itself.
3. **Voice activity detection** — WebRTC VAD rejects silence before any request,
   so quiet meeting audio is still captured and quiet gaps cost nothing.
4. **Force Transcribe (`Ctrl+Shift+T`)** — re-transcribes the last seconds from
   the ring buffer. If a short question ("introduce yourself") was missed, the
   audio is still there.

### 6.1 Sensitivity settings

| Setting | Range | Default | When to adjust |
| --- | --- | --- | --- |
| Buffer target (ms) | 500–5000 | 1500 | Lower is faster; raise it if the transcript is fragmented |
| Silence threshold | 0.0001–0.01 | 0.001 | Lower is more sensitive; raise it if background noise appears |

For a quiet room try Buffer 1000 ms and Silence 0.0005. For a noisy cafe raise
the silence threshold instead.

---

## 7. Coach Console — a friend helps you live (LAN only)

A second person on the **same Wi-Fi** can open a PIN-protected console in a
browser. Nothing leaves your LAN.

### 7.1 Turn it on (candidate)

1. Dashboard → **Coach** tab → **Turn on**.
2. The tab shows the URL (for example `http://10.x.x.x:47821/`), a QR code, and a
   **6-digit PIN**. The PIN rotates every time the bridge starts and is never
   embedded in the QR code.
3. If you leave it on, it starts with the app.

### 7.2 Join (coach)

1. Same Wi-Fi → scan the QR or type the URL in any browser.
2. Enter the current 6-digit PIN.
3. You get: live transcript (add / edit / delete lines), streaming answers,
   hints (shown as a toast on the candidate's screen), chat, RTT latency, coach
   count, tone selector, Auto-answer toggle, **Ask AI / Regenerate / Scan
   Screen**, answer navigation, and session controls.

### 7.3 "Connecting forever" checklist

1. On the candidate PC, open `http://localhost:47821/`. If that loads and the
   phone does not, it is the network, not the app.
2. Phone on the same Wi-Fi with mobile data off.
3. **Windows Firewall** (most common): Coach tab → **Allow through Windows
   Firewall**, or run this in an elevated PowerShell:

   ```powershell
   netsh advfirewall firewall add rule name="InterviewClaudePilte Coach Bridge" dir=in action=allow protocol=TCP localport=47821 profile=private
   ```

4. Router client isolation (guest Wi-Fi, hotel, campus, phone hotspot) blocks
   device-to-device traffic. Use a normal Wi-Fi network or view the console on the
   hotspot phone itself.
5. Wrong PIN → the page says Disconnected. Refresh and enter the PIN currently
   shown in the Coach tab.

---

## 8. Where your data lives

- Settings: `%APPDATA%\interviewclaudepilte\interview-claudepilte-settings.json`
- Whisper models: `%APPDATA%\interviewclaudepilte\whisper-models`
- **API keys are encrypted at rest** with the Windows keychain (DPAPI). The JSON
  file stores `enc:v1:...` blobs, not readable keys. They are decrypted only in
  memory by the app.
- With **Local** transcription, audio never leaves the PC. With **API**, each
  audio window is POSTed to the transcription endpoint you configured.
- Answers go only to the AI endpoint you configured.
- No account, no analytics, no cloud relay for the Coach Console.

---

## 9. Troubleshooting (fast answers)

| Symptom | Fix |
| --- | --- |
| `Ctrl+Shift+L` turns off immediately | The toast now names the cause. Usually the system source has no audio: switch **Audio Sources → System audio source** to *Input device (VB-Cable)* and pick `CABLE Output`, or re-pick the microphone |
| Listening but no transcript | Play real audio and unmute the system. Check **Settings → API → Transcription** and press **Test connection** |
| You cannot hear the meeting | Windows output is on `CABLE Input`. Tick **Play captured call audio to my headphones** and choose your real output |
| No system audio in Teams / Zoom / Meet | Follow §2.1 (VB-Cable). The 4-second silence toast also explains it |
| Repeated or duplicated answers | You are on a build older than 1.0.10. Update — overlap deduplication and one-answer-per-question are in 1.0.10 |
| Answers invent numbers | Keep the resume uploaded; the prompt forbids unsourced figures. Prefer a stronger model if it persists |
| `NotFoundError` when starting | A device id saved on another machine. Re-select the device in Audio Sources |
| Overlay hidden, want it back | `Ctrl+\` or the tray icon |
| Overlay invisible but the app is running | Check the boot log for `[Main] Stealth applied: … DWM_UNCLOAK …`. If it says `DWM_CLOAK`, you are on a build older than 1.0.10 — `DWMWA_CLOAK` hides the window from *you*. `powershell -File scripts\check-overlay-visibility.ps1` prints the live state |
| Hotkeys do nothing | Another app claimed them. Run one assistant at a time |
| Answer 404 | Base URL must end with `/v1` |
| Whisper mishears names | Add them to **Keyterms**, or switch to API transcription (§2) |
| "Analyse Screen" repeats the last spoken answer | Fixed in 1.0.10: screen mode now OCRs the screenshot and treats it as the only source of truth, and the screenshot buffer is cleared after each analysis. If you see it on an older build, update |
| "Analyse Screen" refuses images | Enable **Screen vision**, pick a multimodal model, and for self-hosted vLLM add `--enable-multimodal` |
| "No audio captured yet" | Start listening, configure transcription, and speak. The error shows `Listening: ON/OFF | Transcript segments: N` |
| Coach console "Connecting…" | See §7.3 |
| Coach console Disconnected / wrong PIN | PIN rotates each start; refresh and enter the current PIN |
| Tray icon missing | Restart the app; check the installer finished |
| **App won't open / crashes on start** | Run from terminal to see real error: `& "$env:LOCALAPPDATA\Programs\InterviewClaudePilte\SystemHost.exe" 2>&1` — look for `[Stealth] Loaded Windows native module`, `[ScreenReader] Found Tesseract`, `[Main] global shortcuts registered: 27/27` |
| **Audio not working on ASUS ROG / Realtek / Intel SST** | Settings → API → Audio Sources → System audio source = **Input device (VB-Cable)** → Device = **Stereo Mix** (enable in Windows Sound → Recording → Show Disabled Devices) or **CABLE Output** |
| **Mouse clicks pass through / not working** | Press `Ctrl+\` twice to reset. v1.0.11+ has `data-ui` on all 10 components with debounced click-through |
| **Window disappears randomly** | Press `Ctrl+\` to restore. v1.0.11+ only uses `DWM_CLOAK` in panic mode |

---

### 🛠️ Fix It Yourself with OpenCode (Best Way)

**Don't wait for fixes — diagnose and fix it yourself:**

```powershell
# 1. Install OpenCode
winget install OpenCode.OpenCode
# or download from https://opencode.ai

# 2. Open project
cd C:\Users\Shivani Babar\interviewclaudepilte
opencode

# 3. Ask OpenCode to diagnose & fix:
# "App won't start on Mi laptop. Run SystemHost.exe and show me the actual error"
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

## 10. Documentation map

## 10. Documentation map

| File | What it covers |
| --- | --- |
| [README.md](./README.md) | Product overview, features, build and verification status |
| [INSTALL_UPDATE.md](./INSTALL_UPDATE.md) | Install, update, uninstall, build from source |
| [INSTRUCTIONS.md](./INSTRUCTIONS.md) | Paste-ready answer-style prompt |
| [PROVIDERS.md](./PROVIDERS.md) | Free providers and models |
| [ENGINEERING_GUIDE.md](./ENGINEERING_GUIDE.md) | Architecture, invariants, release process |
| [COMPETITIVE_RESEARCH.md](./COMPETITIVE_RESEARCH.md) | Competitor teardown and roadmap |
| [CLAUDE.md](./CLAUDE.md) | Brief for AI coding agents |
| [MULTI_AGENT_PROJECT_PLAN.md](./MULTI_AGENT_PROJECT_PLAN.md) | Historical project plan |
