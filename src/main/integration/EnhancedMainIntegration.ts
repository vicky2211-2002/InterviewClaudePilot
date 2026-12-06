/**
 * Enhanced Main Integration
 * 
 * This file shows how to integrate all the new Phase 1 components into main.ts
 * Copy the relevant sections into your main.ts
 */

import { app, BrowserWindow, globalShortcut, ipcMain, screen } from 'electron';
import { AudioCaptureManager } from '../audio/AudioCaptureManager';
import { SpeakerDiarizer } from '../whisper/SpeakerDiarizer';
import { ScreenReader } from '../screen/ScreenReader';
import { StealthManager } from '../stealth/StealthManager';
import { Settings } from '@shared/types';

// ============================================================================
// NEW INSTANCES (add to module scope with other managers)
// ============================================================================

let audioCaptureManager: AudioCaptureManager;
let speakerDiarizer: SpeakerDiarizer;
let screenReader: ScreenReader;
let stealthManager: StealthManager;

// Audio state
let isListening = false;
let currentTranscript: any[] = [];
let pendingAutoQuestionNorm = '';
let lastAnsweredTranscriptIndex = 0;
let autoAnswerTimer: NodeJS.Timeout | null = null;
let autoAnswerInFlight = false;
let lastAutoAnswerNorm = '';
let lastAutoAnswerAt = 0;

// ============================================================================
// INITIALIZATION (add to initializeManagers)
// ============================================================================

async function initializeEnhancedManagers(): Promise<void> {
  const settings = settingsManager.getSettings();
  
  // --- Audio Capture Manager (WASAPI with fallbacks) ---
  audioCaptureManager = new AudioCaptureManager({
    sampleRate: 16000,
    channels: 1,
    bitDepth: 16,
    loopback: true,
    deviceId: settings.audioDeviceId,
  });
  
  audioCaptureManager.on('data', ({ timestamp, pcm }) => {
    if (!isListening) return;
    
    // Process through whisper transcriber
    whisperTranscriber.processAudio(pcm);
    
    // Also emit audio level for UI
    const level = calculateAudioLevel(pcm);
    send('audio-level', level);
  });
  
  audioCaptureManager.on('error', (err) => {
    console.error('[AudioManager] Error:', err);
    toast(`Audio capture error: ${err.message}`, 'error');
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
  
  // --- Screen Reader ---
  screenReader = new ScreenReader();
  await screenReader.initialize();
  
  // --- Enhanced Stealth Manager ---
  stealthManager = new StealthManager();
  stealthManager.loadNativeModules();
  
  // Update whisper transcriber with diarizer
  whisperTranscriber.setDiarizer?.(speakerDiarizer);
  
  // Configure whisper transcriber with enhanced settings
  whisperTranscriber.onTranscript = (segment) => {
    pushTranscript(segment);
    
    // Enhanced auto-answer with diarization awareness
    const latest = currentSettings();
    if ((latest.autoTriggerAI || latest.autoAnswer) && segment.isFinal) {
      // Only auto-answer if segment is from interviewer
      if (segment.speaker === 'interviewer' || segment.speaker === 'unknown') {
        const text = segment.text.trim();
        if (!text) return;
        
        // Check for backchannel
        if (BACKCHANNEL.test(text)) return;
        
        pendingAutoQuestionNorm = normalizeForMatch(text);
        scheduleAutoAnswer();
      }
    }
  };
  
  // --- IPC Handlers for new features ---
  setupEnhancedIPC();
  
  // --- Global Shortcuts (Enhanced) ---
  registerEnhancedShortcuts();
  
  // --- Apply stealth on window creation ---
  applyEnhancedStealth();
}

// ============================================================================
// IPC HANDLERS (add to setupIPC)
// ============================================================================

function setupEnhancedIPC(): void {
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
  
  ipcMain.handle('set-screen-target', (_event, { monitorId, appName }: { monitorId?: string; appName?: string }) => {
    if (monitorId) screenReader.setTargetMonitor(monitorId);
    if (appName) screenReader.setTargetApp(appName);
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
    if (!mainWindow) return { success: false, error: 'No window' };
    await stealthManager.panicMode(mainWindow);
    isListening = false;
    if (autoAnswerTimer) { clearTimeout(autoAnswerTimer); autoAnswerTimer = null; }
    whisperTranscriber.resetTranscriptState();
    send('ui-command', { type: 'panic' });
    return { success: true };
  });
  
  // Screen reader target
  ipcMain.handle('set-screen-target-monitor', (_event, monitorId: string) => {
    screenReader.setTargetMonitor(monitorId);
    return { success: true };
  });
  
  ipcMain.handle('set-screen-target-app', (_event, appName: string | null) => {
    screenReader.setTargetApp(appName);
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
  
  // Panic mode
  ipcMain.handle('trigger-panic', async () => {
    if (!mainWindow) return { success: false };
    await stealthManager.panicMode(mainWindow);
    isListening = false;
    if (autoAnswerTimer) { clearTimeout(autoAnswerTimer); autoAnswerTimer = null; }
    whisperTranscriber.resetTranscriptState();
    send('ui-command', { type: 'panic' });
    return { success: true };
  });
  
  // Desktop capturer audio chunk (from renderer)
  ipcMain.on('desktop-capturer-audio-chunk', (_event, pcm: ArrayBuffer) => {
    audioCaptureManager.handleDesktopCapturerChunk(Buffer.from(pcm));
  });
  
  ipcMain.on('desktop-capturer-ready', () => {
    audioCaptureManager.notifyDesktopCapturerReady();
  });
}

// ============================================================================
// GLOBAL SHORTCUTS (Enhanced)
// ============================================================================

function registerEnhancedShortcuts(): void {
  const bind = (accelerator: string, handler: () => void) => {
    try {
      const ok = globalShortcut.register(accelerator, handler);
      if (!ok) {
        console.warn('[Main] shortcut unavailable:', accelerator);
        toast(`Shortcut ${accelerator} is unavailable`, 'error');
      }
    } catch (err) {
      console.warn('[Main] shortcut error', accelerator, err);
    }
  };
  
  // Existing shortcuts...
  bind('CommandOrControl+Enter', () => command({ type: 'answer' }));
  bind('CommandOrControl+Shift+Enter', () => command({ type: 'analyse-screen' }));
  bind('CommandOrControl+Alt+Enter', () => command({ type: 'open-chat' }));
  bind('CommandOrControl+R', () => command({ type: 'reset-context' }));
  bind('CommandOrControl+H', () => {
    captureScreen().then((shot) => {
      if (shot) toast(`Screenshot captured (${screenshots.length}/${MAX_SCREENSHOTS})`, 'info');
      else toast('Screen capture failed', 'error');
    });
  });
  bind('CommandOrControl+Delete', () => deleteLastScreenshot());
  bind('CommandOrControl+\\', () => toggleVisibility());
  bind('CommandOrControl+Q', () => { lastQuitAt = Date.now(); app.quit(); });
  bind('CommandOrControl+Shift+Alt+O', () => {
    if (!lastQuitAt || Date.now() - lastQuitAt < 30 * 60 * 1000) showWindow();
  });
  
  // Movement
  bind('CommandOrControl+Left', () => command({ type: 'move', delta: -40 }));
  bind('CommandOrControl+Right', () => command({ type: 'move', delta: 40 }));
  bind('CommandOrControl+Shift+Left', () => command({ type: 'scroll', direction: 'left' }));
  bind('CommandOrControl+Shift+Right', () => command({ type: 'scroll', direction: 'right' }));
  bind('CommandOrControl+Shift+Up', () => command({ type: 'scroll', direction: 'up' }));
  bind('CommandOrControl+Shift+Down', () => command({ type: 'scroll', direction: 'down' }));
  
  // Opacity
  bind('CommandOrControl+[', () => command({ type: 'opacity', delta: -0.05 }));
  bind('CommandOrControl+]', () => command({ type: 'opacity', delta: 0.05 }));
  
  // Listening toggle
  bind('CommandOrControl+Shift+L', () => command({ type: 'toggle-listening' }));
  
  // Force transcribe
  bind('CommandOrControl+Shift+T', () => {
    if (isListening) {
      whisperTranscriber.forceTranscribe().then(() => {
        toast('Manual transcription triggered', 'info');
      }).catch((err) => toast(`Force transcribe failed: ${err}`, 'error'));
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
    mainWindow?.hide();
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
}

// ============================================================================
// STEALTH APPLICATION
// ============================================================================

async function applyEnhancedStealth(): Promise<void> {
  if (!mainWindow) return;
  
  const result = await stealthManager.applyStealth(mainWindow, currentSettings());
  console.log('[Main] Stealth applied:', result.methods.join(', '));
  
  // Re-apply on settings change
  ipcMain.on('settings-update', async () => {
    if (mainWindow) {
      await stealthManager.applyStealth(mainWindow, currentSettings());
    }
  });
}

// ============================================================================
// AUDIO LEVEL CALCULATION
// ============================================================================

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

// ============================================================================
// BACKCHANNEL DETECTION (existing)
// ============================================================================

const BACKCHANNEL = /^(ok|okay|yeah|yep|yes|no|right|sure|mm+|hmm+|uh huh|uh-huh|got it|i see|alright|great|good|perfect|thanks|thank you|hello|hi|hey|so|and|well|let me see|one moment)[.!?,\s]*$/i;

// ============================================================================
// EXPORTS FOR USE IN MAIN.TS
// ============================================================================

export {
  initializeEnhancedManagers,
  setupEnhancedIPC,
  registerEnhancedShortcuts,
  applyEnhancedStealth,
  audioCaptureManager,
  speakerDiarizer,
  screenReader,
  stealthManager,
  isListening,
  currentTranscript,
  pendingAutoQuestionNorm,
  lastAnsweredTranscriptIndex,
  autoAnswerTimer,
  autoAnswerInFlight,
  lastAutoAnswerNorm,
  lastAutoAnswerAt,
};