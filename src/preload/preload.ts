import { contextBridge, ipcRenderer } from 'electron';
import type {
  AIModel,
  AIModelOption,
  AskRequest,
  AudioDevice,
  Settings,
  TranscriptSegment,
  UiCommand,
  WhisperStatus,
  VisionCapableModel,
  AudioDevice as SharedAudioDevice,
  AudioCaptureMode,
  ScreenReadResult,
  TargetWindow,
  MonitorInfo,
  SessionRecording,
  DiarizationResult,
  AnswerStyleProfile,
} from './types';
import type { BridgeStatus } from '../shared/bridge';

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api = {
  // Settings
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('get-settings'),
  updateSettings: (settings: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('update-settings', settings),
  onSettingsUpdate: (cb: (settings: Partial<Settings>) => void) => subscribe('settings-update', cb),

  // Models
  getAvailableModels: (): Promise<AIModelOption[]> => ipcRenderer.invoke('get-available-models'),
  getVisionCapableModels: (): Promise<VisionCapableModel[]> => ipcRenderer.invoke('get-vision-capable-models'),
  addCustomModel: (model: AIModel): Promise<void> => ipcRenderer.invoke('add-custom-model', model),
  removeCustomModel: (modelId: string): Promise<void> => ipcRenderer.invoke('remove-custom-model', modelId),
  testModel: (modelId: string, prompt: string) => ipcRenderer.invoke('test-model', { modelId, prompt }),
  testTranscription: () => ipcRenderer.invoke('test-transcription'),

  // Audio
  getAudioDevices: (): Promise<SharedAudioDevice[]> => ipcRenderer.invoke('get-audio-devices'),
  getLoopbackSource: () => ipcRenderer.invoke('get-loopback-source'),
  sendAudioChunk: (pcm: ArrayBuffer) => ipcRenderer.send('audio-chunk', pcm),
  startListening: () => ipcRenderer.invoke('start-listening'),
  stopListening: () => ipcRenderer.invoke('stop-listening'),
  forceTranscribe: () => ipcRenderer.invoke('force-transcribe'),
  onTranscript: (cb: (segments: TranscriptSegment[]) => void) => subscribe('transcript-update', cb),
  onAudioLevel: (cb: (level: number) => void) => subscribe('audio-level', cb),
  onWhisperStatus: (cb: (status: WhisperStatus) => void) => subscribe('whisper-status', cb),
  getAudioMode: () => ipcRenderer.invoke('get-audio-mode'),
  setAudioDevice: (deviceId: string, loopback: boolean) => ipcRenderer.invoke('set-audio-device', { deviceId, loopback }),

  // AI
  ask: (request: AskRequest): Promise<{ ok: boolean; error?: string; code?: string }> => ipcRenderer.invoke('ask', request),
  cancelAsk: () => ipcRenderer.send('cancel-ask'),
  onAnswerChunk: (cb: (p: { id: string; chunk: string }) => void) => subscribe('ai-response-chunk', cb),
  onAnswerEnd: (cb: (p: { id: string; tokensUsed?: number }) => void) => subscribe('ai-response-end', cb),
  onAnswerError: (cb: (payload: { id: string; error: string }) => void) => subscribe('ai-response-error', cb),

  // Screenshots
  captureScreen: (): Promise<void> => ipcRenderer.invoke('capture-screen'),
  getScreenshots: (): Promise<string[]> => ipcRenderer.invoke('get-screenshots'),
  deleteLastScreenshot: (): Promise<void> => ipcRenderer.invoke('delete-screenshot'),
  onScreenshots: (cb: (info: { count: number }) => void) => subscribe('screenshots-update', cb),

  // UI
  onUiCommand: (cb: (command: UiCommand) => void) => subscribe('ui-command', cb),
  onToast: (cb: (payload: { message: string; kind?: 'info' | 'error' | 'success' }) => void) => subscribe('toast', cb),
  setIgnoreMouse: (ignore: boolean) => ipcRenderer.send('set-ignore-mouse', ignore),
  setOpacity: (opacity: number) => ipcRenderer.send('set-opacity', opacity),
  moveX: (delta: number) => ipcRenderer.send('move-x', delta),
  toggleDashboard: () => ipcRenderer.send('toggle-dashboard'),
  hideWindow: () => ipcRenderer.send('hide-window'),
  showWindow: () => ipcRenderer.send('show-window'),
  quitApp: () => ipcRenderer.send('quit-app'),
  clearTranscript: () => ipcRenderer.send('clear-transcript'),

  // Files
  pickFile: (kind: 'resume' | 'job-description'): Promise<string | null> => ipcRenderer.invoke('pick-file', { kind }),
  readTextFile: (filePath: string): Promise<string> => ipcRenderer.invoke('read-text-file', filePath),

  // Misc
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('get-app-version'),
  exportTranscript: (text: string): Promise<{ ok: boolean; path?: string; error?: string }> =>
    ipcRenderer.invoke('export-transcript', text),

  // Coach bridge (LAN) — InterviewClaudePilte additions
  getBridgeStatus: (): Promise<BridgeStatus> => ipcRenderer.invoke('getBridgeStatus'),
  startBridge: (): Promise<BridgeStatus> => ipcRenderer.invoke('startBridge'),
  stopBridge: (): Promise<BridgeStatus> => ipcRenderer.invoke('stopBridge'),
  allowBridgeFirewall: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('allowBridgeFirewall'),
  sendCoachHint: (text: string) => ipcRenderer.send('sendCoachHint', text),
  sendCoachChat: (text: string) => ipcRenderer.send('sendCoachChat', text),
  onCoachHint: (callback: (text: string) => void) => subscribe('coach-hint', callback),
  onCoachChat: (callback: (text: string) => void) => subscribe('coach-chat', callback),
  onCoachPresence: (callback: (status: BridgeStatus) => void) => subscribe('coach-presence', callback),
  pushCoachEdit: (action: 'add' | 'update' | 'delete', segment: TranscriptSegment) =>
    ipcRenderer.send('pushCoachEdit', action, segment),
  onCoachEdit: (
    callback: (payload: { action: 'add' | 'update' | 'delete'; segment: TranscriptSegment }) => void,
  ) => subscribe('coach-edit', callback),

  // Enhanced Features (Phase 1)
  // Screen Reading
  readScreen: (options?: { targetApp?: string; monitorId?: string }) => ipcRenderer.invoke('read-screen', options),
  getScreenWindows: () => ipcRenderer.invoke('get-screen-windows'),
  setScreenTargetMonitor: (monitorId: string) => ipcRenderer.invoke('set-screen-target-monitor', monitorId),
  setScreenTargetApp: (appName: string | null) => ipcRenderer.invoke('set-screen-target-app', appName),

  // Stealth Management
  applyStealth: () => ipcRenderer.invoke('apply-stealth'),
  removeStealth: () => ipcRenderer.invoke('remove-stealth'),
  triggerPanic: () => ipcRenderer.invoke('trigger-panic'),

  // Multi-monitor
  getMonitors: () => ipcRenderer.invoke('get-monitors'),
  setInterviewMonitor: (monitorId: string) => ipcRenderer.invoke('set-interview-monitor', monitorId),
  setCodingMonitor: (monitorId: string) => ipcRenderer.invoke('set-coding-monitor', monitorId),

  // Session Recording
  startSessionRecording: () => ipcRenderer.invoke('start-session-recording'),
  stopSessionRecording: () => ipcRenderer.invoke('stop-session-recording'),
  replaySession: (sessionId: string, passphrase: string) => ipcRenderer.invoke('replay-session', { sessionId, passphrase }),
  deleteSession: (sessionId: string) => ipcRenderer.invoke('delete-session', sessionId),

  // Panic Mode
  triggerPanicMode: () => ipcRenderer.invoke('trigger-panic'),

  // Desktop capturer audio (from renderer)
  sendDesktopCapturerAudioChunk: (pcm: ArrayBuffer) => ipcRenderer.send('desktop-capturer-audio-chunk', pcm),
  notifyDesktopCapturerReady: () => ipcRenderer.send('desktop-capturer-ready'),

  // Multi-monitor info
  getMonitorsList: () => ipcRenderer.invoke('get-monitors'),
  setInterviewMonitorId: (monitorId: string) => ipcRenderer.invoke('set-interview-monitor', monitorId),
  setCodingMonitorId: (monitorId: string) => ipcRenderer.invoke('set-coding-monitor', monitorId),

  // IPC Renderer (for direct access)
  ipcRenderer: {
    invoke: (channel: string, ...args: any[]) => ipcRenderer.invoke(channel, ...args),
    send: (channel: string, ...args: any[]) => ipcRenderer.send(channel, ...args),
    on: (channel: string, listener: (...args: any[]) => void) => {
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    },
    removeListener: (channel: string, listener: (...args: any[]) => void) => {
      ipcRenderer.removeListener(channel, listener);
    },
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
