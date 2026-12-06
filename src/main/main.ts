import {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  globalShortcut,
  nativeImage,
  Tray,
  Menu,
  dialog,
  desktopCapturer,
  shell,
} from 'electron';
import { execFile } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import {
  AIModel,
  AskRequest,
  Settings,
  TranscriptSegment,
  UiCommand,
  AudioDevice,
  AudioCaptureMode,
  ScreenReadResult,
  TargetWindow,
  MonitorInfo,
  SessionRecording,
  DiarizationResult,
  AnswerStyleProfile,
} from '@shared/types';
import { WhisperTranscriber } from './whisper/WhisperTranscriber';
import { AIProviderManager } from './ai/AIProviderManager';
import { SettingsManager } from './settings/SettingsManager';
import { StealthManager } from './stealth/StealthManager';
import { ContextManager } from './context/ContextManager';
import { BridgeServer } from './bridge/server';
import { AudioCaptureManager } from './audio/AudioCaptureManager';
import { SpeakerDiarizer } from './whisper/SpeakerDiarizer';
import { ScreenReader } from './screen/ScreenReader';
import { 
  FallbackStealthManager, 
  FallbackAudioCaptureManager, 
  FallbackScreenReader 
} from 'scripts/fallback-native';
import { preloadFile, rendererFile, iconFile, trayIconFile } from './paths';
import type { BridgeStatus, HubCommand, PublicAnswer, PublicModel } from '@shared/bridge';

// ---------------------------------------------------------------------------
// Single instance
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

let settingsManager: SettingsManager;
let whisperTranscriber: WhisperTranscriber;
let aiProviderManager: AIProviderManager;
let stealthManager: StealthManager | FallbackStealthManager;
let contextManager: ContextManager;
let bridge: BridgeServer | null = null;
let audioCaptureManager: AudioCaptureManager;
let speakerDiarizer: SpeakerDiarizer;
let screenReader: ScreenReader;

let isListening = false;
let currentTranscript: TranscriptSegment[] = [];
let screenshots: string[] = [];
let lastQuitAt = 0;
let listeningStartedAt = 0;
let bridgeActive = false;
// Answers are owned by the main process so the LAN hub can serve them to
// coaches even if the overlay window is hidden or reloaded.
let answerLog: PublicAnswer[] = [];

// Audio state
let currentAudioMode: AudioCaptureMode = { type: 'none', isDefault: false };

// Auto-answer state
let questionCounter = 0;
let lastInterviewerQuestion = '';
let lastInterviewerQuestionTime = 0;
// Last few answers, so the model cannot recycle the same story every time.
let recentAnswerTexts: string[] = [];

// Auto-answer guards — one answer per distinct question, never in parallel.
let lastAutoAnswerNorm = '';
let lastAutoAnswerAt = 0;
let autoAnswerInFlight = false;
// Debounce: wait until the interviewer stops talking before answering, so the
// answer uses the complete question instead of the first fragment.
let autoAnswerTimer: NodeJS.Timeout | null = null;
let pendingAutoQuestionNorm = '';
// Transcript index already answered — the next question must start after it.
let lastAnsweredTranscriptIndex = 0;

// Keep reference to display metrics listener for cleanup
let onDisplayMetricsChanged: ((event: any, display: any, changedMetrics: string[]) => void) | null = null;

const appStartedAt = Date.now();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function send(channel: string, payload?: unknown) {
  mainWindow?.webContents.send(channel, payload);
}

function command(cmd: UiCommand) {
  send('ui-command', cmd);
}

function toast(message: string, kind: 'info' | 'error' | 'success' = 'info') {
  const text = (message || '').trim();
  send('toast', { message: text || 'Something went wrong — please try again.', kind });
}

function currentSettings(): Settings {
  return settingsManager.getSettings();
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
/** Horizontal travel limit for Ctrl+←/→: ±75% of the screen's work-area width. */
function maxHorizontalOffset(): number {
  return Math.round(screen.getPrimaryDisplay().workAreaSize.width * 0.75);
}

function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  const { width, height } = display.workAreaSize;

  mainWindow = new BrowserWindow({
    x: display.workArea.x,
    y: display.workArea.y,
    width,
    height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: preloadFile(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Stay above normal windows without stealing focus.
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'win32') {
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  mainWindow.loadFile(rendererFile('index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow?.showInactive();
    applyStealth();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Renderer wants click-through except over its own widgets.
  mainWindow.webContents.on('did-finish-load', () => {
    console.log('[Main] renderer loaded');
    send('settings-update', currentSettings());
    mainWindow?.webContents.send('transcript-update', currentTranscript);
    if (screenshots.length) send('screenshots-update', { count: screenshots.length });
    setTimeout(() => mainWindow?.setIgnoreMouseEvents(true, { forward: true }), 250);
  });

  // Surface renderer console output in the main log — a blank overlay is
  // otherwise indistinguishable from a React crash.
  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    const tag = ['debug', 'info', 'warn', 'error'][level] ?? 'log';
    console.log(`[Renderer:${tag}] ${message} (${sourceId}:${line})`);
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Main] renderer failed to load (${errorCode} ${errorDescription}): ${validatedURL}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Main] renderer process gone:', details.reason, details.exitCode);
  });
}

async function applyStealth() {
  if (!mainWindow) return;
  const settings = currentSettings();
  
  const result = await stealthManager.applyStealth(mainWindow, settings);
  console.log('[Main] Stealth applied:', result.methods.join(', '));
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Calculate audio level (RMS) from PCM buffer for UI level meter.
 */
function calculateAudioLevel(pcm: Buffer): number {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  if (samples.length === 0) return 0;

  let sum = 0;
  const step = Math.max(1, Math.floor(samples.length / 100));
  let counted = 0;

  for (let i = 0; i < samples.length; i += step) {
    const val = samples[i] / 32768;
    sum += val * val;
    counted++;
  }

  return Math.sqrt(sum / counted);
}

/**
 * Provider errors sometimes echo the rejected key (OpenAI-style messages do).
 * Never let a gsk_/nvapi-/sk-/Bearer token reach the UI, the toast, or the log.
 */
function sanitizeProviderMessage(text: string): string {
  return text
    .replace(/gsk_[A-Za-z0-9_-]+/g, 'gsk_…')
    .replace(/nvapi-[A-Za-z0-9_-]+/g, 'nvapi-…')
    .replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-…')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer …');
}

/** True when the provider rejected image input because multimodal is disabled/unsupported. */
function isMultimodalRejection(text: string): boolean {
  return /(--enable-multimodal|multimodal|modalit)/i.test(text);
}

function createTray() {
  try {
    const iconPath = trayIconFile();
    const icon = fs.existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
      : nativeImage.createEmpty();

    tray = new Tray(icon);
    const menu = Menu.buildFromTemplate([
      { label: 'Show / Hide', click: () => toggleVisibility('tray menu') },
      { label: 'Open Dashboard', click: () => { showWindow(); command({ type: 'toggle-dashboard' }); } },
      {
        label: 'Start / Stop Listening',
        click: () => {
          command({ type: 'toggle-listening' });
        },
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]);
    tray.setToolTip('InterviewClaudePilte');
    tray.setContextMenu(menu);
    tray.on('double-click', () => toggleVisibility('tray double-click'));
  } catch (err) {
    console.warn('[Main] tray unavailable:', err);
  }
}

/**
 * Every overlay hide goes through here so the log always says *why* the window
 * vanished. A silently hidden overlay is indistinguishable from a crashed app.
 */
function hideOverlay(reason: string) {
  if (!mainWindow) return;
  const stack = (new Error().stack ?? '').split('\n').slice(2, 4).join(' | ').trim();
  console.log(
    `[Main] overlay hidden — ${reason} at ${new Date().toISOString()}${stack ? ` (${stack})` : ''}`,
  );
  mainWindow.hide();
}

function toggleVisibility(source = 'unknown') {
  if (!mainWindow) return;
  console.log(
    `[Main] toggleVisibility(${source}): visible=${mainWindow.isVisible()} at ${new Date().toISOString()}`,
  );
  if (mainWindow.isVisible()) {
    hideOverlay(`toggle from ${source}`);
  } else {
    mainWindow.showInactive();
    applyStealth();
  }
}

// ---------------------------------------------------------------------------
// Transcript / AI
// ---------------------------------------------------------------------------
// Module-level declarations for auto-answer state are at the top of the file (lines 78-93)

/** Drop the oldest segments and keep the answered-index cursor valid. */
function trimTranscript(): void {
  if (currentTranscript.length <= 200) return;
  const removed = currentTranscript.length - 200;
  currentTranscript = currentTranscript.slice(-200);
  // Indices shifted left — without this, assembleQuestion() would restart from
  // the wrong segment after 200 entries and re-answer an old question.
  lastAnsweredTranscriptIndex = Math.max(0, lastAnsweredTranscriptIndex - removed);
}

function pushTranscript(segment: TranscriptSegment) {
  currentTranscript.push(segment);
  trimTranscript();
  send('transcript-update', currentTranscript);
  if (bridgeActive && bridge) bridge.broadcastState();

  // Track the latest interviewer question for context
  if (segment.speaker === 'interviewer' && segment.isFinal && segment.text.trim()) {
    lastInterviewerQuestion = segment.text.trim();
    lastInterviewerQuestionTime = Date.now();
  }
}

function pushAnswer(answer: PublicAnswer) {
  answerLog.push(answer);
  if (answerLog.length > 200) answerLog = answerLog.slice(-200);
  if (bridgeActive && bridge) {
    bridge.broadcast({ type: 'answer_start', answer });
  }
}

/** Apply a coach-issued transcript edit to the overlay's history. */
function applyCoachTranscriptEdit(action: 'add' | 'update' | 'delete', segment: TranscriptSegment) {
  if (action === 'add') {
    currentTranscript.push(segment);
    trimTranscript();
  } else if (action === 'update') {
    currentTranscript = currentTranscript.map((s) => (s.id === segment.id ? { ...s, ...segment } : s));
  } else if (action === 'delete') {
    currentTranscript = currentTranscript.filter((s) => s.id !== segment.id);
  }
  send('transcript-update', currentTranscript);
  if (bridgeActive && bridge) bridge.broadcastState();
}

/** Route a coach command coming over the LAN bridge into the app. */
function handleCoachCommand(cmd: HubCommand) {
  switch (cmd.type) {
    case 'ui_command': {
      switch (cmd.name) {
        case 'answer':
          send('ui-command', { type: 'answer' });
          break;
        case 'analyse-screen':
          send('ui-command', { type: 'analyse-screen' });
          break;
        case 'reset-context':
          send('ui-command', { type: 'reset-context' });
          break;
        case 'toggle-listening':
          send('ui-command', { type: 'toggle-listening' });
          break;
        case 'scroll-up':
          send('ui-command', { type: 'scroll', direction: 'up' });
          break;
        case 'scroll-down':
          send('ui-command', { type: 'scroll', direction: 'down' });
          break;
        default:
          break;
      }
      break;
    }
    case 'set_model': {
      const available = aiProviderManager?.getAvailableModels() ?? [];
      if (available.some((m) => m.id === cmd.model)) {
        settingsManager.updateSettings({ selectedModel: cmd.model });
        aiProviderManager.updateSettings(currentSettings());
        send('settings-update', currentSettings());
        toast('Coach switched the AI model', 'info');
      } else {
        toast('Coach tried to select an unknown model', 'error');
      }
      break;
    }
    case 'overlay': {
      if (!mainWindow) break;
      switch (cmd.action) {
        case 'hide':
          hideOverlay('coach bridge overlay:hide');
          break;
        case 'show':
          mainWindow.showInactive();
          applyStealth();
          break;
        case 'front':
          mainWindow.setAlwaysOnTop(true, 'screen-saver');
          break;
        case 'opacity_up':
        case 'opacity_down': {
          const delta = cmd.action === 'opacity_up' ? 0.1 : -0.1;
          const next = Math.min(1, Math.max(0.2, currentSettings().windowOpacity + delta));
          settingsManager.updateSettings({ windowOpacity: next });
          send('settings-update', currentSettings());
          applyStealth();
          break;
        }
        case 'scroll_up':
          send('ui-command', { type: 'scroll', direction: 'up' });
          break;
        case 'scroll_down':
          send('ui-command', { type: 'scroll', direction: 'down' });
          break;
        default:
          break;
      }
      break;
    }
    case 'transcript_edit': {
      if (cmd.action === 'add') {
        const text = (cmd.text ?? '').trim();
        if (!text) break;
        applyCoachTranscriptEdit('add', {
          id: `coach_${Date.now()}`,
          speaker: cmd.speaker ?? 'system',
          text,
          timestamp: Date.now(),
          isFinal: true,
        });
      } else if (cmd.action === 'update' && cmd.id) {
        const existing = currentTranscript.find((s) => s.id === cmd.id);
        if (existing) applyCoachTranscriptEdit('update', { ...existing, text: cmd.text ?? existing.text });
      } else if (cmd.action === 'delete' && cmd.id) {
        applyCoachTranscriptEdit('delete', {
          id: cmd.id,
          speaker: 'system',
          text: '',
          timestamp: Date.now(),
          isFinal: true,
        });
      }
      break;
    }
    case 'candidate': {
      const partial: Partial<Settings> = {};
      if (typeof cmd.candidate.autoAnswer === 'boolean') partial.autoAnswer = cmd.candidate.autoAnswer;
      if (cmd.candidate.tone) partial.answerTone = cmd.candidate.tone;
      if (Object.keys(partial).length) {
        settingsManager.updateSettings(partial);
        send('settings-update', currentSettings());
      }
      break;
    }
    case 'toast':
      send('toast', { message: cmd.message, kind: cmd.kind });
      break;
    default:
      // answer_* / transcript / error / kicked flow hub → coach only.
      break;
  }
}

function emptyBridgeStatus(): BridgeStatus {
  return {
    running: false,
    port: currentSettings().coachPort,
    urls: [],
    primaryUrl: null,
    coaches: [],
    pin: '',
    candidate: {
      name: currentSettings().candidateName || 'Candidate',
      company: currentSettings().companyName || '',
      listening: isListening,
      autoAnswer: currentSettings().autoAnswer,
      tone: currentSettings().answerTone,
      startedAt: currentSettings().sessionStartedAt,
      limitMinutes: currentSettings().sessionLimitMinutes,
      online: true,
    },
    error: null,
    qrDataUrl: null,
  };
}

function buildQuestionContext(): string {
  const recent = currentTranscript.slice(-12).map((s) => `${s.speaker}: ${s.text}`).join('\n');
  
  // Always include the latest interviewer question at the top for immediate context
  const assembled = assembleQuestion() || lastInterviewerQuestion;
  const latestQuestion = assembled
    ? `\n[LATEST INTERVIEWER QUESTION: ${assembled}]` 
    : '';
  
  return latestQuestion + (recent ? `\n${recent}` : '');
}

/**
 * Backchannels carry no question — answering "okay" wastes a request and
 * produces a nonsense card.
 */
const BACKCHANNEL =
  /^(ok|okay|yeah|yep|yes|no|right|sure|mm+|hmm+|uh huh|uh-huh|got it|i see|alright|great|good|perfect|thanks|thank you|hello|hi|hey|so|and|well|let me see|one moment)[.!?,\s]*$/i;

/**
 * Assemble the interviewer's current question from consecutive interviewer
 * segments. Streaming ASR emits fragments; answering the last fragment alone
 * truncates the question. This stitches them back together.
 */
function assembleQuestion(fromIndex = 0): string {
  if (lastInterviewerQuestionTime && Date.now() - lastInterviewerQuestionTime > 90_000) {
    return ''; // stale — never answer a question from a minute and a half ago
  }
  const parts: string[] = [];
  for (let i = currentTranscript.length - 1; i >= fromIndex && parts.length < 8; i -= 1) {
    const segment = currentTranscript[i];
    if (!segment.isFinal) continue;
    if (segment.speaker !== 'interviewer') break;
    const text = segment.text.trim();
    if (!text || BACKCHANNEL.test(text)) continue;
    parts.unshift(text);
    if (parts.length >= 2 && /\?\s*$/.test(text)) break;
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Normalise text for duplicate detection. */
function normalizeForMatch(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Answer the latest question once the interviewer has paused for a moment. */
function fireAutoAnswer() {
  autoAnswerTimer = null;
  if (!isListening || autoAnswerInFlight) return;
  const question = assembleQuestion(lastAnsweredTranscriptIndex) || pendingAutoQuestionNorm;
  if (!question) return;
  const norm = normalizeForMatch(question);
  if (norm.length < 8) return;
  const now = Date.now();
  if (norm === lastAutoAnswerNorm && now - lastAutoAnswerAt < 45_000) return;

  lastAutoAnswerNorm = norm;
  lastAutoAnswerAt = now;
  lastAnsweredTranscriptIndex = currentTranscript.length;
  autoAnswerInFlight = true;
  const id = `ans_${now}`;
  void handleAsk({ id, mode: 'answer', question: '' }).finally(() => {
    autoAnswerInFlight = false;
  });
}

function scheduleAutoAnswer() {
  if (autoAnswerTimer) clearTimeout(autoAnswerTimer);
  autoAnswerTimer = setTimeout(fireAutoAnswer, 1800);
}

async function resolveImages(extra?: string[]): Promise<string[]> {
  const shots = [...screenshots, ...(extra || [])];
  // Return ALL screenshots (up to MAX_SCREENSHOTS) for multi-image context
  // The vision provider will receive them as separate image_url entries
  return shots.slice(-MAX_SCREENSHOTS);
}

async function handleAsk(request: AskRequest): Promise<{ ok: boolean; error?: string; code?: string }> {
  const settings = currentSettings();
  const baseModelId = settings.selectedModel;
  if (!baseModelId) {
    return {
      ok: false,
      error: 'No AI model configured. Open Settings → API.',
      code: 'NO_MODEL',
    };
  }

  // Vision is optional: the user may run a text-only endpoint (e.g. vLLM
  // without --enable-multimodal) or dedicate a separate vision model.
  const visionEnabled = settings.screenVisionEnabled !== false;
  let images: string[] = [];
  if (request.mode === 'screen' && visionEnabled) {
    images = await resolveImages(request.images);
  }

  // PRE-FLIGHT VISION CHECK — give actionable error if screen mode but no images
  if (request.mode === 'screen') {
    if (!visionEnabled) {
      return {
        ok: false,
        error: 'Screen Vision is OFF. Fix: Settings → API → Screen analysis (vision) → toggle ON. Then retry Analyse Screen (Ctrl+Shift+Enter).',
        code: 'VISION_DISABLED',
      };
    }
    if (images.length === 0) {
      return {
        ok: false,
        error: 'No screenshots captured. Fix: Press Ctrl+H to take screenshots (up to 10), then retry Analyse Screen. CommandBar badge shows count.',
        code: 'NO_SCREENSHOTS',
      };
    }
  }

  const visionModelId = (settings.visionModel || '').trim();
  const modelId = images.length > 0 && visionModelId ? visionModelId : baseModelId;

  // Screen mode: OCR the newest screenshot so the text on screen (a coding
  // prompt, the code itself, an MCQ) is in the prompt as *text*. Vision models
  // sometimes ignore the image; OCR text cannot be ignored.
  let screenText = '';
  if (request.mode === 'screen' && images.length > 0) {
    const newest = images[images.length - 1];
    const base64 = newest.includes(',') ? newest.slice(newest.indexOf(',') + 1) : newest;
    try {
      screenText = await screenReader.ocrImage(Buffer.from(base64, 'base64'), 'analyse');
    } catch (err) {
      console.warn('[Main] OCR of screenshot failed:', err);
    }
    if (screenText.length > 6000) screenText = screenText.slice(0, 6000);
    console.log(`[Answer] OCR chars=${screenText.length}`);
  }

  let prompt = request.question?.trim() || '';

  // Get resume highlights for all modes
  const resumeHighlights = settings.resumeText ? contextManager.extractResumeHighlights(settings.resumeText) : null;
  const resumeSummary = resumeHighlights ? contextManager.buildResumeSummary(resumeHighlights) : '';

  // Unique request marker to prevent exact duplicate prompts (prevents cached responses)
  const requestMarker = `[REQ:${request.id}|${Date.now()}|Q#${++questionCounter}]`;

  if (request.mode === 'answer') {
    const context = buildQuestionContext();
    if (!context && !prompt) {
      const settings = currentSettings();
      const listeningStatus = isListening ? 'ON' : 'OFF';
      const transcriptCount = currentTranscript.length;
      return {
        ok: false,
        error: `No interview audio captured yet. Listening: ${listeningStatus} | Transcript segments: ${transcriptCount}. Fix: (1) Press Ctrl+Shift+L to start listening, (2) Ensure transcription provider is configured in Settings → API → Transcription, (3) Speak or play interview audio.`,
        code: 'NO_CONTEXT',
      };
    }
    prompt = [
      'A question was just asked in a live interview. Give the candidate a strong, ready-to-speak answer.',
      requestMarker,
      resumeSummary ? `CANDIDATE RESUME SUMMARY:\n${resumeSummary}\n\nUse SPECIFIC examples from the candidate's resume (companies, roles, projects, skills) to answer.` : '',
      recentAnswerTexts.length
        ? `ANSWERS YOU ALREADY GAVE IN THIS INTERVIEW — do not reuse these examples, stories, metrics or opening sentences:\n${recentAnswerTexts.map((text) => `- ${text.slice(0, 400)}`).join('\n')}`
        : '',
      context ? `Conversation so far:\n${context}` : '',
      prompt ? `Additional instruction: ${prompt}` : '',
      'GROUNDING RULES: never invent numbers, percentages, years, team sizes, company names or metrics. Only cite facts present in the resume summary or the transcript. If a metric is unavailable, describe the impact qualitatively instead of making one up.',
      'Answer directly as the candidate. No preamble, no "the candidate should". Use short paragraphs or bullets. Anchor every answer to resume experience. Choose a DIFFERENT example from the ones already used above.',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else if (request.mode === 'chat') {
    // Chat mode - conversational follow-up with resume context
    const context = buildQuestionContext();
    prompt = [
      'You are helping a candidate in a live interview. Answer conversationally.',
      requestMarker,
      resumeSummary ? `CANDIDATE RESUME SUMMARY:\n${resumeSummary}\n\nReference the candidate's actual experience (companies, roles, projects, skills) when relevant.` : '',
      context ? `Recent conversation:\n${context}` : '',
      prompt ? `Candidate: ${prompt}` : '',
      'Answer naturally as if you are the candidate. Be concise, confident, and specific to resume experience.',
    ]
      .filter(Boolean)
      .join('\n\n');
  } else if (request.mode === 'screen') {
    const hasImage = images.length > 0;
    const context = buildQuestionContext();
    prompt = [
      hasImage
        ? 'The attached screenshot is the ONLY source of truth. Read it and answer the task that is visible in it.'
        : 'No screenshot is attached (vision is disabled) — answer from the conversation transcript only.',
      requestMarker,
      hasImage
        ? [
            'PRIORITY RULES — follow them exactly:',
            '1. Answer what is ON THE SCREENSHOT: the coding problem, the code, the failing test, the error message, the multiple-choice question, or the text being displayed.',
            '2. If the screenshot shows a coding problem, solve THAT problem and return working code with the required language and signature.',
            '3. Do NOT answer an earlier spoken question and do NOT repeat a previous answer. The spoken transcript below is background only.',
            '4. If the screenshot holds no clear question, describe the most important thing on it and answer that.',
          ].join('\n')
        : '',
      screenText
        ? `TEXT EXTRACTED FROM THE SCREENSHOT (OCR — this is literally what the candidate is looking at):\n"""\n${screenText}\n"""\nAnswer the question contained in this text.`
        : '',
      resumeSummary
        ? `CANDIDATE RESUME SUMMARY:\n${resumeSummary}\n\nUse resume experience only where it helps answer the screenshot task.`
        : '',
      hasImage
        ? context
          ? `BACKGROUND ONLY — spoken transcript, do NOT answer these:\n${context}`
          : ''
        : context
          ? `Conversation so far:\n${context}`
          : '',
      prompt ? `Extra instruction: ${prompt}` : '',
      'Give a concise, complete answer the candidate can read out loud or type.',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  // The tone is coach-controllable live from the console.
  const tone = settings.answerTone || 'professional';
  const toneHint =
    tone === 'technical'
      ? 'Tone: technical and precise — assume an engineering audience.'
      : tone === 'confident'
        ? 'Tone: confident and assertive — own the answer, no hedging.'
        : tone === 'humble'
          ? 'Tone: humble and modest — understated, collaborative phrasing.'
          : 'Tone: professional — polished, structured, interview-ready.';
  prompt += `\n\n${toneHint}`;

  // Never let a stalled provider leave the UI stuck in a "streaming" state.
  let settled = false;
  let answerText = '';
  console.log(
    `[Answer] mode=${request.mode} model=${modelId} images=${images.length}` +
      (images.length ? ` imageKB=${images.map((i) => Math.round(i.length / 1024)).join(',')}` : '') +
      ` promptChars=${prompt.length}`,
  );
  console.log(`[Answer] prompt head: ${prompt.replace(/\s+/g, ' ').slice(0, 400)}`);
  // Streaming skeleton for the LAN hub — coaches watch the answer being typed.
  const answerSkeleton: PublicAnswer = {
    id: request.id,
    question: (request.question || prompt).slice(-2000),
    text: '',
    model: modelId,
    tone: settings.answerTone,
    createdAt: Date.now(),
    streaming: true,
    confidence: null,
    origin: 'candidate',
  };
  answerLog.push(answerSkeleton);
  if (answerLog.length > 200) answerLog = answerLog.slice(-200);
  if (bridgeActive && bridge) bridge.broadcast({ type: 'answer_start', answer: answerSkeleton });
  // Tell the overlay to show a card even when the request did not originate
  // from the UI (auto-answer, coach-triggered answer, hotkey).
  send('ui-command', { type: 'answer-start', id: request.id, mode: request.mode });

  const finalizeAnswer = (rawOk: boolean, error?: string) => {
    let ok = rawOk;
    let err = error;
    // A blank card is worse than an error card: the candidate cannot tell
    // whether the model failed or simply had nothing to say.
    if (ok && !answerText.trim()) {
      ok = false;
      err = 'The model returned an empty answer. Press Ctrl+Enter to retry.';
      console.warn('[Answer] empty response treated as an error');
    }
    if (ok && answerText.trim()) {
      const previous = recentAnswerTexts[recentAnswerTexts.length - 1];
      if (previous && normalizeForMatch(previous) === normalizeForMatch(answerText)) {
        console.warn('[Answer] WARNING: response is identical to the previous answer');
      }
      recentAnswerTexts.push(answerText.trim());
      if (recentAnswerTexts.length > 3) recentAnswerTexts = recentAnswerTexts.slice(-3);
    }
    console.log(
      `[Answer] done mode=${request.mode} ok=${ok} chars=${answerText.length}` +
        (err ? ` error=${err}` : '') +
        ` head: ${answerText.replace(/\s+/g, ' ').slice(0, 160)}`,
    );
    // A screenshot has been consumed — start the next screen analysis clean so
    // an older question can never be re-sent (and re-answered) alongside it.
    if (ok && request.mode === 'screen' && screenshots.length) {
      screenshots = [];
      send('screenshots-update', { count: 0 });
    }
    const finalAnswer: PublicAnswer = {
      ...answerSkeleton,
      text: answerText,
      streaming: false,
      error: err,
    };
    const idx = answerLog.findIndex((a) => a.id === request.id);
    if (idx >= 0) answerLog[idx] = finalAnswer;
    if (bridgeActive && bridge) {
      if (ok) bridge.broadcast({ type: 'answer_end', answer: finalAnswer });
      else bridge.broadcast({ type: 'answer_error', id: request.id, error: err || 'Unknown error' });
    }
    return finalAnswer;
  };

  const watchdog = setTimeout(() => {
    if (settled) return;
    settled = true;
    finalizeAnswer(false, 'The model did not respond in time.');
    send('ai-response-error', { id: request.id, error: 'The model did not respond in time.' });
  }, 120_000);

  try {
    const onChunk = (chunk: string) => {
      answerText += chunk;
      if (!settled) send('ai-response-chunk', { id: request.id, chunk });
      if (bridgeActive && bridge) bridge.broadcast({ type: 'answer_chunk', id: request.id, chunk });
    };

    if (images.length > 0) {
      try {
        // Send ALL images for multi-screenshot context
        await aiProviderManager.generateResponseStreamWithVision(
          prompt,
          modelId,
          images,
          onChunk,
        );
      } catch (visionError) {
        const raw = visionError instanceof Error ? visionError.message : String(visionError);
        if (isMultimodalRejection(raw)) {
          // e.g. vLLM started without --enable-multimodal: retry text-only so
          // the candidate still gets an answer instead of a dead card.
          console.warn('[Main] vision model rejected the image, retrying text-only:', sanitizeProviderMessage(raw));
          toast('Model has no multimodal processing — answering without screenshots', 'info');
          await aiProviderManager.generateResponseStream(
            `${prompt}\n\nNOTE: No images are available to you — answer from the transcript only.`,
            modelId,
            onChunk,
          );
          clearTimeout(watchdog);
          settled = true;
          finalizeAnswer(true);
          send('ai-response-end', { id: request.id });
          return { ok: true };
        }
        throw visionError;
      }
    } else {
      await aiProviderManager.generateResponseStream(prompt, modelId, onChunk);
    }

    // Some providers occasionally return an empty completion (reasoning-only
    // models, transient upstream hiccups). Retry once before showing an error.
    if (!answerText.trim()) {
      console.warn('[Main] provider returned an empty answer — retrying once');
      await aiProviderManager.generateResponseStream(
        `${prompt}\n\nIMPORTANT: your previous reply was empty. Write the final answer now — no preamble, no reasoning, no acknowledgement.`,
        modelId,
        onChunk,
      );
    }

    clearTimeout(watchdog);
    settled = true;
    const finalAnswer = finalizeAnswer(true);
    if (finalAnswer.error) {
      send('ai-response-error', { id: request.id, error: finalAnswer.error });
      return { ok: false, error: finalAnswer.error, code: 'EMPTY_RESPONSE' };
    }
    send('ai-response-end', { id: request.id });
    return { ok: true };
  } catch (error) {
    clearTimeout(watchdog);
    settled = true;
    const message = sanitizeProviderMessage(error instanceof Error ? error.message : String(error));
    console.error('[Main] ask failed:', message);
    finalizeAnswer(false, message);
    send('ai-response-error', { id: request.id, error: message });
    return { ok: false, error: message, code: 'PROVIDER_ERROR' };
  }
}

/** Max screenshots kept in context; oldest are dropped past this. */
const MAX_SCREENSHOTS = 10;

// ---------------------------------------------------------------------------
// Screenshots
// ---------------------------------------------------------------------------
async function captureScreen(): Promise<string | null> {
  const display = screen.getPrimaryDisplay();
  const maxWidth = 1600;
  const scale = Math.min(1, maxWidth / (display.size.width * display.scaleFactor));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(display.size.width * display.scaleFactor * scale),
      height: Math.round(display.size.height * display.scaleFactor * scale),
    },
  });
  const source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
  if (!source || source.thumbnail.isEmpty()) return null;
  const dataUrl = source.thumbnail.toDataURL();
  screenshots.push(dataUrl);
  if (screenshots.length > MAX_SCREENSHOTS) screenshots = screenshots.slice(-MAX_SCREENSHOTS);
  send('screenshots-update', { count: screenshots.length });
  return dataUrl;
}

function deleteLastScreenshot(): void {
  const removed = screenshots.pop();
  send('screenshots-update', { count: screenshots.length });
  if (!removed) {
    toast('No screenshots to delete', 'info');
  } else if (screenshots.length === 0) {
    toast('Last screenshot deleted — none left', 'info');
  } else {
    toast(`Screenshot deleted (${screenshots.length} left)`, 'info');
  }
}

// ---------------------------------------------------------------------------
// Shortcuts
// ---------------------------------------------------------------------------
function registerShortcuts() {
  const registered: string[] = [];
  const failed: string[] = [];
  const bind = (accelerator: string, handler: () => void) => {
    try {
      if (globalShortcut.isRegistered(accelerator)) {
        globalShortcut.unregister(accelerator);
      }
      const ok = globalShortcut.register(accelerator, handler);
      if (ok) {
        registered.push(accelerator);
      } else {
        failed.push(accelerator);
        console.warn('[Main] shortcut unavailable:', accelerator);
      }
    } catch (err) {
      failed.push(accelerator);
      console.warn('[Main] shortcut error', accelerator, err);
    }
  };

  bind('CommandOrControl+Enter', () => command({ type: 'answer' }));
  bind('CommandOrControl+Shift+Enter', () => command({ type: 'analyse-screen' }));
  bind('CommandOrControl+Alt+Enter', () => command({ type: 'open-chat' }));
  bind('CommandOrControl+R', () => command({ type: 'reset-context' }));
  bind('CommandOrControl+H', () => {
    void captureScreen().then((shot) => {
      if (shot) {
        toast(`Screenshot captured (${screenshots.length}/${MAX_SCREENSHOTS}) — used by Analyse Screen`, 'info');
      } else {
        toast('Screen capture failed', 'error');
      }
    });
  });
  bind('CommandOrControl+Delete', () => {
    deleteLastScreenshot();
  });
  bind('CommandOrControl+\\', () => toggleVisibility('Ctrl+\\ hotkey'));
  bind('CommandOrControl+Q', () => {
    lastQuitAt = Date.now();
    app.quit();
  });
  bind('CommandOrControl+Shift+Alt+O', () => {
    if (!lastQuitAt || Date.now() - lastQuitAt < 30 * 60 * 1000) {
      showWindow();
    }
  });
  bind('CommandOrControl+Shift+Up', () => command({ type: 'scroll', direction: 'up' }));
  bind('CommandOrControl+Shift+Down', () => command({ type: 'scroll', direction: 'down' }));
  bind('CommandOrControl+Shift+Left', () => command({ type: 'scroll', direction: 'left' }));
  bind('CommandOrControl+Shift+Right', () => command({ type: 'scroll', direction: 'right' }));
  bind('CommandOrControl+Left', () => command({ type: 'move', delta: -40 }));
  bind('CommandOrControl+Right', () => command({ type: 'move', delta: 40 }));
  bind('CommandOrControl+[', () => command({ type: 'opacity', delta: -0.05 }));
  bind('CommandOrControl+]', () => command({ type: 'opacity', delta: 0.05 }));
  bind('CommandOrControl+Shift+L', () => command({ type: 'toggle-listening' }));
  // Panic key: instantly hide the overlay and stop capture (screen-share scare).
  bind('CommandOrControl+Shift+H', () => {
    isListening = false;
    if (autoAnswerTimer) {
      clearTimeout(autoAnswerTimer);
      autoAnswerTimer = null;
    }
    command({ type: 'panic' });
    hideOverlay('panic key Ctrl+Shift+H');
  });
  bind('CommandOrControl+Shift+T', () => {
    if (isListening) {
      void whisperTranscriber.forceTranscribe().then(() => {
        toast('Manual transcription triggered', 'info');
      }).catch((err) => {
        toast(`Force transcribe failed: ${err?.message || err}`, 'error');
      });
    } else {
      toast('Start listening first (Ctrl+Shift+L)', 'error');
    }
  });

  // ========== NEW ENHANCED SHORTCUTS ==========

  // Panic mode - instant hide + stop capture
  bind('CommandOrControl+Shift+P', () => {
    stealthManager.panicMode(mainWindow!);
    isListening = false;
    if (autoAnswerTimer) { clearTimeout(autoAnswerTimer); autoAnswerTimer = null; }
    whisperTranscriber.resetTranscriptState();
    command({ type: 'panic' });
    hideOverlay('panic key Ctrl+Shift+P');
  });

  // Cycle answer style profiles
  bind('CommandOrControl+Shift+S', () => {
    command({ type: 'cycle-answer-style' });
  });

  // Toggle verbosity
  bind('CommandOrControl+Shift+V', () => {
    command({ type: 'toggle-verbosity' });
  });

  // Read screen (targeted)
  bind('CommandOrControl+Shift+R', () => {
    command({ type: 'read-screen-targeted' });
  });

  // Toggle auto-answer
  bind('CommandOrControl+Shift+A', () => {
    const settings = currentSettings();
    settingsManager.updateSettings({ autoAnswer: !settings.autoAnswer });
    toast(`Auto-answer ${settings.autoAnswer ? 'disabled' : 'enabled'}`, 'info');
  });

  // Quick monitor switch
  bind('CommandOrControl+Shift+M', () => {
    command({ type: 'cycle-monitor' });
  });

  // Coach console toggle
  bind('CommandOrControl+Shift+C', () => {
    command({ type: 'toggle-coach-console' });
  });

  console.log(
    `[Main] global shortcuts registered: ${registered.length}/${registered.length + failed.length}` +
      (failed.length ? ` — unavailable: ${failed.join(', ')}` : ''),
  );
  if (failed.length) {
    toast(
      `Some shortcuts are already taken by another app: ${failed.join(', ')}. ` +
        'Close the conflicting app (or change the binding) and restart.',
      'error',
    );
  }
}

function showWindow() {
  if (!mainWindow) return;
  if (!mainWindow.isVisible()) mainWindow.showInactive();
  applyStealth();
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function setupIPC() {
  ipcMain.handle('get-settings', () => currentSettings());

  ipcMain.handle('update-settings', (_event, partial: Partial<Settings>) => {
    settingsManager.updateSettings(partial);
    const settings = currentSettings();

    whisperTranscriber.updateSettings(settings);
    aiProviderManager.updateSettings(settings);
    contextManager.updateSettings(settings);

    if (partial.windowOpacity !== undefined || partial.alwaysOnTop !== undefined || partial.undetectableMode !== undefined || partial.invisibleOnScreenShare !== undefined) {
      applyStealth();
    }

    send('settings-update', settings);
    return settings;
  });

  ipcMain.handle('get-available-models', () => aiProviderManager.getAvailableModels());

  ipcMain.handle('get-vision-capable-models', () => aiProviderManager.getVisionCapableModels());

  ipcMain.handle('add-custom-model', (_event, model: AIModel) => {
    settingsManager.addCustomModel(model);
    aiProviderManager.updateSettings(currentSettings());
    send('settings-update', currentSettings());
  });

  ipcMain.handle('remove-custom-model', (_event, modelId: string) => {
    settingsManager.removeCustomModel(modelId);
    aiProviderManager.updateSettings(currentSettings());
    send('settings-update', currentSettings());
  });

  ipcMain.handle('test-model', async (_event, { modelId, prompt }: { modelId: string; prompt: string }) => {
    try {
      const res = await aiProviderManager.testModel(modelId, prompt || 'Reply with exactly: OK');
      return { success: true, response: res.text };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('test-transcription', async () => {
    try {
      return await whisperTranscriber.testApiConnection();
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Audio ---------------------------------------------------------------
  // NOTE: get-audio-devices is handled in Enhanced Features section below
  // with AudioCaptureManager.getAvailableDevices()

  ipcMain.handle('get-loopback-source', async () => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    const primary = sources[0];
    return primary ? { id: primary.id, name: primary.name } : null;
  });

  ipcMain.on('audio-chunk', (_event, pcm: ArrayBuffer) => {
    if (!isListening) return;
    void whisperTranscriber.processAudio(Buffer.from(pcm));
  });

  ipcMain.handle('start-listening', async () => {
    try {
      await whisperTranscriber.initialize();
      whisperTranscriber.resetTranscriptState();
      lastAnsweredTranscriptIndex = 0;
      pendingAutoQuestionNorm = '';
      isListening = true;
      listeningStartedAt = Date.now();
      send('ui-command', { type: 'listening', active: true });
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      isListening = false;
      toast(`Transcription unavailable: ${message}`, 'error');
      return { success: false, error: message };
    }
  });

  ipcMain.handle('stop-listening', () => {
    isListening = false;
    if (autoAnswerTimer) {
      clearTimeout(autoAnswerTimer);
      autoAnswerTimer = null;
    }
    pendingAutoQuestionNorm = '';
    lastAnsweredTranscriptIndex = 0;
    whisperTranscriber.resetTranscriptState();
    send('ui-command', { type: 'listening', active: false });
  });

  // Manual transcription trigger - forces transcription of current buffer
  ipcMain.handle('force-transcribe', async () => {
    if (!isListening) {
      return { success: false, error: 'Not listening. Start listening first.' };
    }
    try {
      await whisperTranscriber.forceTranscribe();
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, error: message };
    }
  });

  // AI ------------------------------------------------------------------
  ipcMain.handle('ask', async (_event, request: AskRequest) => {
    return handleAsk(request);
  });

  ipcMain.on('cancel-ask', () => {
    whisperTranscriber; // no-op placeholder; streaming cannot be aborted mid-flight
  });

  // Screenshots ---------------------------------------------------------
  ipcMain.handle('capture-screen', async () => {
    const shot = await captureScreen();
    if (!shot) toast('Screen capture failed', 'error');
    return shot;
  });

  ipcMain.handle('get-screenshots', () => screenshots);

  ipcMain.handle('delete-screenshot', () => {
    deleteLastScreenshot();
  });

  // Window / UI ---------------------------------------------------------
  ipcMain.on('set-ignore-mouse', (_event, ignore: boolean) => {
    mainWindow?.setIgnoreMouseEvents(ignore, { forward: true });
  });

  ipcMain.on('set-opacity', (_event, value: number) => {
    const settings = currentSettings();
    const next = clamp(settings.windowOpacity + value, 0.2, 1);
    settingsManager.updateSettings({ windowOpacity: next });
    mainWindow?.setOpacity(next);
    send('settings-update', { windowOpacity: next });
  });

  ipcMain.on('move-x', (_event, delta: number) => {
    const settings = currentSettings();
    const limit = maxHorizontalOffset();
    const next = clamp(settings.windowOffsetX + delta, -limit, limit);
    settingsManager.updateSettings({ windowOffsetX: next });
    send('settings-update', { windowOffsetX: next });
  });

  ipcMain.on('toggle-dashboard', () => command({ type: 'toggle-dashboard' }));
  ipcMain.on('show-window', () => showWindow());
  ipcMain.on('hide-window', () => hideOverlay('renderer hideWindow()'));
  ipcMain.on('quit-app', () => app.quit());

  ipcMain.on('clear-transcript', () => {
    currentTranscript = [];
    answerLog = [];
    screenshots = [];
    lastInterviewerQuestion = '';
    lastInterviewerQuestionTime = 0;
    lastAutoAnswerNorm = '';
    lastAutoAnswerAt = 0;
    pendingAutoQuestionNorm = '';
    recentAnswerTexts = [];
    lastAnsweredTranscriptIndex = 0;
    if (autoAnswerTimer) {
      clearTimeout(autoAnswerTimer);
      autoAnswerTimer = null;
    }
    questionCounter = 0;
    whisperTranscriber?.resetTranscriptState();
    send('transcript-update', []);
    send('screenshots-update', { count: 0 });
    if (bridgeActive && bridge) bridge.broadcastState();
  });

  // Files ---------------------------------------------------------------
  ipcMain.handle('pick-file', async (_event, { kind }: { kind: 'resume' | 'job-description' }) => {
    const result = await dialog.showOpenDialog({
      title: kind === 'resume' ? 'Select resume' : 'Select job description',
      properties: ['openFile'],
      filters: [
        { name: 'Documents', extensions: ['pdf', 'docx', 'doc', 'txt', 'md'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('read-text-file', async (_event, filePath: string) => {
    try {
      if (filePath.toLowerCase().endsWith('.pdf')) {
        // pdf-parse v1 (pdfjs 1.10) works in Node; the v2 build needs DOM
        // globals (DOMMatrix/ImageData) that the main process does not have.
        const pdfParse = require('pdf-parse/lib/pdf-parse.js');
        const data = await pdfParse(fs.readFileSync(filePath));
        return String(data.text || '');
      }
      if (filePath.toLowerCase().endsWith('.docx')) {
        const mammoth = require('mammoth');
        const result = await mammoth.extractRawText({ path: filePath });
        return String(result.value || '');
      }
      return fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      console.error('[Main] read-text-file failed:', error);
      return '';
    }
  });

  ipcMain.handle('get-app-version', () => app.getVersion());

  ipcMain.handle('export-transcript', async (_event, text: string) => {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const result = await dialog.showSaveDialog({
        title: 'Save interview transcript',
        defaultPath: path.join(app.getPath('documents'), `interview-transcript-${stamp}.txt`),
        filters: [{ name: 'Text', extensions: ['txt'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false };
      fs.writeFileSync(result.filePath, String(text || ''), 'utf8');
      return { ok: true, path: result.filePath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Coach bridge (LAN) — InterviewClaudePilte additions
  ipcMain.handle('getBridgeStatus', () => (bridge ? bridge.status() : emptyBridgeStatus()));

  ipcMain.handle('startBridge', async () => {
    if (!bridge) return emptyBridgeStatus();
    const status = await bridge.start();
    bridgeActive = status.running;
    return status;
  });

  ipcMain.handle('stopBridge', async () => {
    if (!bridge) return emptyBridgeStatus();
    const status = await bridge.stop();
    bridgeActive = false;
    return status;
  });

  // One-click unblock for the most common "phone can't reach the console on
  // the same Wi-Fi" cause: Windows Defender Firewall silently dropping inbound
  // TCP for this app. Adds a private-profile inbound rule via an elevated
  // netsh (a UAC prompt is shown; the user may cancel, in which case we return
  // the manual command). Failure NEVER throws — the renderer shows the text.
  ipcMain.handle('allowBridgeFirewall', async (): Promise<{ ok: boolean; error?: string }> => {
    const port = currentSettings().coachPort || 47821;
    const ps =
      `$ErrorActionPreference = 'Stop'; ` +
      `try { ` +
      `Start-Process netsh -Verb RunAs -Wait -ArgumentList 'advfirewall','firewall','add','rule','name="InterviewClaudePilte Coach Bridge"','dir=in','action=allow','protocol=TCP','localport=${port}','profile=private' | Out-Null; ` +
      `exit 0 ` +
      `} catch { exit 1 }`;
    const manual =
      `Run this in an elevated PowerShell: netsh advfirewall firewall add rule name="InterviewClaudePilte Coach Bridge" dir=in action=allow protocol=TCP localport=${port} profile=private`;
    return new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps],
        { windowsHide: true, timeout: 60000 },
        (error, _stdout, stderr) => {
          if (!error) return resolve({ ok: true });
          const detail = (stderr || error.message || '').trim().slice(0, 300);
          resolve({
            ok: false,
            error:
              `Firewall rule not added${detail ? ` (${detail})` : ''} — UAC may have been cancelled or blocked. ` +
              manual,
          });
        },
      );
    });
  });

  ipcMain.on('sendCoachHint', (_event, text: string) => {
    const trimmed = String(text || '').trim().slice(0, 2000);
    if (!trimmed || !bridgeActive || !bridge) return;
    bridge.broadcast({
      type: 'hint',
      text: trimmed,
      by: currentSettings().coachDisplayName || 'Candidate',
    });
  });

  ipcMain.on('sendCoachChat', (_event, text: string) => {
    const trimmed = String(text || '').trim().slice(0, 2000);
    if (!trimmed || !bridgeActive || !bridge) return;
    bridge.broadcast({
      type: 'chat',
      text: trimmed,
      by: currentSettings().coachDisplayName || 'Candidate',
    });
  });

  ipcMain.on(
    'pushCoachEdit',
    (_event, action: 'add' | 'update' | 'delete', segment: TranscriptSegment) => {
      applyCoachTranscriptEdit(action, segment);
    },
  );

  // ============================================================
  // ENHANCED FEATURES IPC HANDLERS (Phase 1)
  // ============================================================

  // Audio device management
  ipcMain.handle('get-audio-devices', async () => {
    return AudioCaptureManager.getAvailableDevices();
  });

  ipcMain.handle('set-audio-device', async (_event, { deviceId, loopback }: { deviceId: string; loopback: boolean }) => {
    const settings = currentSettings();
    settingsManager.updateSettings({ audioDeviceId: deviceId, audioSourceMode: loopback ? 'loopback' : 'input' });

    // Reinitialize audio capture
    audioCaptureManager.updateConfig({ deviceId, loopback });
    audioCaptureManager.stop();
    await audioCaptureManager.start();

    return { success: true };
  });

  // Audio capture mode
  ipcMain.handle('get-audio-mode', () => {
    return audioCaptureManager.getCurrentMode();
  });

  // Screen reading
  ipcMain.handle('read-screen', async (_event, options?: { targetApp?: string; monitorId?: string }) => {
    try {
      const result = await screenReader.readTargetWindow(options);
      return { success: true, ...result };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('get-screen-windows', async () => {
    return screenReader.getCapturableWindows();
  });

  ipcMain.handle('set-screen-target-monitor', (_event, monitorId: string) => {
    screenReader.setTargetMonitor(monitorId);
    return { success: true };
  });

  ipcMain.handle('set-screen-target-app', (_event, appName: string | null) => {
    screenReader.setTargetApp(appName);
    return { success: true };
  });

  // Stealth management
  ipcMain.handle('apply-stealth', async () => {
    if (!mainWindow) return { success: false, error: 'No window' };
    const result = await stealthManager.applyStealth(mainWindow, currentSettings());
    return result;
  });

  ipcMain.handle('remove-stealth', async () => {
    if (!mainWindow) return { success: false, error: 'No window' };
    const success = await stealthManager.removeStealth(mainWindow);
    return { success };
  });

  ipcMain.handle('panic-mode', async () => {
    if (!mainWindow) return { success: false };
    console.log('[Main] overlay hidden — panic-mode IPC');
    await stealthManager.panicMode(mainWindow);
    isListening = false;
    if (autoAnswerTimer) { clearTimeout(autoAnswerTimer); autoAnswerTimer = null; }
    whisperTranscriber.resetTranscriptState();
    send('ui-command', { type: 'panic' });
    return { success: true };
  });

  // The renderer's panic button/hotkey invokes this channel; without a handler
  // the promise rejected and panic mode looked "active" while nothing hid.
  ipcMain.handle('trigger-panic', async () => {
    if (!mainWindow) return { success: false };
    console.log('[Main] overlay hidden — trigger-panic IPC');
    await stealthManager.panicMode(mainWindow);
    isListening = false;
    if (autoAnswerTimer) { clearTimeout(autoAnswerTimer); autoAnswerTimer = null; }
    whisperTranscriber.resetTranscriptState();
    send('ui-command', { type: 'panic' });
    return { success: true };
  });

  // Multi-monitor info
  ipcMain.handle('get-monitors', () => {
    return screen.getAllDisplays().map(d => ({
      id: d.id,
      name: d.label,
      bounds: d.bounds,
      workArea: d.workArea,
      scaleFactor: d.scaleFactor,
      isPrimary: d.id === screen.getPrimaryDisplay().id,
    }));
  });

  ipcMain.handle('set-interview-monitor', (_event, monitorId: string) => {
    settingsManager.updateSettings({ interviewMonitorId: monitorId });
    return { success: true };
  });

  ipcMain.handle('set-coding-monitor', (_event, monitorId: string) => {
    settingsManager.updateSettings({ codingMonitorId: monitorId });
    screenReader.setTargetMonitor(monitorId);
    return { success: true };
  });

  // Session recording
  ipcMain.handle('start-session-recording', async () => {
    // Would integrate with SessionRecorder
    return { success: true, sessionId: `sess_${Date.now()}` };
  });

  ipcMain.handle('stop-session-recording', async () => {
    // Would integrate with SessionRecorder
    return { success: true, sessionId: '' };
  });

  // OCR/Accessibility availability checks
  ipcMain.handle('check-ocr-available', () => {
    return { available: screenReader.isOCRAvailable() };
  });

  ipcMain.handle('check-accessibility-available', () => {
    return { available: screenReader.isAccessibilityAvailable() };
  });

  // Desktop capturer audio chunk (from renderer)
  ipcMain.on('desktop-capturer-audio-chunk', (_event, pcm: ArrayBuffer) => {
    audioCaptureManager.handleDesktopCapturerChunk(Buffer.from(pcm));
  });

  ipcMain.on('desktop-capturer-ready', () => {
    audioCaptureManager.notifyDesktopCapturerReady();
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function initializeManagers() {
  settingsManager = new SettingsManager();
  const settings = settingsManager.getSettings();

  // --- Audio Capture Manager ---
  // Real capture happens in the renderer: it opens Windows system audio with
  // getDisplayMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } } })
  // and streams 16 kHz PCM to main over `desktop-capturer-audio-chunk`.
  // This manager owns mode selection and device enumeration.
  try {
    audioCaptureManager = new AudioCaptureManager({
      sampleRate: 16000,
      channels: 1,
      bitDepth: 16,
      loopback: true,
      deviceId: settings.audioDeviceId,
    });
    await audioCaptureManager.initialize();
    const mode = audioCaptureManager.getCurrentMode();
    console.log('[Main] Audio capture:', mode.deviceName || mode.type);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn('[Main] Audio capture manager failed, using renderer loopback:', message);
    audioCaptureManager = new AudioCaptureManager({
      sampleRate: 16000,
      channels: 1,
      bitDepth: 16,
      loopback: true,
      deviceId: settings.audioDeviceId,
    });
  }

  audioCaptureManager.on('data', ({ timestamp, pcm }) => {
    if (!isListening) return;

    // Process through whisper transcriber
    whisperTranscriber.processAudio(pcm);

    // Also emit audio level for UI
    const level = calculateAudioLevel(pcm);
    send('audio-level', level);
  });

  audioCaptureManager.on('error', (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[AudioManager] Error:', message);
    toast(`Audio capture error: ${message}`, 'error');
  });

  audioCaptureManager.on('desktopCapturerRequired', () => {
    // Signal renderer to start desktopCapturer
    send('ui-command', { type: 'start-desktop-capturer' });
  });

  audioCaptureManager.on('desktopCapturerReady', () => {
    console.log('[Main] Desktop capturer ready');
  });

  audioCaptureManager.on('allMethodsFailed', () => {
    isListening = false;
    send('ui-command', { type: 'listening', active: false });
    toast('All audio capture methods failed. Check audio settings.', 'error');
  });

  // --- Speaker Diarization ---
  speakerDiarizer = new SpeakerDiarizer();
  await speakerDiarizer.initialize();

  // --- Screen Reader (with fallback) ---
  let useNativeScreenReader = false;
  try {
    screenReader = new ScreenReader();
    await screenReader.initialize();
    useNativeScreenReader = screenReader.isOCRAvailable() || screenReader.isAccessibilityAvailable();
    console.log(
      '[Main] Screen reader:',
      screenReader.isOCRAvailable() ? 'Tesseract OCR ready' : 'OCR unavailable (clipboard fallback only)',
    );
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn('[Main] Native screen reader failed, using fallback:', message);
    const { FallbackScreenReader } = require('scripts/fallback-native');
    screenReader = new FallbackScreenReader();
    await screenReader.initialize();
    useNativeScreenReader = false;
    console.log('[Main] Screen reader: fallback (desktopCapturer only)');
  }

  // --- Enhanced Stealth Manager (with fallback) ---
  let useNativeStealth = false;
  try {
    stealthManager = new StealthManager();
    const nativeLoaded = stealthManager.loadNativeModules();
    useNativeStealth = nativeLoaded.windows || nativeLoaded.mac;
    console.log('[Main] Native stealth modules:', useNativeStealth ? 'loaded' : 'not available (using fallback)');
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn('[Main] Native stealth modules failed to load, using fallback:', message);
    stealthManager = new FallbackStealthManager();
  }

  whisperTranscriber = new WhisperTranscriber(settings);
  whisperTranscriber.onTranscript = (segment) => {
    pushTranscript(segment);
    const latest = currentSettings();
    if ((latest.autoTriggerAI || latest.autoAnswer) && segment.isFinal) {
      // Only auto-answer if segment is from interviewer (or unknown with diarization)
      if (segment.speaker === 'interviewer' || segment.speaker === 'system') {
        const text = segment.text.trim();
        if (!text || BACKCHANNEL.test(text)) return;
        pendingAutoQuestionNorm = normalizeForMatch(text);
        scheduleAutoAnswer();
      }
    }
  };
  whisperTranscriber.onStatus = (status) => send('whisper-status', status);

  // Link diarizer to whisper transcriber
  whisperTranscriber.setDiarizer?.(speakerDiarizer);

  aiProviderManager = new AIProviderManager(settings);
  // stealthManager already created above
  contextManager = new ContextManager(settings);

  // Coach bridge (LAN) — InterviewClaudePilte additions. The hub starts only
  // when the user enables it (or presses the button in the overlay); it then
  // serves the Coach Console to devices on the local network.
  bridge = new BridgeServer(
    {
      getSettings: () => ({
        candidateName: currentSettings().candidateName,
        companyName: currentSettings().companyName,
        answerTone: currentSettings().answerTone,
        autoAnswer: currentSettings().autoAnswer,
        sessionLimitMinutes: currentSettings().sessionLimitMinutes,
        sessionStartedAt: currentSettings().sessionStartedAt,
        selectedModel: currentSettings().selectedModel,
        listening: isListening,
      }),
      getTranscript: () => currentTranscript.slice(-200),
      getAnswers: () => answerLog.slice(-200),
      getModels: (): PublicModel[] =>
        aiProviderManager.getAvailableModels().map((m) => ({
          id: m.id,
          name: m.name,
          // ids look like `openai:gpt-4o` / `custom:foo` — the prefix is the provider.
          provider: m.id.split(':')[0] || 'custom',
        })),
      getVersion: () => app.getVersion(),
      getAppName: () => 'InterviewClaudePilte',
      sendToCandidate: handleCoachCommand,
    },
    settings.coachPort,
  );

  // Update whisper transcriber with diarizer
  whisperTranscriber.setDiarizer?.(speakerDiarizer);

  // Pick a usable model if the saved one is not available.
  const available = aiProviderManager.getAvailableModels();
  const saved = settingsManager.getSettings().selectedModel;
  const savedUsable = saved && available.some((m) => m.id === saved);
  if (!savedUsable) {
    const next = available[0]?.id ?? '';
    if (next !== saved) {
      settingsManager.updateSettings({ selectedModel: next });
      aiProviderManager.updateSettings(currentSettings());
    }
  }

  try {
    await whisperTranscriber.initialize();
  } catch (error) {
    console.error('[Main] Whisper init failed (will retry on listen):', error);
  }
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.interviewclaudepilte.app');
  await initializeManagers();
  createOverlayWindow();
  createTray();
  setupIPC();
  registerShortcuts();

  const settings = currentSettings();
  app.setLoginItemSettings({ openAtLogin: settings.autoStart });

  // Auto-start the coach bridge if the user left it enabled.
  if (settings.coachEnabled && bridge) {
    bridge
      .start()
      .then((status) => {
        bridgeActive = status.running;
        if (status.running) {
          console.log(`[Main] Coach bridge listening on ${status.primaryUrl} (PIN ${status.pin ?? 'shown in overlay'})`);
        }
      })
      .catch((err) => console.error('[Main] Coach bridge failed to start:', err));
  }

  // Keep the overlay aligned with the primary display when it changes.
  onDisplayMetricsChanged = (_event: any, display: any, _changedMetrics: string[]) => {
    if (!mainWindow) return;
    const primaryDisplay = screen.getPrimaryDisplay();
    mainWindow.setBounds({ x: primaryDisplay.workArea.x, y: primaryDisplay.workArea.y, ...primaryDisplay.workAreaSize });
  };
  screen.on('display-metrics-changed', onDisplayMetricsChanged);

  console.log('[Main] ready — overlay window created');
});

app.on('window-all-closed', () => {
  // Keep running in tray unless the user quits explicitly.
});

app.on('will-quit', async () => {
  globalShortcut.unregisterAll();
  // Clean up display metrics listener
  if (onDisplayMetricsChanged) {
    screen.removeListener('display-metrics-changed', onDisplayMetricsChanged);
    onDisplayMetricsChanged = null;
  }
  
  // Stop coach bridge
  if (bridge) {
    await bridge.stop();
  }
  
  // Shutdown whisper transcriber
  if (whisperTranscriber) {
    await whisperTranscriber.shutdown();
  }
  
  // Stop listening if active
  if (isListening) {
    isListening = false;
  }
});

app.on('second-instance', () => {
  showWindow();
});
