import { EventEmitter } from 'events';
import { WASAPIAudioCapture, AudioCaptureConfig, AudioCaptureManager as WASAPIAudioCaptureManager } from './WASAPIAudioCapture';

export interface AudioCaptureMode {
  type: 'wasapi-loopback' | 'wasapi-input' | 'desktop-capturer' | 'none';
  deviceId?: string;
  deviceName?: string;
  isDefault: boolean;
}

export class AudioCaptureManager extends EventEmitter {
  private wasapiManager: WASAPIAudioCaptureManager | null = null;
  private currentMode: AudioCaptureMode = { type: 'none', isDefault: false };
  private config: AudioCaptureConfig;
  private fallbackChain: AudioCaptureMode[] = [];
  private isInitialized = false;
  
  constructor(config: Partial<AudioCaptureConfig> = {}) {
    super();
    this.config = { 
      sampleRate: 16000,
      channels: 1,
      bitDepth: 16,
      loopback: true,
      ...config,
    } as AudioCaptureConfig;
  }
  
  /**
   * Initialize audio capture with automatic fallback chain
   * Priority: WASAPI Loopback → WASAPI Input Device → Desktop Capturer
   */
  async initialize(): Promise<AudioCaptureMode> {
    if (this.isInitialized) return this.currentMode;
    
    console.log('[AudioManager] Initializing audio capture...');
    
    // Build fallback chain based on platform and available devices
    await this.buildFallbackChain();
    
    // Try each mode in order
    for (const mode of this.fallbackChain) {
      try {
        console.log(`[AudioManager] Trying ${mode.type}...`);
        await this.startMode(mode);
        this.currentMode = mode;
        this.isInitialized = true;
        console.log(`[AudioManager] Successfully initialized with ${mode.type}`);
        return mode;
      } catch (e) {
        console.warn(`[AudioManager] ${mode.type} failed:`, e);
        continue;
      }
    }
    
    throw new Error('All audio capture methods failed');
  }
  
  private async buildFallbackChain(): Promise<void> {
    this.fallbackChain = [];

    // 1. WASAPI Loopback — only when the native addon can actually stream PCM.
    //    The shipped wasapi.node exposes a class-based API but has no data
    //    callback, so it is skipped instead of silently producing silence.
    if (WASAPIAudioCaptureManager.isNativeCaptureSupported()) {
      this.fallbackChain.push({
        type: 'wasapi-loopback',
        isDefault: true,
        deviceName: 'System Audio (WASAPI Loopback)',
      });
    }

    // 2. WASAPI Input Device (VB-Cable, Stereo Mix, USB interface)
    // This would be populated from device enumeration
    // For now, add as option if user has configured a device
    if (this.config.deviceId && !this.config.loopback) {
      this.fallbackChain.push({
        type: 'wasapi-input',
        deviceId: this.config.deviceId,
        deviceName: `Input Device (${this.config.deviceId})`,
        isDefault: false,
      });
    }

    // 3. Renderer loopback (getDisplayMedia system audio). This is the path the
    //    overlay actually uses: the renderer captures Windows system audio and
    //    forwards PCM through the `desktop-capturer-audio-chunk` IPC channel.
    this.fallbackChain.push({
      type: 'desktop-capturer',
      isDefault: this.fallbackChain.length === 0,
      deviceName: 'Windows system audio (renderer loopback)',
    });
  }
  
  private async startMode(mode: AudioCaptureMode): Promise<void> {
    switch (mode.type) {
      case 'wasapi-loopback':
        this.wasapiManager = new WASAPIAudioCaptureManager({
          ...this.config,
          loopback: true,
        });
        await this.wasapiManager.initialize();
        this.pipeEvents(this.wasapiManager);
        break;
        
      case 'wasapi-input':
        if (!mode.deviceId) throw new Error('No input device specified');
        this.wasapiManager = new WASAPIAudioCaptureManager({
          ...this.config,
          loopback: false,
          deviceId: mode.deviceId,
        });
        await this.wasapiManager.initialize();
        this.pipeEvents(this.wasapiManager);
        break;
        
      case 'desktop-capturer':
        // The renderer performs the real capture (getDisplayMedia with
        // chromeMediaSource: 'desktop') and streams PCM to main over the
        // `desktop-capturer-audio-chunk` IPC channel. Ask it to start and
        // return immediately — no blocking handshake needed.
        this.emit('desktopCapturerRequired');
        break;
        
      default:
        throw new Error(`Unknown audio capture mode: ${mode.type}`);
    }
  }
  
  private pipeEvents(manager: WASAPIAudioCaptureManager): void {
    manager.on('data', (chunk) => this.emit('data', chunk));
    manager.on('error', (err) => this.emit('error', err));
    manager.on('fallbackRequired', () => this.handleFallback());
  }
  
  private async handleFallback(): Promise<void> {
    console.warn('[AudioManager] Current mode failed, trying next fallback...');
    
    const currentIndex = this.fallbackChain.findIndex(m => m.type === this.currentMode.type);
    const nextMode = this.fallbackChain[currentIndex + 1];
    
    if (nextMode) {
      try {
        await this.startMode(nextMode);
        this.currentMode = nextMode;
        console.log(`[AudioManager] Fallback to ${nextMode.type} successful`);
        return;
      } catch (e) {
        console.warn(`[AudioManager] Fallback ${nextMode.type} also failed:`, e);
      }
    }
    
    // All fallbacks exhausted
    this.emit('allMethodsFailed');
    throw new Error('All audio capture methods exhausted');
  }
  
  /**
   * Called by renderer when desktopCapturer capture starts
   */
  notifyDesktopCapturerReady(): void {
    this.emit('desktopCapturerReady');
  }
  
  /**
   * Called by renderer to send audio chunks from desktopCapturer
   */
  handleDesktopCapturerChunk(pcm: Buffer): void {
    if (this.currentMode.type === 'desktop-capturer') {
      this.emit('data', { timestamp: Date.now(), pcm });
    }
  }
  
  async start(): Promise<AudioCaptureMode> {
    if (this.isInitialized && this.currentMode.type !== 'none') {
      return this.currentMode;
    }
    return this.initialize();
  }
  
  stop(): void {
    this.wasapiManager?.stop();
    this.currentMode = { type: 'none', isDefault: false };
    this.isInitialized = false;
  }
  
  getCurrentMode(): AudioCaptureMode {
    return { ...this.currentMode };
  }
  
  isActive(): boolean {
    return this.currentMode.type !== 'none';
  }
  
  getConfig(): AudioCaptureConfig {
    return { ...this.config };
  }
  
  updateConfig(config: Partial<AudioCaptureConfig>): void {
    this.config = { ...this.config, ...config };
    if (this.wasapiManager) {
      this.wasapiManager.updateConfig(config);
    }
  }
  
  /**
   * Get available input devices for user selection
   */
  static async getAvailableDevices(): Promise<Array<{
    id: string;
    name: string;
    type: 'loopback' | 'input';
    isDefault: boolean;
  }>> {
    const devices: Array<{ id: string; name: string; type: 'loopback' | 'input'; isDefault: boolean }> = [];
    
    // Add WASAPI loopback as primary option
    devices.push({
      id: 'wasapi-loopback',
      name: 'System Audio (WASAPI Loopback)',
      type: 'loopback',
      isDefault: true,
    });
    
    // Try to enumerate input devices via native module
    try {
      const wasapiCapture = require('./WASAPIAudioCapture');
      const inputDevices = await wasapiCapture.WASAPIAudioCapture.getInputDevices();
      for (const dev of inputDevices) {
        devices.push({
          id: dev.id,
          name: `${dev.name} (Input)`,
          type: 'input',
          isDefault: false,
        });
      }
    } catch {}
    
    return devices;
  }
}

// Export singleton instance
export const audioCaptureManager = new AudioCaptureManager();