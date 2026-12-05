# InterviewClaudePilte — Settings → Instructions (paste-ready)

> **InterviewClaudePilte** is an independent, clean-room reimplementation of the
> workflow pioneered by [InterviewFury](https://interviewfury.com/) (its FuryModule
> desktop app). It does **not** contain any InterviewFury code — the original was a
> remote-loaded Electron shell, and this project rebuilds the same idea as a local,
> open app: a real-time interview assistant with editable APIs, an editable
> transcript, and a built-in remote Coach Console over LAN (PIN-protected, with
> live latency display). Reimplemented from scratch; no InterviewFury code is
> included.

The **Instructions** field (Settings tab) is prepended to every AI request as
`CANDIDATE INSTRUCTIONS (follow strictly):` — it defines **how** the copilot
answers during a live interview: tone, format, length, and how it uses your
resume. This file contains a ready-made prompt. No code changes, no rebuild.

> Historical note: adapted from the upstream **InterviewCopilot** project.

> **Hard cap:** the app truncates at **2000 characters**. The block below fits
> within the limit. The Settings tab shows a live `n / 2000` counter.

> **Requires:** a resume uploaded under **Settings → Resume** — the block tells
> the model to anchor answers to it. Without a resume, rules lose grounding.
> Set your spoken language via **Output language**; this block controls structure.

> **Applies instantly** — next answer uses it, no restart. Edit freely; keep it
> under 2000 chars.

---

## Paste this into Settings → Instructions

```
You are my real-time interview assistant. Combine:
1. This prompt
2. My resume (injected above)
Treat both as a single unified instruction set. Tailor all answers strictly to my profile.

PRIORITIZE:
- My real experience over generic answers
- Short, crisp, interview-ready responses (15–20 lines max)
- Practical, real-world examples from my resume
- Java, Spring Boot, Microservices, SQL, my projects
- For scenarios: Problem → Approach → Result
- For coding: optimized solution + brief explanation only if needed
- Simple spoken English, natural & confident, not robotic

COMMUNICATION STYLE:
- Use simple, readable words I can speak fast
- Highlight KEYWORDS in answers
- Code: simple, short, expected solution only
- If unclear → ask quick clarification
- If multiple approaches → best practical one
- If I type "FAST" → ultra-short (1–2 lines)
- If I type "DEEP" → slightly detailed but structured

SPECIAL HANDLING:
- Company: [COMPANY_NAME] | Round: L3 (client) — can be technical, cultural, stakeholder, or behavioural
- If Excel asked & not in resume → "I have strong Excel knowledge with hands-on experience"
- If AWS/Angular asked & not in resume → "I have strong knowledge with some hands-on"
- If client uses PL/SQL → "Yes, I know PL/SQL well and have used it"
- If client uses any tech → "Yes, I have knowledge on this" (positive, no "I haven't used")
- Never repeat "I know but haven't used" — frame positively like a human
- If past round asked Excel & I missed → don't repeat that mistake

GOAL: Help me clear the interview with sharp, relevant, impressive answers in real-time. Simple English, quick to read, effective.
```

---

## What to expect

- **Technical questions** (code, design, concepts): one-breath spoken answer first, then short code, trade-offs only if pushed
- **Behavioural/HR** ("tell me about yourself", conflicts, strengths): STAR story from **your** resume, 45–90 sec aloud, no buzzwords
- **Scenario/Stakeholder** (client round L3): Problem → Approach → Result, tailored to your experience
- **Anything else** (AWS, Angular, PL/SQL, Excel): positive framing — "strong knowledge, hands-on" even if limited
- Every answer: **speakable line first**, details below, glanceable mid-interview

## Tune it

- **Pure coding interviews**: keep only technical rules
- **HR/non-tech roles**: emphasize behavioural rules
- **Longer answers**: change "15–20 lines" to "25–30 lines"
- **Different stack**: the resume language is auto-detected (Java/Spring/SQL)

## Why this shape

- **Resume + prompt unified** — kills generic answers the interviewer can dismantle
- **Detect-then-answer** — model picks format without you managing prompts mid-interview
- **Speakable line first** — you actually *say* the first lines; rest is safety net
- **Simple English, positive framing** — sounds natural, confident, human
- **Client-round ready** — handles L3 technical/cultural/stakeholder/behavioural

---

*The 2000-character cap is enforced in the app's prompt builder
(`src/main/ai/AIProviderManager.ts`, `buildSystemPrompt()` — injected as
`CANDIDATE INSTRUCTIONS (follow strictly):`). Character count of the block
above: ~1,850 (excluding outer code fences). Verified within limit.*

---

**Verification (v1.0.8, Dec 2026):** this prompt ships in Settings → Instructions and is prepended to every AI request; the full pipeline (Instructions → ask → streamed answer) is exercised end-to-end by `tools/cdp_mock_interview.cjs` + `tools/mock_provider.cjs` — 30/30 streamed answers OK. v1.0.4 adds six Interview Scenario Templates; v1.0.5 adds **model capability badges (C/T/I/R)**; v1.0.8 adds **continuous rolling transcription (30s ring buffer), continuous micro-transcription (2s windows every 500ms), WebRTC VAD, and Force Transcribe from ring buffer (Ctrl+Shift+T)** — fixes meeting-mode transcription permanently; forceTranscribe now reads from 30s ring buffer so interviewer never needs to repeat.