import { useEffect, useState, useCallback, useRef } from 'react';
import type { TranscriptSegment, Settings, ElectronAPI } from '@shared/types';

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

const electronAPI = window.electronAPI;

// ============================================================================
// PANIC MODE HOOK
// ============================================================================

export function usePanicMode() {
  const [isPanicMode, setIsPanicMode] = useState(false);
  const previousState = useRef<{ visible: boolean; listening: boolean }>({ visible: true, listening: false });
  
  const triggerPanic = useCallback(async () => {
    try {
      // Store current state
      previousState.current = { visible: true, listening: false }; // Will be updated by main
      
      // Trigger panic via main process
      await electronAPI.ipcRenderer.invoke('trigger-panic');
      
      setIsPanicMode(true);
      
      // Show subtle notification
      // In a real implementation, this would show a minimal "Paused" indicator
    } catch (error) {
      console.error('Panic mode failed:', error);
    }
  }, []);
  
  const exitPanic = useCallback(async () => {
    try {
      // Restore stealth
      await electronAPI.ipcRenderer.invoke('apply-stealth');
      
      setIsPanicMode(false);
    } catch (error) {
      console.error('Exit panic failed:', error);
    }
  }, []);
  
  // Listen for panic command from main (global shortcut)
  useEffect(() => {
    const unsubscribe = electronAPI.onUiCommand((cmd: any) => {
      if (cmd.type === 'panic') {
        setIsPanicMode(true);
        // Hide all UI elements
        document.body.classList.add('panic-mode');
      }
    });
    
    return unsubscribe;
  }, []);
  
  return {
    isPanicMode,
    triggerPanic,
    exitPanic,
  };
}

// ============================================================================
// ANSWER STYLE PROFILES HOOK
// ============================================================================

export interface AnswerStyleProfile {
  id: string;
  name: string;
  systemPromptTemplate: string;
  maxTokens: number;
  temperature: number;
  structureHints: string[];
  verbosity: 'terse' | 'balanced' | 'verbose';
}

const BUILT_IN_PROFILES: AnswerStyleProfile[] = [
  {
    id: 'professional',
    name: 'Professional',
    systemPromptTemplate: 'You are a polished, interview-ready candidate. Use structured answers with clear examples.',
    maxTokens: 800,
    temperature: 0.3,
    structureHints: ['STAR', 'Structured'],
    verbosity: 'balanced',
  },
  {
    id: 'senior-engineer',
    name: 'Senior Engineer',
    systemPromptTemplate: 'You are a senior engineer. Be concise, architectural, and cite specific technical decisions. No fluff.',
    maxTokens: 600,
    temperature: 0.2,
    structureHints: ['Architectural', 'Trade-offs', 'Metrics'],
    verbosity: 'terse',
  },
  {
    id: 'behavioral',
    name: 'Behavioral/STAR',
    systemPromptTemplate: 'Use STAR method (Situation, Task, Action, Result) for every behavioral question. Specific metrics required.',
    maxTokens: 1000,
    temperature: 0.4,
    structureHints: ['STAR', 'Metrics', 'Story'],
    verbosity: 'verbose',
  },
  {
    id: 'technical',
    name: 'Technical Deep-Dive',
    systemPromptTemplate: 'You are a technical expert. Provide deep technical answers with code snippets, complexity analysis, and alternatives.',
    maxTokens: 1200,
    temperature: 0.3,
    structureHints: ['Code', 'Complexity', 'Alternatives'],
    verbosity: 'balanced',
  },
  {
    id: 'system-design',
    name: 'System Design',
    systemPromptTemplate: 'You are a system design expert. Structure answers: Requirements → Architecture → Components → Scaling → Trade-offs.',
    maxTokens: 1500,
    temperature: 0.3,
    structureHints: ['Requirements', 'Architecture', 'Scaling', 'Trade-offs'],
    verbosity: 'verbose',
  },
  {
    id: 'code-review',
    name: 'Code Review',
    systemPromptTemplate: 'You are a senior reviewer. Identify bugs, suggest improvements, praise good patterns. Be constructive.',
    maxTokens: 800,
    temperature: 0.2,
    structureHints: ['Bugs', 'Improvements', 'Praise'],
    verbosity: 'balanced',
  },
];

export function useAnswerStyleProfiles() {
  const [profiles, setProfiles] = useState<AnswerStyleProfile[]>(BUILT_IN_PROFILES);
  const [selectedProfileId, setSelectedProfileId] = useState('professional');
  const [customProfiles, setCustomProfiles] = useState<AnswerStyleProfile[]>([]);
  
  const allProfiles = [...profiles, ...customProfiles];
  const selectedProfile = allProfiles.find(p => p.id === selectedProfileId) || profiles[0];
  
  const selectProfile = useCallback((profileId: string) => {
    setSelectedProfileId(profileId);
    // Notify main process to update settings
    window.electronAPI?.updateSettings?.({ selectedAnswerStyleProfile: profileId });
  }, []);
  
  const cycleProfile = useCallback((direction: 'next' | 'prev' = 'next') => {
    const currentIndex = allProfiles.findIndex(p => p.id === selectedProfileId);
    const nextIndex = direction === 'next' 
      ? (currentIndex + 1) % allProfiles.length 
      : (currentIndex - 1 + allProfiles.length) % allProfiles.length;
    selectProfile(allProfiles[nextIndex].id);
  }, [allProfiles, selectedProfileId, selectProfile]);
  
  const addCustomProfile = useCallback((profile: Omit<AnswerStyleProfile, 'id'>) => {
    const newProfile: AnswerStyleProfile = {
      ...profile,
      id: `custom-${Date.now()}`,
    };
    setCustomProfiles(prev => [...prev, newProfile]);
    selectProfile(newProfile.id);
  }, [selectProfile]);
  
  const updateProfile = useCallback((profileId: string, updates: Partial<AnswerStyleProfile>) => {
    setCustomProfiles(prev => prev.map(p => 
      p.id === profileId ? { ...p, ...updates } : p
    ));
  }, []);
  
  const deleteProfile = useCallback((profileId: string) => {
    if (profiles.some(p => p.id === profileId)) {
      // Can't delete built-in
      return false;
    }
    setCustomProfiles(prev => prev.filter(p => p.id !== profileId));
    if (selectedProfileId === profileId) {
      selectProfile(profiles[0].id);
    }
    return true;
  }, [profiles, selectProfile]);
  
  return {
    profiles: allProfiles,
    builtInProfiles: profiles,
    customProfiles,
    selectedProfile,
    selectedProfileId,
    selectProfile,
    cycleProfile,
    addCustomProfile,
    updateProfile,
    deleteProfile,
  };
}

// ============================================================================
// SCREEN READING HOOK
// ============================================================================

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

export function useScreenReader() {
  const [isReading, setIsReading] = useState(false);
  const [lastResult, setLastResult] = useState<ScreenReadResult | null>(null);
  const [availableWindows, setAvailableWindows] = useState<TargetWindow[]>([]);
  const [targetMonitor, setTargetMonitor] = useState<string | null>(null);
  const [targetApp, setTargetApp] = useState<string | null>(null);
  const [isOCRAvailable, setIsOCRAvailable] = useState(false);
  const [isAccessibilityAvailable, setIsAccessibilityAvailable] = useState(false);
  
  useEffect(() => {
    // Check capabilities
    electronAPI.ipcRenderer.invoke('read-screen', {}).then((result: any) => {
      // Just to trigger capability check
    }).catch(() => {});
    
    // Get available windows
    refreshWindows();
    
    // Check capabilities
    checkCapabilities();
  }, []);
  
  const checkCapabilities = useCallback(async () => {
    try {
      const ocr = await electronAPI.ipcRenderer.invoke('check-ocr-available');
      setIsOCRAvailable(typeof ocr === 'boolean' ? ocr : !!ocr?.available);
    } catch {}
    
    try {
      const a11y = await electronAPI.ipcRenderer.invoke('check-accessibility-available');
      setIsAccessibilityAvailable(typeof a11y === 'boolean' ? a11y : !!a11y?.available);
    } catch {}
  }, []);
  
  const refreshWindows = useCallback(async () => {
    try {
      const windows = await electronAPI.ipcRenderer.invoke('get-screen-windows');
      setAvailableWindows(windows);
    } catch (error) {
      console.error('Failed to get windows:', error);
    }
  }, []);
  
  const readScreen = useCallback(async (options?: { 
    targetApp?: string; 
    monitorId?: string;
  }) => {
    setIsReading(true);
    try {
      const result = await electronAPI.ipcRenderer.invoke('read-screen', options);
      if (result.success) {
        setLastResult(result);
        return result;
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      console.error('Screen read failed:', error);
      throw error;
    } finally {
      setIsReading(false);
    }
  }, []);
  
  const setMonitor = useCallback((monitorId: string | null) => {
    setTargetMonitor(monitorId);
    electronAPI.ipcRenderer.invoke('set-screen-target-monitor', monitorId);
  }, []);
  
  const setApp = useCallback((appName: string | null) => {
    setTargetApp(appName);
    electronAPI.ipcRenderer.invoke('set-screen-target-app', appName);
  }, []);
  
  const autoDetectCodingWindow = useCallback(async () => {
    // Find coding-related windows
    const codingWindows = availableWindows.filter(w => 
      ['code', 'visual studio code', 'intellij', 'pycharm', 'webstorm', 'leetcode', 'hackerrank', 'codesignal', 'coderpad']
        .some(a => w.name.toLowerCase().includes(a) || w.appName.toLowerCase().includes(a))
    );
    
    if (codingWindows.length > 0) {
      setTargetApp(codingWindows[0].appName);
      return codingWindows[0];
    }
    return null;
  }, [availableWindows]);
  
  return {
    isReading,
    lastResult,
    availableWindows,
    targetMonitor,
    targetApp,
    isOCRAvailable,
    isAccessibilityAvailable,
    readScreen,
    setMonitor,
    setApp,
    refreshWindows,
    autoDetectCodingWindow,
    setLastResult,
  };
}

// ============================================================================
// MULTI-MONITOR HOOK
// ============================================================================

export interface MonitorInfo {
  id: string;
  name: string;
  bounds: { x: number; y: number; width: number; height: number };
  workArea: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
  isPrimary: boolean;
}

export function useMultiMonitor() {
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [interviewMonitorId, setInterviewMonitorId] = useState<string | null>(null);
  const [codingMonitorId, setCodingMonitorId] = useState<string | null>(null);
  
  useEffect(() => {
    loadMonitors();
    
    // Listen for monitor changes
    const unsubscribe = electronAPI.onUiCommand((cmd: any) => {
      if (cmd.type === 'monitors-changed') {
        loadMonitors();
      }
    });
    
    return unsubscribe;
  }, []);
  
  const loadMonitors = useCallback(async () => {
    try {
      const mons = await electronAPI.ipcRenderer.invoke('get-monitors');
      setMonitors(mons);
      
      // Auto-assign if not set
      if (!interviewMonitorId && mons.length > 0) {
        const primary = mons.find((m: any) => m.isPrimary) || mons[0];
        setInterviewMonitorId(primary.id);
      }
      if (!codingMonitorId && mons.length > 1) {
        const secondary = mons.find((m: any) => !m.isPrimary) || mons[1];
        setCodingMonitorId(secondary.id);
      }
    } catch (error) {
      console.error('Failed to load monitors:', error);
    }
  }, [interviewMonitorId, codingMonitorId]);
  
  const setInterviewMonitor = useCallback((monitorId: string) => {
    setInterviewMonitorId(monitorId);
    electronAPI.ipcRenderer.invoke('set-interview-monitor', monitorId);
  }, []);
  
  const setCodingMonitor = useCallback((monitorId: string) => {
    setCodingMonitorId(monitorId);
    electronAPI.ipcRenderer.invoke('set-coding-monitor', monitorId);
  }, []);
  
  const cycleMonitor = useCallback(() => {
    if (monitors.length < 2) return;
    const currentIndex = monitors.findIndex(m => m.id === interviewMonitorId);
    const nextIndex = (currentIndex + 1) % monitors.length;
    setInterviewMonitor(monitors[nextIndex].id);
  }, [monitors, interviewMonitorId]);
  
  const getInterviewMonitor = () => monitors.find(m => m.id === interviewMonitorId);
  const getCodingMonitor = () => monitors.find(m => m.id === codingMonitorId);
  
  return {
    monitors,
    interviewMonitorId,
    codingMonitorId,
    interviewMonitor: getInterviewMonitor(),
    codingMonitor: getCodingMonitor(),
    setInterviewMonitor,
    setCodingMonitor,
    cycleMonitor,
  };
}

// ============================================================================
// COACH CONSOLE HOOK
// ============================================================================

export interface CoachConsoleState {
  isActive: boolean;
  url: string | null;
  pin: string | null;
  qrCode: string | null;
  coaches: Array<{ id: string; name: string; connectedAt: number }>;
  hints: Array<{ text: string; by: string; timestamp: number }>;
  chat: Array<{ text: string; by: string; timestamp: number }>;
}

export function useCoachConsole(): {
  state: CoachConsoleState;
  startConsole: () => Promise<void>;
  stopConsole: () => Promise<void>;
  sendHint: (text: string) => void;
  sendChat: (text: string) => void;
} {
  const [state, setState] = useState<CoachConsoleState>({
    isActive: false,
    url: null,
    pin: null,
    qrCode: null,
    coaches: [],
    hints: [],
    chat: [],
  });
  
  const startConsole = useCallback(async () => {
    try {
      const result = await electronAPI.ipcRenderer.invoke('startBridge');
      if (result.running) {
        setState(prev => ({
          ...prev,
          isActive: true,
          url: result.primaryUrl,
          pin: result.pin,
          qrCode: result.qrDataUrl,
        }));
      }
    } catch (error) {
      console.error('Failed to start coach console:', error);
    }
  }, []);
  
  const stopConsole = useCallback(async () => {
    try {
      await electronAPI.ipcRenderer.invoke('stopBridge');
      setState(prev => ({
        ...prev,
        isActive: false,
        url: null,
        pin: null,
        qrCode: null,
        coaches: [],
      }));
    } catch (error) {
      console.error('Failed to stop coach console:', error);
    }
  }, []);
  
  const sendHint = useCallback((text: string) => {
    electronAPI.sendCoachHint?.(text);
  }, []);
  
  const sendChat = useCallback((text: string) => {
    electronAPI.sendCoachChat?.(text);
  }, []);
  
  // Listen for coach events
  useEffect(() => {
    const unsubscribeHint = electronAPI.onCoachHint?.((text: string) => {
      setState(prev => ({
        ...prev,
        hints: [...prev.hints, { text, by: 'Coach', timestamp: Date.now() }],
      }));
    });
    
    const unsubscribeChat = electronAPI.onCoachChat?.((text: string) => {
      setState(prev => ({
        ...prev,
        chat: [...prev.chat, { text, by: 'Coach', timestamp: Date.now() }],
      }));
    });
    
    const unsubscribePresence = electronAPI.onCoachPresence?.((status: any) => {
      setState(prev => ({
        ...prev,
        coaches: status.coaches || [],
      }));
    });
    
    return () => {
      unsubscribeHint?.();
      unsubscribeChat?.();
      unsubscribePresence?.();
    };
  }, []);
  
  return {
    state,
    startConsole,
    stopConsole,
    sendHint,
    sendChat,
  };
}

// ============================================================================
// SESSION RECORDING HOOK
// ============================================================================

export interface SessionRecording {
  id: string;
  startedAt: number;
  endedAt?: number;
  candidateName: string;
  companyName: string;
  durationMinutes: number;
}

export function useSessionRecording() {
  const [isRecording, setIsRecording] = useState(false);
  const [currentSession, setCurrentSession] = useState<SessionRecording | null>(null);
  const [sessions, setSessions] = useState<SessionRecording[]>([]);
  
  const startRecording = useCallback(async () => {
    try {
      const result = await electronAPI.ipcRenderer.invoke('start-session-recording');
      if (result.success) {
        const session: SessionRecording = {
          id: result.sessionId,
          startedAt: Date.now(),
          candidateName: '', // Would come from settings
          companyName: '',
          durationMinutes: 0,
        };
        setCurrentSession(session);
        setIsRecording(true);
        return session;
      }
    } catch (error) {
      console.error('Failed to start recording:', error);
    }
    return null;
  }, []);
  
  const stopRecording = useCallback(async () => {
    if (!currentSession) return;
    
    try {
      const result = await electronAPI.ipcRenderer.invoke('stop-session-recording');
      if (result.success) {
        const endedSession = {
          ...currentSession,
          endedAt: Date.now(),
          durationMinutes: Math.round((Date.now() - currentSession.startedAt) / 60000),
        };
        setSessions(prev => [endedSession, ...prev]);
        setCurrentSession(null);
        setIsRecording(false);
        return endedSession;
      }
    } catch (error) {
      console.error('Failed to stop recording:', error);
    }
    return null;
  }, [currentSession]);
  
  const replaySession = useCallback(async (sessionId: string) => {
    // Would stream decrypted session data
    console.log('Replay session:', sessionId);
  }, []);
  
  return {
    isRecording,
    currentSession,
    sessions,
    startRecording,
    stopRecording,
    replaySession,
  };
}

// ============================================================================
// PANIC MODE HOOK (Enhanced)
// ============================================================================

export function useEnhancedPanicMode() {
  const [isPanicMode, setIsPanicMode] = useState(false);
  const previousStateRef = useRef<{ 
    listening: boolean; 
    overlayVisible: boolean;
    audioMode: string;
  }>({ listening: false, overlayVisible: true, audioMode: 'wasapi-loopback' });
  
  const triggerPanic = useCallback(async () => {
    try {
      // Store current state for recovery
      // In real implementation, get from main process state
      
      await electronAPI.ipcRenderer.invoke('trigger-panic');
      setIsPanicMode(true);
      document.body.classList.add('panic-mode');
    } catch (error) {
      console.error('Panic mode failed:', error);
    }
  }, []);
  
  const exitPanic = useCallback(async () => {
    try {
      await electronAPI.ipcRenderer.invoke('apply-stealth');
      setIsPanicMode(false);
      document.body.classList.remove('panic-mode');
    } catch (error) {
      console.error('Exit panic failed:', error);
    }
  }, []);
  
  // Listen for panic command
  useEffect(() => {
    const unsubscribe = electronAPI.onUiCommand?.((cmd: any) => {
      if (cmd.type === 'panic') {
        setIsPanicMode(true);
        document.body.classList.add('panic-mode');
      }
    });
    
    return unsubscribe;
  }, []);
  
  // Keyboard listener for panic hotkey (Cmd/Ctrl+Shift+P)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'P') {
        e.preventDefault();
        if (isPanicMode) exitPanic(); else triggerPanic();
      }
    };
    
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isPanicMode, triggerPanic, exitPanic]);
   
  return {
    isPanicMode,
    triggerPanic,
    exitPanic,
  };
}