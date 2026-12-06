import { EventEmitter } from 'events';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { app } from 'electron';
import { nativeAddonsDir } from '../paths';

export interface AudioDevice {
  id: string;
  name: string;
  isLoopback: boolean;
  isDefault: boolean;
  sampleRates: number[];
}

export interface AudioCaptureConfig {
  sampleRate: number;
  channels: number;
  bitDepth: number;
  loopback: boolean;
  deviceId?: string;
}

export interface AudioChunk {
  timestamp: number;
  pcm: Buffer; // 16-bit mono PCM at sampleRate
}

export class WASAPIAudioCapture extends EventEmitter {
  private nativeModule: any = null;
  private isCapturing = false;
  private config: AudioCaptureConfig;
  private fallbackMode = false;
  
  constructor(config: AudioCaptureConfig) {
    super();
    this.config = { ...config };
  }
  
  private loadNativeModule(): void {
    try {
      // Try to load native Node.js addon (built with cmake-js)
      // Provides: start(config), stop(), on('data', pcm), on('error', err), getDevices()
      const nativePath = path.join(__dirname, '../../native/wasapi.node');
      if (require('fs').existsSync(nativePath)) {
        this.nativeModule = require(nativePath);
        console.log('[WASAPI] Loaded native module from', nativePath);
        return;
      }
      
      // Try electron-audio-capture npm package as fallback
      const electronAudioCapture = require('electron-audio-capture');
      if (electronAudioCapture) {
        this.nativeModule = electronAudioCapture;
        console.log('[WASAPI] Loaded electron-audio-capture package');
        return;
      }
    } catch (e: unknown) {
      console.warn('[WASAPI] Native module not available:', e instanceof Error ? e.message : String(e));
    }
    
    this.nativeModule = null;
  }
  
  async start(): Promise<void> {
    if (this.isCapturing) return;
    
    if (this.nativeModule?.start) {
      try {
        this.nativeModule.start(this.config);
        
        if (this.nativeModule.on) {
          this.nativeModule.on('data', (pcm: Buffer) => {
            this.emit('data', { timestamp: Date.now(), pcm });
          });
          this.nativeModule.on('error', (err: Error) => {
            console.error('[WASAPI] Capture error:', err);
            this.emit('error', err);
          });
          this.nativeModule.on('deviceChanged', () => {
            console.warn('[WASAPI] Audio device changed, restarting...');
            this.restart();
          });
        }
        
        this.isCapturing = true;
        this.fallbackMode = false;
        console.log('[WASAPI] Started capture:', this.config);
        return;
      } catch (e: unknown) {
        console.error('[WASAPI] Native start failed, will use fallback:', e instanceof Error ? e.message : String(e));
        this.nativeModule = null;
      }
    }
    
    // Fallback to desktopCapturer (existing implementation)
    this.fallbackMode = true;
    await this.startFallback();
  }
  
  private async startFallback(): Promise<void> {
    if (this.isCapturing) return;
    
    const { desktopCapturer } = require('electron');
    
    try {
      const sources = await desktopCapturer.getSources({ 
        types: ['screen'],
        thumbnailSize: { width: 1, height: 1 } // minimal
      });
      
      if (!sources.length) throw new Error('No screen sources available');
      
      // Use the primary display
      const source = sources[0];
      
      // Create a stream to capture audio
      // Note: This requires the renderer to actually capture and send via IPC
      // The main process can't directly capture audio via desktopCapturer
      // This is a placeholder - actual fallback is handled in renderer
      
      console.warn('[WASAPI] Using desktopCapturer fallback - requires renderer cooperation');
      this.emit('fallbackRequired', { sourceId: source.id });
      
    } catch (e) {
      console.error('[WASAPI] Fallback failed:', e);
      this.emit('error', e);
    }
  }
  
  async restart(): Promise<void> {
    this.stop();
    await this.start();
  }
  
  stop(): void {
    if (!this.isCapturing) return;
    
    if (this.nativeModule?.stop) {
      try {
        this.nativeModule.stop();
      } catch (e) {
        console.error('[WASAPI] Stop error:', e);
      }
    }
    
    this.isCapturing = false;
    console.log('[WASAPI] Stopped capture');
  }
  
  isActive(): boolean {
    return this.isCapturing;
  }
  
  getConfig(): AudioCaptureConfig {
    return { ...this.config };
  }
  
  updateConfig(config: Partial<AudioCaptureConfig>): void {
    this.config = { ...this.config, ...config };
    if (this.isCapturing && !this.fallbackMode) {
      this.restart();
    }
  }
  
  static async getLoopbackDevices(): Promise<AudioDevice[]> {
    // This would be implemented in the native module
    // For now, return empty - devices enumerated in renderer
    return [];
  }
  
  static async getInputDevices(): Promise<AudioDevice[]> {
    // Input devices (microphones, VB-Cable, Stereo Mix, USB interfaces)
    return [];
  }
}

// Singleton manager for unified audio capture with fallback chain
export class AudioCaptureManager extends EventEmitter {
  private primaryCapture: WASAPIAudioCapture | null = null;
  private currentMode: 'wasapi' | 'fallback' | 'input' | 'none' = 'none';
  private config: AudioCaptureConfig;

  /**
   * True only when the native wasapi.node addon can actually deliver PCM to JS.
   *
   * The shipped addon exposes `new AudioCapture(config)` with start/stop but no
   * data callback, so it can never stream audio. Reporting `false` here keeps
   * the capture chain honest and routes audio through the renderer loopback
   * (getDisplayMedia) path, which does work on Windows.
   */
  static isNativeCaptureSupported(): boolean {
    try {
      const nativePath = path.join(nativeAddonsDir(), 'wasapi.node');
      if (!fs.existsSync(nativePath)) return false;
      const mod = require(nativePath);
      const Ctor = mod?.AudioCapture;
      if (typeof Ctor !== 'function') return false;
      // A streaming addon must expose a data callback on the prototype.
      const proto = Ctor.prototype ?? {};
      return typeof proto.onData === 'function' || typeof proto.on === 'function';
    } catch {
      return false;
    }
  }

  constructor(config: AudioCaptureConfig) {
    super();
    this.config = config;
  }
  
  async initialize(): Promise<void> {
    // Try WASAPI loopback first (best: no cable, works on locked-down laptops)
    try {
      this.primaryCapture = new WASAPIAudioCapture(this.config);
      await this.primaryCapture.start();
      this.currentMode = 'wasapi';
      this.pipeEvents(this.primaryCapture);
      console.log('[AudioManager] Initialized with WASAPI loopback');
      return;
    } catch (e: unknown) {
      console.warn('[AudioManager] WASAPI failed:', e instanceof Error ? e.message : String(e));
    }
    
    // Try input device capture (VB-Cable, Stereo Mix, USB interface)
    if (this.config.deviceId && !this.config.loopback) {
      try {
        // Would use same WASAPIAudioCapture with loopback=false
        this.currentMode = 'input';
        console.log('[AudioManager] Initialized with input device');
        return;
      } catch (e: unknown) {
        console.warn('[AudioManager] Input device failed:', e instanceof Error ? e.message : String(e));
      }
    }
    
    // Fallback: desktopCapturer (requires renderer cooperation)
    this.currentMode = 'fallback';
    console.warn('[AudioManager] Using desktopCapturer fallback');
    this.emit('fallbackRequired');
  }
  
  private pipeEvents(capture: WASAPIAudioCapture): void {
    capture.on('data', (chunk) => this.emit('data', chunk));
    capture.on('error', (err) => this.emit('error', err));
    capture.on('fallbackRequired', () => this.handleFallback());
  }
  
  private async handleFallback(): Promise<void> {
    console.warn('[AudioManager] Primary capture failed, attempting fallback...');
    this.emit('fallbackRequired');
  }
  
  async start(): Promise<void> {
    if (this.primaryCapture?.isActive()) return;
    await this.initialize();
  }
  
  stop(): void {
    this.primaryCapture?.stop();
    this.currentMode = 'none';
  }
  
  getMode(): string {
    return this.currentMode;
  }
  
  isActive(): boolean {
    return this.primaryCapture?.isActive() ?? false;
  }
  
  updateConfig(config: Partial<AudioCaptureConfig>): void {
    this.config = { ...this.config, ...config };
    if (this.primaryCapture) {
      this.primaryCapture.updateConfig(config);
    }
  }
  
  getConfig(): AudioCaptureConfig {
    return { ...this.config };
  }
}