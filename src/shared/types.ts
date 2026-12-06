// Shared types between main, preload, and renderer processes

import type { AnswerTone, BridgeSnapshot, BridgeStatus, CoachPresence } from './bridge';

export interface AIModel {
  id: string;
  name: string;
  provider: AIProvider;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  enabled: boolean;
  maxTokens?: number;
  temperature?: number;
  // Model capabilities (user-declared)
  canCode?: boolean;        // C - coding, code generation, refactoring
  canText?: boolean;        // T - general text generation, chat
  canImage?: boolean;       // I - image upload, vision, multimodal
  canReason?: boolean;      // R - reasoning, chain-of-thought (optional)
}

export interface AnswerStyleProfile {
  id: string;
  name: string;
  systemPromptTemplate: string;
  maxTokens: number;
  temperature: number;
  structureHints: string[];
  verbosity: 'terse' | 'balanced' | 'verbose';
}

export interface ScreenReadResult {
  text: string;
  source: 'ocr' | 'accessibility' | 'clipboard';
  bounds: { x: number; y: number; width: number; height: number };
  appName: string;
  windowTitle: string;
  timestamp: number;
}

export interface TargetWindow {
  id: string;
  name: string;
  appName: string;
  bounds: { x: number; y: number; width: number; height: number };
  displayId: string;
}

export interface MonitorInfo {
  id: string;
  name: string;
  bounds: { x: number; y: number; width: number; height: number };
  workArea: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
  isPrimary: boolean;
}

export interface SessionRecording {
  id: string;
  startedAt: number;
  endedAt?: number;
  candidateName: string;
  companyName: string;
  durationMinutes: number;
}

export interface AudioDevice {
  /** Stable browser device id — must be passed to getUserMedia({deviceId}). */
  deviceId: string;
  name: string;
  isLoopback: boolean;
  isDefault: boolean;
  sampleRates: number[];
}

export interface AudioCaptureMode {
  type: 'wasapi-loopback' | 'wasapi-input' | 'desktop-capturer' | 'none';
  deviceId?: string;
  deviceName?: string;
  isDefault: boolean;
}

export interface DiarizationSegment {
  speaker: 'interviewer' | 'candidate' | 'unknown';
  startTime: number;
  endTime: number;
  confidence: number;
}

export interface DiarizationResult {
  segments: DiarizationSegment[];
  numSpeakers: number;
}

export type AIProvider = 'openai' | 'anthropic' | 'google' | 'nvidia' | 'custom';

export interface AIProviderConfig {
  name: string;
  models: AIModelOption[];
  requiresApiKey: boolean;
  baseUrl?: string;
}

export interface AIModelOption {
  id: string;
  name: string;
  description?: string;
  maxTokens?: number;
  supportsVision?: boolean;
}

export interface VisionCapableModel {
  id: string;
  name: string;
  provider: string;
}

export interface TranscriptionProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface TranscriptSegment {
  id: string;
  speaker: 'interviewer' | 'candidate' | 'system';
  text: string;
  timestamp: number;
  confidence?: number;
  isFinal: boolean;
}

export interface AIResponse {
  id: string;
  question: string;
  answer: string;
  model: string;
  timestamp: number;
  tokensUsed?: number;
  isStreaming?: boolean;
  kind?: 'answer' | 'chat' | 'screen';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  isStreaming?: boolean;
  error?: string;
}

export interface AudioDevice {
  /** Stable browser device id — must be passed to getUserMedia({deviceId}). */
  deviceId: string;
  name: string;
  isLoopback: boolean;
  isMicrophone: boolean;
}

/**
 * How "system audio" (the interviewer / call output) is captured.
 * - `loopback`: Electron desktopCapturer loopback of the default output — no
 *   cable required, but blocked by some Realtek / Intel SST laptops.
 * - `input`: capture a real input device (VB-Cable "CABLE Output", "Stereo Mix",
 *   or a USB interface). The meeting app must be routed into it.
 */
export type AudioSourceMode = 'loopback' | 'input';

export type DashboardTab = 'commands' | 'transcript' | 'coach' | 'session' | 'settings' | 'api';

export interface Settings {
  // General
  language: string;
  outputLanguage: string;
  theme: 'light' | 'dark' | 'system';
  autoStart: boolean;
  minimizeToTray: boolean;

  // Audio
  systemAudioEnabled: boolean;
  microphoneEnabled: boolean;
  audioDeviceId: string;
  microphoneDeviceId: string;
  sampleRate: number;
  /** Loopback (automatic) or capture a routed input device (VB-Cable / Stereo Mix). */
  audioSourceMode: AudioSourceMode;
  /** Input device id used when audioSourceMode === 'input' (e.g. CABLE Output). */
  systemInputDeviceId: string;
  /** Play the captured system audio back to the user's headphones so they can hear the call. */
  monitorAudioEnabled: boolean;
  /** Output device id for monitoring ('' = system default). */
  monitorOutputDeviceId: string;

  // AI Models
  selectedModel: string;
  customModels: AIModel[];
  nvidiaApiKey: string;
  openaiApiKey: string;
  anthropicApiKey: string;
  googleApiKey: string;
  customApiKey: string;
  customBaseUrl: string;
  /** Send screenshots to the model for screen analysis (requires a multimodal model). */
  screenVisionEnabled: boolean;
  /** Optional model id used ONLY for screen/vision requests (empty = same as answer model). */
  visionModel: string;
  temperature: number;
  maxTokens: number;
  autoTriggerAI: boolean;

  // Whisper
  whisperModel: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3';
  whisperLanguage: string;
  whisperDevice: 'cpu' | 'cuda' | 'auto';
  // Transcription provider: offline whisper.cpp, or an OpenAI-compatible
  // /audio/transcriptions API (whisper-1, Groq whisper-large-v3, …)
  transcriptionProvider: 'local' | 'api';
  transcriptionApiBaseUrl: string;
  transcriptionApiKey: string;
  transcriptionApiModel: string;
  transcriptionProfiles: TranscriptionProfile[];
  selectedTranscriptionProfile: string;
  // Transcription sensitivity (for meeting audio)
  transcriptionBufferMs: number; // Transcription window length in ms (2000-8000, default 3500)
  transcriptionSilenceThreshold: number; // Silence threshold (default 0.001)
  /**
   * Comma-separated names / jargon to bias speech-to-text ("Kubernetes, Kafka,
   * Shivani Babar, GenAI"). Huge accuracy win for names and niche tech terms.
   */
  transcriptionKeyterms: string;

  // Ultra Mode / Stealth
  ultraModeEnabled: boolean;
  undetectableMode: boolean;
  clickThroughEnabled: boolean;
  invisibleOnScreenShare: boolean;
  invisibleInTaskManager: boolean;
  hideFromAltTab: boolean;
  cursorUndetectability: boolean;

  // UI
  windowOpacity: number;
  windowOffsetX: number;
  windowSize: { width: number; height: number };
  windowPosition: { x: number; y: number };
  alwaysOnTop: boolean;

  // Shortcuts
  triggerShortcut: string;
  toggleListeningShortcut: string;
  toggleOverlayShortcut: string;

  // Context
  resumeText: string;
  resumeFileName: string;
  instructions: string;
  jobDescription: string;
  companyName: string;

  // Session (InterviewClaudePilte additions)
  candidateName: string;
  sessionId: string;
  sessionStartedAt: number | null;
  sessionLimitMinutes: number;
  answerTone: AnswerTone;
  /** Auto-answer on a finished interviewer question (same switch as autoTriggerAI). */
  autoAnswer: boolean;

  // Coach bridge (LAN)
  coachEnabled: boolean;
  coachPort: number;
  coachPin: string;
  coachDisplayName: string;
  /** Last AI feedback report, persisted so it survives a restart. */
  feedback: string;
  feedbackAt: number | null;

  // Enhanced Features (Phase 1)
  /** Selected answer style profile ID */
  selectedAnswerStyleProfile: string;
  /** How long answers should be (toggled live with Ctrl+Shift+V) */
  answerVerbosity: 'terse' | 'balanced' | 'verbose';
  /** Custom answer style profiles */
  answerStyleProfiles: AnswerStyleProfile[];
  /** Interview monitor ID for multi-monitor setup */
  interviewMonitorId: string;
  /** Coding monitor ID for multi-monitor setup */
  codingMonitorId: string;
  /** Enable local-first STT (whisper.cpp) */
  localSTTEnabled: boolean;
  /** Enable local-first LLM (llama.cpp) */
  localLLMEnabled: boolean;
  /** Path to local LLM model (llama.cpp) */
  llamaModelPath: string;
  /** Enable session recording */
  sessionRecordingEnabled: boolean;
  /** Enable Windows 10 fallback cloaking */
  win10FallbackCloaking: boolean;
  /** Enable panic mode hotkey */
  panicHotkeyEnabled: boolean;
}

export interface AppState {
  isListening: boolean;
  isProcessing: boolean;
  currentTranscript: TranscriptSegment[];
  aiResponses: AIResponse[];
  settings: Settings;
  connectionStatus: 'connected' | 'disconnected' | 'connecting';
  error: string | null;
}

/** Payload for a single answer/chat request. */
export interface AskRequest {
  id: string;
  mode: 'answer' | 'chat' | 'screen';
  question: string;
  /** Extra screenshots (data URLs) to attach for vision models. */
  images?: string[];
  /** Optional instruction template key for specialized interview scenarios. */
  instructionTemplate?: string;
}

export interface WhisperStatus {
  status: 'loading' | 'ready' | 'error' | 'transcribing';
  progress?: number;
  error?: string;
  model?: string;
}

export interface IPCChannels {
  // Main -> Renderer
  'transcript-update': TranscriptSegment[];
  'ai-response': AIResponse;
  'ai-response-chunk': { id: string; chunk: string };
  'ai-response-end': { id: string; tokensUsed?: number };
  'ai-response-error': { id: string; error: string };
  'ai-response-clear': void;
  'settings-update': Partial<Settings>;
  'status-update': { status: AppState['connectionStatus']; error?: string };
  'audio-level': number;
  'whisper-status': WhisperStatus;
  'available-models': AIModelOption[];
  'test-result': { modelId: string; success: boolean; response?: string; error?: string };
  'detection-event': { type: string; detail: string; timestamp: number };
  'ui-command': UiCommand;
  'screenshots-update': { count: number };
  'toast': { message: string; kind?: 'info' | 'error' | 'success' };

  // Renderer -> Main
  'start-listening': void;
  'stop-listening': void;
  'audio-chunk': ArrayBuffer;
  'trigger-ai': { question?: string; context?: string };
  'update-settings': Partial<Settings>;
  'get-settings': void;
  'get-available-models': void;
  'get-audio-devices': void;
  'add-custom-model': AIModel;
  'remove-custom-model': string;
  'test-model': { modelId: string; prompt: string };
  'test-transcription': void;
  'upload-resume': { filePath: string };
  'upload-job-description': { filePath: string };
  'pick-file': { kind: 'resume' | 'job-description' };
  'toggle-ultra-mode': boolean;
  'set-click-through': boolean;
  'set-ignore-mouse': boolean;
  'set-opacity': number;
  'move-x': number;
  'minimize-to-tray': void;
  'show-window': void;
  'hide-window': void;
  'toggle-dashboard': void;
  'quit-app': void;
  'clear-transcript': void;
  'capture-screen': void;
  'get-screenshots': void;
  'delete-screenshot': void;
  'delete-func': void;
  'ask': AskRequest;
  'cancel-ask': void;
  'get-loopback-source': void;
  'get-app-version': void;
  'read-text-file': string;
}

/** Commands pushed from main (global shortcuts / tray) to the renderer. */
export type UiCommand =
  | { type: 'toggle-dashboard' }
  | { type: 'open-chat' }
  | { type: 'close-chat' }
  | { type: 'answer' }
  | { type: 'analyse-screen' }
  | { type: 'reset-context' }
  | { type: 'answer-start'; id: string; mode: 'answer' | 'screen' }
  | { type: 'panic' }
  | { type: 'scroll'; direction: 'up' | 'down' | 'left' | 'right' }
  | { type: 'opacity'; delta: number }
  | { type: 'move'; delta: number }
  | { type: 'listening'; active: boolean }
  | { type: 'toggle-listening' }
  | { type: 'cycle-answer-style' }
  | { type: 'toggle-verbosity' }
  | { type: 'read-screen-targeted' }
  | { type: 'cycle-monitor' }
  | { type: 'toggle-coach-console' };

export interface ElectronAPI {
  // Settings
  getSettings: () => Promise<Settings>;
  updateSettings: (settings: Partial<Settings>) => Promise<Settings>;
  onSettingsUpdate: (callback: (settings: Partial<Settings>) => void) => () => void;

  // Models
  getAvailableModels: () => Promise<AIModelOption[]>;
  getVisionCapableModels: () => Promise<VisionCapableModel[]>;
  addCustomModel: (model: AIModel) => Promise<void>;
  removeCustomModel: (modelId: string) => Promise<void>;
  testModel: (modelId: string, prompt: string) => Promise<{ success: boolean; response?: string; error?: string }>;
  testTranscription: () => Promise<{ success: boolean; response?: string; error?: string }>;

  // Audio
  getAudioDevices: () => Promise<AudioDevice[]>;
  getLoopbackSource: () => Promise<{ id: string; name: string } | null>;
  sendAudioChunk: (pcm: ArrayBuffer) => void;
  startListening: () => Promise<{ success: boolean; error?: string }>;
  stopListening: () => Promise<void>;
  forceTranscribe: () => Promise<{ success: boolean; error?: string }>;
  onTranscript: (callback: (segments: TranscriptSegment[]) => void) => () => void;
  onAudioLevel: (callback: (level: number) => void) => () => void;
  onWhisperStatus: (callback: (status: WhisperStatus) => void) => () => void;

  // AI
  ask: (request: AskRequest) => Promise<{ ok: boolean; error?: string; code?: string }>;
  cancelAsk: () => void;
  onAnswerChunk: (callback: (payload: { id: string; chunk: string }) => void) => () => void;
  onAnswerEnd: (callback: (payload: { id: string; tokensUsed?: number }) => void) => () => void;
  onAnswerError: (callback: (payload: { id: string; error: string }) => void) => () => void;

  // Screenshots
  captureScreen: () => Promise<void>;
  getScreenshots: () => Promise<string[]>;
  deleteLastScreenshot: () => Promise<void>;
  onScreenshots: (callback: (info: { count: number }) => void) => () => void;

  // UI
  onUiCommand: (callback: (command: UiCommand) => void) => () => void;
  onToast: (callback: (payload: { message: string; kind?: 'info' | 'error' | 'success' }) => void) => () => void;
  setIgnoreMouse: (ignore: boolean) => void;
  setOpacity: (opacity: number) => void;
  moveX: (delta: number) => void;
  toggleDashboard: () => void;
  hideWindow: () => void;
  showWindow: () => void;
  quitApp: () => void;
  clearTranscript: () => void;

  // Files
  pickFile: (kind: 'resume' | 'job-description') => Promise<string | null>;
  readTextFile: (filePath: string) => Promise<string>;

  // Coach bridge (LAN) — InterviewClaudePilte additions
  getBridgeStatus: () => Promise<BridgeStatus>;
  startBridge: () => Promise<BridgeStatus>;
  stopBridge: () => Promise<BridgeStatus>;
  /** Add a private-profile inbound firewall rule for the bridge (UAC prompt). */
  allowBridgeFirewall: () => Promise<{ ok: boolean; error?: string }>;
  sendCoachHint: (text: string) => void;
  sendCoachChat: (text: string) => void;
  onCoachHint: (callback: (text: string) => void) => () => void;
  onCoachChat: (callback: (text: string) => void) => () => void;
  onCoachPresence: (callback: (status: BridgeStatus) => void) => () => void;
  /** Push a transcript segment (add / edit / delete) from the coach console. */
  pushCoachEdit: (action: 'add' | 'update' | 'delete', segment: TranscriptSegment) => void;
  onCoachEdit: (
    callback: (payload: { action: 'add' | 'update' | 'delete'; segment: TranscriptSegment }) => void,
  ) => () => void;

  // Misc
  getAppVersion: () => Promise<string>;
  /** Save the current transcript as a .txt file via a native save dialog. */
  exportTranscript: (text: string) => Promise<{ ok: boolean; path?: string; error?: string }>;

  // IPC Renderer (for direct access)
  ipcRenderer: {
    invoke: (channel: string, ...args: any[]) => Promise<any>;
    send: (channel: string, ...args: any[]) => void;
    on: (channel: string, listener: (...args: any[]) => void) => () => void;
    removeListener: (channel: string, listener: (...args: any[]) => void) => void;
  };
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
