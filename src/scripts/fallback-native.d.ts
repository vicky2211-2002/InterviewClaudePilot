import { EventEmitter } from 'events';

declare module 'scripts/fallback-native' {
  export class FallbackStealthManager {
    isWindows: boolean;
    isMacOS: boolean;
    isLinux: boolean;
    constructor();
    setWindowCaptureExclusion(window: Electron.BrowserWindow, exclude: boolean): Promise<boolean>;
    setDWMExclusion(window: Electron.BrowserWindow, cloak: boolean): Promise<boolean>;
    setWindowExStyle(window: Electron.BrowserWindow, applyStealth: boolean): Promise<boolean>;
    setClickThrough(window: Electron.BrowserWindow, enable: boolean): Promise<boolean>;
    setWindowOpacity(window: Electron.BrowserWindow, opacity: number): Promise<boolean>;
    applyStealth(window: Electron.BrowserWindow, settings: any): Promise<{ success: boolean; methods: string[] }>;
    removeStealth(window: Electron.BrowserWindow): Promise<boolean>;
    panicMode(window: Electron.BrowserWindow): Promise<void>;
    loadNativeModules(): { windows: boolean; mac: boolean };
  }

  export class FallbackAudioCaptureManager extends EventEmitter {
    constructor(config?: any);
    initialize(): Promise<any>;
    start(): Promise<void>;
    stop(): void;
    isActive(): boolean;
    getCurrentMode(): any;
    getConfig(): any;
    updateConfig(config: any): void;
    static getAvailableDevices(): Promise<Array<{ id: string; name: string; type: string; isDefault: boolean }>>;
    on(event: 'data', callback: (chunk: { timestamp: number; pcm: Buffer }) => void): this;
    on(event: 'error', callback: (err: Error) => void): this;
    on(event: 'fallbackRequired', callback: () => void): this;
    on(event: 'desktopCapturerRequired', callback: () => void): this;
    on(event: 'desktopCapturerReady', callback: () => void): this;
    notifyDesktopCapturerReady(): void;
    handleDesktopCapturerChunk(pcm: Buffer): void;
  }

  export class FallbackScreenReader {
    constructor();
    initialize(): Promise<void>;
    setTargetMonitor(displayId: string): void;
    setTargetApp(appName: string | null): void;
    readTargetWindow(options?: { targetApp?: string; monitorId?: string }): Promise<{
      text: string;
      source: 'ocr' | 'accessibility' | 'clipboard';
      bounds: { x: number; y: number; width: number; height: number };
      appName: string;
      windowTitle: string;
      timestamp: number;
    }>;
    getCapturableWindows(): Promise<Array<{
      id: string;
      name: string;
      appName: string;
      bounds: { x: number; y: number; width: number; height: number };
      displayId: string;
    }>>;
    getLastResult(): any | null;
    isOCRAvailable(): boolean;
    isAccessibilityAvailable(): boolean;
  }
}