/**
 * Fallback implementations for when native addons are not available
 * Provides pure JavaScript/TypeScript implementations as fallbacks
 */

const { EventEmitter } = require('events');

/**
 * Fallback Stealth Manager - uses Electron's built-in features
 */
class FallbackStealthManager {
  constructor() {
    this.isWindows = process.platform === 'win32';
    this.isMacOS = process.platform === 'darwin';
    this.isLinux = process.platform === 'linux';
    this.windowsNative = null;
    this.macNative = null;
  }

  loadNativeModules() {
    let windows = false;
    let mac = false;

    try {
      const nativePath = require('path').join(__dirname, '../../native/stealth.node');
      if (require('fs').existsSync(nativePath)) {
        this.windowsNative = require(nativePath);
        console.log('[Stealth] Loaded Windows native module');
        windows = true;
      }
    } catch (e) {
      console.warn('[Stealth] Windows native module not available, using PowerShell fallback:', e.message);
    }

    try {
      const nativePath = require('path').join(__dirname, '../../native/mac-stealth.node');
      if (require('fs').existsSync(nativePath)) {
        this.macNative = require(nativePath);
        console.log('[Stealth] Loaded macOS native module');
        mac = true;
      }
    } catch (e) {
      console.warn('[Stealth] macOS native module not available:', e.message);
    }

    return { windows, mac };
  }

  // ========== WINDOWS STEALTH METHODS ==========

  /**
   * Set window capture exclusion using WDA_EXCLUDEFROMCAPTURE
   * Windows 10 2004+ (build 19041+)
   */
  async setWindowCaptureExclusion(window, exclude) {
    if (!this.isWindows) return false;

    const hwnd = window.getNativeWindowHandle();
    let handle;
    if (typeof hwnd === 'bigint') {
      handle = hwnd;
    } else if (Buffer.isBuffer(hwnd)) {
      handle = BigInt(hwnd.readBigUInt64LE(0));
    } else {
      handle = BigInt(Number(hwnd));
    }

    // Try native module first
    if (this.windowsNative?.setWindowCaptureExclusion) {
      return this.windowsNative.setWindowCaptureExclusion(handle, exclude);
    }

    // Fallback: PowerShell
    return this.setWindowCaptureExclusionPS(handle, exclude);
  }

  async setWindowCaptureExclusionPS(handle, exclude) {
    const affinity = exclude ? '0x11' : '0x0'; // WDA_EXCLUDEFROMCAPTURE = 0x11

    const psScript = `
      Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        public class WindowCapture {
          [DllImport("user32.dll")]
          public static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);
        }
      "@
      [WindowCapture]::SetWindowDisplayAffinity([IntPtr]::new(${handle}), ${affinity})
    `;

    try {
      const { execSync } = require('child_process');
      execSync(`powershell -NoProfile -Command "${psScript}"`, {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true,
      });
      return true;
    } catch (error) {
      console.error('[Stealth] SetWindowDisplayAffinity failed:', error);
      return false;
    }
  }

  /**
   * Set DWM window attribute for cloaking (Windows 8+)
   * DWMWA_CLOAK = 14
   * Works on Windows 8+ including Windows 10 pre-20H1
   */
  async setDWMExclusion(window, cloak) {
    if (!this.isWindows) return false;

    const hwnd = window.getNativeWindowHandle();
    let handle;
    if (typeof hwnd === 'bigint') {
      handle = hwnd;
    } else if (Buffer.isBuffer(hwnd)) {
      handle = BigInt(hwnd.readBigUInt64LE(0));
    } else {
      handle = BigInt(Number(hwnd));
    }

    // Try native module first
    if (this.windowsNative?.setDWMExclusion) {
      return this.windowsNative.setDWMExclusion(handle, cloak);
    }

    // Fallback: PowerShell
    return this.setDWMExclusionPS(handle, cloak);
  }

  async setDWMExclusionPS(handle, cloak) {
    const attribute = 14; // DWMWA_CLOAK
    const value = cloak ? 1 : 0;

    const psScript = `
      Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        public class DWM {
          [DllImport("dwmapi.dll")]
          public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int pvAttribute, int cbAttribute);
        }
      "@
      $val = ${value}
      [DWM]::DwmSetWindowAttribute([IntPtr]::new(${handle}), ${attribute}, [ref]$val, 4)
    `;

    try {
      const { execSync } = require('child_process');
      execSync(`powershell -NoProfile -Command "${psScript}"`, {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true,
      });
      return true;
    } catch (error) {
      console.error('[Stealth] DWM exclusion failed:', error);
      return false;
    }
  }

  /**
   * Set extended window styles for taskbar/Alt-Tab invisibility
   * WS_EX_TOOLWINDOW = 0x00000080
   * WS_EX_NOACTIVATE = 0x08000000
   * WS_EX_LAYERED = 0x00080000
   * WS_EX_TRANSPARENT = 0x00000020
   */
  async setWindowExStyle(window, applyStealth) {
    if (!this.isWindows) return false;

    const hwnd = window.getNativeWindowHandle();
    let handle;
    if (typeof hwnd === 'bigint') {
      handle = hwnd;
    } else if (Buffer.isBuffer(hwnd)) {
      handle = BigInt(hwnd.readBigUInt64LE(0));
    } else {
      handle = BigInt(Number(hwnd));
    }

    // Try native module first
    if (this.windowsNative?.setWindowExStyle) {
      return this.windowsNative.setWindowExStyle(handle, applyStealth);
    }

    // Fallback: PowerShell
    return this.setWindowExStylePS(handle, applyStealth);
  }

  async setWindowExStylePS(handle, applyStealth) {
    const exStyle = applyStealth ? '0x080800A0' : '0x00000000'; // TOOLWINDOW | NOACTIVATE | LAYERED | TRANSPARENT

    const psScript = `
      Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        public class WindowStyle {
          [DllImport("user32.dll")]
          public static extern int GetWindowLongPtr(IntPtr hWnd, int nIndex);
          [DllImport("user32.dll")]
          public static extern int SetWindowLongPtr(IntPtr hWnd, int nIndex, int dwNewLong);
        }
      "@
      $GWL_EXSTYLE = -20
      $current = [WindowStyle]::GetWindowLongPtr([IntPtr]::new(${handle}), $GWL_EXSTYLE)
      $newStyle = $current -bor ${exStyle}
      [WindowStyle]::SetWindowLongPtr([IntPtr]::new(${handle}), $GWL_EXSTYLE, $newStyle)
    `;

    try {
      const { execSync } = require('child_process');
      execSync(`powershell -NoProfile -Command "${psScript}"`, {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true,
      });
      return true;
    } catch (error) {
      console.error('[Stealth] SetWindowLongPtr failed:', error);
      return false;
    }
  }

  /**
   * Set click-through mode (WS_EX_TRANSPARENT + WS_EX_LAYERED)
   */
  async setClickThrough(window, enable) {
    if (!this.isWindows) return false;

    const hwnd = window.getNativeWindowHandle();
    let handle;
    if (typeof hwnd === 'bigint') {
      handle = hwnd;
    } else if (Buffer.isBuffer(hwnd)) {
      handle = BigInt(hwnd.readBigUInt64LE(0));
    } else {
      handle = BigInt(Number(hwnd));
    }

    if (this.windowsNative?.setClickThrough) {
      return this.windowsNative.setClickThrough(handle, enable);
    }

    // Fallback via PowerShell
    const psScript = `
      Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        public class ClickThrough {
          [DllImport("user32.dll")]
          public static extern int GetWindowLongPtr(IntPtr hWnd, int nIndex);
          [DllImport("user32.dll")]
          public static extern int SetWindowLongPtr(IntPtr hWnd, int nIndex, int dwNewLong);
          [DllImport("user32.dll")]
          public static extern bool SetLayeredWindowAttributes(IntPtr hWnd, uint crKey, byte bAlpha, uint dwFlags);
        }
      "@
      $GWL_EXSTYLE = -20
      $WS_EX_LAYERED = 0x00080000
      $WS_EX_TRANSPARENT = 0x00000020
      $LWA_ALPHA = 0x00000002

      $exStyle = [ClickThrough]::GetWindowLongPtr([IntPtr]::new(${handle}), $GWL_EXSTYLE)

      if (${enable}) {
        $exStyle = $exStyle -bor $WS_EX_LAYERED -bor $WS_EX_TRANSPARENT
      } else {
        $exStyle = $exStyle -band -bnot $WS_EX_TRANSPARENT
      }

      [ClickThrough]::SetWindowLongPtr([IntPtr]::new(${handle}), $GWL_EXSTYLE, $exStyle)

      if (${enable}) {
        [ClickThrough]::SetLayeredWindowAttributes([IntPtr]::new(${handle}), 0, 255, $LWA_ALPHA)
      }
    `;

    try {
      const { execSync } = require('child_process');
      execSync(`powershell -NoProfile -Command "${psScript}"`, {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true,
      });
      return true;
    } catch (error) {
      console.error('[Stealth] Click-through failed:', error);
      return false;
    }
  }

  /**
   * Set window opacity using layered window attributes
   */
  async setWindowOpacity(window, opacity) {
    if (!this.isWindows) return false;

    const hwnd = window.getNativeWindowHandle();
    let handle;
    if (typeof hwnd === 'bigint') {
      handle = hwnd;
    } else if (Buffer.isBuffer(hwnd)) {
      handle = BigInt(hwnd.readBigUInt64LE(0));
    } else {
      handle = BigInt(Number(hwnd));
    }

    if (this.windowsNative?.setWindowOpacity) {
      return this.windowsNative.setWindowOpacity(handle, Math.round(Math.max(0, Math.min(1, opacity)) * 255));
    }

    // Ensure layered style is set
    await this.setWindowExStylePS(handle, true);

    const alpha = Math.round(Math.max(0, Math.min(1, opacity)) * 255);

    const psScript = `
      Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        public class Opacity {
          [DllImport("user32.dll")]
          public static extern int GetWindowLongPtr(IntPtr hWnd, int nIndex);
          [DllImport("user32.dll")]
          public static extern int SetWindowLongPtr(IntPtr hWnd, int nIndex, int dwNewLong);
          [DllImport("user32.dll")]
          public static extern bool SetLayeredWindowAttributes(IntPtr hWnd, uint crKey, byte bAlpha, uint dwFlags);
        }
      "@
      $GWL_EXSTYLE = -20
      $WS_EX_LAYERED = 0x00080000
      $LWA_ALPHA = 0x00000002

      $exStyle = [Opacity]::GetWindowLongPtr([IntPtr]::new(${handle}), $GWL_EXSTYLE)
      $exStyle = $exStyle -bor $WS_EX_LAYERED
      [Opacity]::SetWindowLongPtr([IntPtr]::new(${handle}), $GWL_EXSTYLE, $exStyle)
      [Opacity]::SetLayeredWindowAttributes([IntPtr]::new(${handle}), 0, ${Math.round(Math.max(0, Math.min(1, opacity)) * 255)}, $LWA_ALPHA)
    `;

    try {
      const { execSync } = require('child_process');
      execSync(`powershell -NoProfile -Command "${psScript}"`, {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true,
      });
      return true;
    } catch (error) {
      console.error('[Stealth] Set opacity failed:', error);
      return false;
    }
  }

  // ========== MACOS STEALTH METHODS ==========

  /**
   * Make window invisible to screen capture on macOS
   * Uses ScreenCaptureKit exclusion (macOS 12.3+)
   * Falls back to CGWindowListCreateImage exclusion
   */
  async setMacOSCaptureExclusion(window, exclude) {
    if (!this.isMacOS) return false;

    const hwnd = window.getNativeWindowHandle();
    const handle = typeof hwnd === 'number' ? hwnd : Number(hwnd);

    // Try native Swift module first
    if (this.macNative?.setCaptureExclusion) {
      return this.macNative.setCaptureExclusion(handle, exclude);
    }

    // Fallback: Use Electron's setContentProtection (limited)
    try {
      // This is handled by BrowserWindow.setContentProtection in main.ts
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Hide window from macOS Dock and App Switcher
   */
  async setMacOSWindowVisibility(window, visible) {
    if (!this.isMacOS) return false;

    try {
      // Electron handles this via BrowserWindow options:
      // skipTaskbar: true, hiddenInMissionControl: true
      // These are set at window creation time
      return true;
    } catch {
      return false;
    }
  }

  // ========== UNIFIED STEALTH APPLICATION ==========

  /**
   * Apply comprehensive stealth to a window
   * Uses best available methods for the platform and Windows version
   */
  async applyStealth(window, settings) {
    const methods = [];
    let success = true;

    if (this.isWindows) {
      const version = this.checkWindowsVersion();
      const isWin10_2004Plus = version.major > 10 || (version.major === 10 && version.build >= 19041);

      // Method 1: WDA_EXCLUDEFROMCAPTURE (Win10 2004+)
      if (isWin10_2004Plus && settings.invisibleOnScreenShare) {
        if (await this.setWindowCaptureExclusion(window, true)) {
          methods.push('WDA_EXCLUDEFROMCAPTURE');
        }
      }

      // Method 2: DWM_CLOAK (Win8+ - fallback for older Win10)
      if (settings.invisibleOnScreenShare) {
        if (await this.setDWMExclusion(window, true)) {
          methods.push('DWM_CLOAK');
        }
      }

      // Method 3: Extended window styles (always apply for stealth)
      if (settings.invisibleInTaskManager || settings.hideFromAltTab) {
        if (await this.setWindowExStyle(window, true)) {
          methods.push('WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE|WS_EX_LAYERED|WS_EX_TRANSPARENT');
        }
      }

      // Method 4: Click-through for overlay
      if (settings.clickThroughEnabled) {
        if (await this.setClickThrough(window, true)) {
          methods.push('CLICK_THROUGH');
        }
      }

      // Method 5: Opacity
      if (settings.windowOpacity !== undefined) {
        if (await this.setWindowOpacity(window, settings.windowOpacity)) {
          methods.push('OPACITY');
        }
      }

      // Method 6: Electron content protection (bonus layer)
      try {
        if (settings.undetectableMode || settings.invisibleOnScreenShare) {
          window.setContentProtection(true);
          methods.push('ELECTRON_CONTENT_PROTECTION');
        }
      } catch (e) {
        console.warn('[Stealth] Electron content protection failed:', e);
      }

    } else if (this.isMacOS) {
      // macOS stealth methods
      if (settings.invisibleOnScreenShare) {
        if (await this.setMacOSCaptureExclusion(window, true)) {
          methods.push('SCREEN_CAPTURE_KIT_EXCLUSION');
        }
      }

      if (settings.invisibleInTaskManager || settings.hideFromAltTab) {
        if (await this.setMacOSWindowVisibility(window, false)) {
          methods.push('MACOS_DOCK_HIDDEN');
        }
      }

      // Electron content protection
      try {
        if (settings.undetectableMode || settings.invisibleOnScreenShare) {
          window.setContentProtection(true);
          methods.push('ELECTRON_CONTENT_PROTECTION');
        }
      } catch (e) {
        console.warn('[Stealth] Electron content protection failed:', e);
      }
    }

    // Always apply these Electron-level settings
    try {
      window.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
      window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      window.setSkipTaskbar(true);

      // Opacity (Electron-level, works cross-platform)
      if (settings.windowOpacity !== undefined) {
        window.setOpacity(Math.max(0.1, Math.min(1, settings.windowOpacity)));
      }

      methods.push('ELECTRON_ALWAYS_ON_TOP');
      methods.push('ELECTRON_SKIP_TASKBAR');
    } catch (e) {
      console.warn('[Stealth] Electron window settings failed:', e);
    }

    return { success, methods };
  }

  /**
   * Remove stealth (restore normal window behavior)
   */
  async removeStealth(window) {
    if (this.isWindows) {
      const hwnd = window.getNativeWindowHandle();
      let handle;
      if (typeof hwnd === 'bigint') {
        handle = hwnd;
      } else if (Buffer.isBuffer(hwnd)) {
        handle = BigInt(hwnd.readBigUInt64LE(0));
      } else {
        handle = BigInt(Number(hwnd));
      }

      await this.setWindowCaptureExclusion(window, false);
      await this.setDWMExclusion(window, false);
      await this.setWindowExStyle(window, false);
      await this.setClickThrough(window, false);
    }

    try {
      window.setContentProtection(false);
      window.setAlwaysOnTop(false);
      window.setSkipTaskbar(false);
      window.setOpacity(1);
      return true;
    } catch {
      return false;
    }
  }

  // ========== PANIC MODE ==========

  /**
   * Instant panic - hide window and disable all capture
   */
  async panicMode(window) {
    // Instantly hide
    window.hide();

    // Disable capture exclusion (restore visibility to system)
    if (this.isWindows) {
      const hwnd = window.getNativeWindowHandle();
      let handle;
      if (typeof hwnd === 'bigint') {
        handle = hwnd;
      } else if (Buffer.isBuffer(hwnd)) {
        handle = BigInt(hwnd.readBigUInt64LE(0));
      } else {
        handle = BigInt(Number(hwnd));
      }
      await this.setWindowCaptureExclusion(window, false);
      await this.setDWMExclusion(window, false);
    }

    // Reset Electron settings
    try {
      window.setContentProtection(false);
      window.setAlwaysOnTop(false);
      window.setSkipTaskbar(false);
      window.setOpacity(1);
    } catch {}
  }

  // ========== WINDOWS VERSION DETECTION ==========

  checkWindowsVersion() {
    if (!this.isWindows) return { major: 0, minor: 0, build: 0 };

    try {
      const { execSync } = require('child_process');
      const output = execSync('cmd /ver', { encoding: 'utf8', timeout: 5000 });
      const match = output.match(/Version (\d+)\.(\d+)\.(\d+)/);
      if (match) {
        return {
          major: parseInt(match[1], 10),
          minor: parseInt(match[2], 10),
          build: parseInt(match[3], 10),
        };
      }
    } catch {}

    return { major: 10, minor: 0, build: 19041 }; // Assume Win10 2004+
  }

  isCaptureExclusionSupported() {
    const version = this.checkWindowsVersion();
    return version.major > 10 || (version.major === 10 && version.build >= 19041);
  }

  getRecommendedSettings() {
    const version = this.checkWindowsVersion();
    const isWin10_2004Plus = version.major > 10 || (version.major === 10 && version.build >= 19041);

    return {
      captureExclusion: isWin10_2004Plus,
      dwmCloak: version.major >= 8,
      toolWindow: true,
      clickThrough: true,
    };
  }

  // ========== NATIVE MODULE INTERFACE ==========

}

// Native module interface for C++/Swift addons
class INativeStealth {
  // Windows
  setWindowCaptureExclusion(hwnd, exclude) {}
  setDWMExclusion(hwnd, cloak) {}
  setWindowExStyle(hwnd, applyStealth) {}
  setClickThrough(hwnd, enable) {}
  setWindowOpacity(hwnd, opacity) {}

  // macOS
  setCaptureExclusion(hwnd, exclude) {}
  setWindowVisibility(hwnd, visible) {}
}

// Stub for native module loading
function loadNativeStealth() {
  try {
    const nativePath = require('path').join(__dirname, '../../native/stealth.node');
    if (require('fs').existsSync(nativePath)) {
      return require(nativePath);
    }
  } catch {}
  return null;
}

/**
 * Fallback Audio Capture - uses Electron's desktopCapturer
 */
class FallbackAudioCaptureManager extends EventEmitter {
  constructor(config = {}) {
    super();
    this.config = {
      sampleRate: 16000,
      channels: 1,
      bitDepth: 16,
      loopback: true,
      deviceId: null,
      ...config,
    };
    this.nativeModule = null;
    this.isCapturing = false;
    this.fallbackMode = false;
    this.loadNativeModule();
  }

  loadNativeModule() {
    try {
      const nativePath = require('path').join(__dirname, '../../native/wasapi.node');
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
    } catch (e) {
      console.warn('[WASAPI] Native module not available:', e.message);
    }

    this.nativeModule = null;
  }

  async start() {
    if (this.isCapturing) return;

    if (this.nativeModule?.start) {
      try {
        this.nativeModule.start(this.config);

        if (this.nativeModule.on) {
          this.nativeModule.on('data', (pcm) => {
            this.emit('data', { timestamp: Date.now(), pcm });
          });
          this.nativeModule.on('error', (err) => {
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
      } catch (e) {
        console.error('[WASAPI] Native start failed, will use fallback:', e);
        this.nativeModule = null;
      }
    }

    // Fallback to desktopCapturer (requires renderer cooperation)
    this.fallbackMode = true;
    this.emit('fallbackRequired');
  }

  async startFallback() {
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

  async restart() {
    this.stop();
    await this.start();
  }

  stop() {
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

  isActive() {
    return this.isCapturing;
  }

  getConfig() {
    return { ...this.config };
  }

  updateConfig(config) {
    this.config = { ...this.config, ...config };
    if (this.isCapturing && !this.fallbackMode) {
      this.restart();
    }
  }

  static async getLoopbackDevices() {
    return [];
  }

  static async getInputDevices() {
    return [];
  }
}

// Singleton manager for unified audio capture with fallback chain
class AudioCaptureManager extends EventEmitter {
  constructor(config = {}) {
    super();
    this.config = {
      sampleRate: 16000,
      channels: 1,
      bitDepth: 16,
      loopback: true,
      ...config,
    };
    this.wasapiManager = null;
    this.currentMode = { type: 'none', isDefault: false };
    this.fallbackChain = [];
    this.isInitialized = false;
  }

  async initialize() {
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

  buildFallbackChain() {
    this.fallbackChain = [];

    // 1. WASAPI Loopback (best: no cable, works on locked-down laptops)
    this.fallbackChain.push({
      type: 'wasapi-loopback',
      isDefault: true,
      deviceName: 'System Audio (WASAPI Loopback)',
    });

    // 2. WASAPI Input Device (VB-Cable, Stereo Mix, USB interface)
    if (this.config.deviceId && !this.config.loopback) {
      this.fallbackChain.push({
        type: 'wasapi-input',
        deviceId: this.config.deviceId,
        deviceName: `Input Device (${this.config.deviceId})`,
        isDefault: false,
      });
    }

    // 3. Desktop Capturer fallback (requires renderer cooperation)
    this.fallbackChain.push({
      type: 'desktop-capturer',
      isDefault: false,
      deviceName: 'Screen Capture Fallback',
    });
  }

  async startMode(mode) {
    let WASAPIAudioCaptureClass;
    try {
      // Try to load the compiled WASAPIAudioCapture from dist
      WASAPIAudioCaptureClass = require('../dist/main/audio/WASAPIAudioCapture').WASAPIAudioCapture;
    } catch (e) {
      try {
        // Fallback to source path (for development)
        WASAPIAudioCaptureClass = require('../src/main/audio/WASAPIAudioCapture').WASAPIAudioCapture;
      } catch (e2) {
        console.warn('[AudioManager] WASAPIAudioCapture not available:', e2.message);
      }
    }

    if (!WASAPIAudioCaptureClass) {
      throw new Error('WASAPIAudioCapture module not found');
    }

    switch (mode.type) {
      case 'wasapi-loopback':
        this.wasapiManager = new WASAPIAudioCaptureClass(this.config);
        await this.wasapiManager.start();
        this.pipeEvents(this.wasapiManager);
        break;

      case 'wasapi-input':
        if (!mode.deviceId) throw new Error('No input device specified');
        this.wasapiManager = new WASAPIAudioCaptureClass({
          ...this.config,
          loopback: false,
          deviceId: mode.deviceId,
        });
        await this.wasapiManager.initialize();
        this.pipeEvents(this.wasapiManager);
        break;

      case 'desktop-capturer':
        // This mode requires renderer cooperation
        // Signal renderer to start desktopCapturer capture
        this.emit('desktopCapturerRequired');
        // Wait for renderer to start sending audio chunks
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Desktop capturer timeout')), 10000);
          this.once('desktopCapturerReady', () => {
            clearTimeout(timeout);
            resolve();
          });
        });
        break;

      default:
        throw new Error(`Unknown audio capture mode: ${mode.type}`);
    }
  }

  pipeEvents(manager) {
    manager.on('data', (chunk) => this.emit('data', chunk));
    manager.on('error', (err) => this.emit('error', err));
    manager.on('fallbackRequired', () => this.handleFallback());
  }

  async handleFallback() {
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
  notifyDesktopCapturerReady() {
    this.emit('desktopCapturerReady');
  }

  /**
   * Called by renderer to send audio chunks from desktopCapturer
   */
  handleDesktopCapturerChunk(pcm) {
    if (this.currentMode.type === 'desktop-capturer') {
      this.emit('data', { timestamp: Date.now(), pcm });
    }
  }

  async start() {
    if (this.isInitialized && this.currentMode.type !== 'none') {
      return this.currentMode;
    }
    return this.initialize();
  }

  stop() {
    this.wasapiManager?.stop();
    this.currentMode = { type: 'none', isDefault: false };
    this.isInitialized = false;
  }

  getCurrentMode() {
    return { ...this.currentMode };
  }

  isActive() {
    return this.currentMode.type !== 'none';
  }

  getConfig() {
    return { ...this.config };
  }

  updateConfig(config) {
    this.config = { ...this.config, ...config };
    if (this.wasapiManager) {
      this.wasapiManager.updateConfig(config);
    }
  }

  /**
   * Get available input devices for user selection
   */
  static async getAvailableDevices() {
    const devices = [];

    // Add WASAPI loopback as primary option
    devices.push({
      id: 'wasapi-loopback',
      name: 'System Audio (WASAPI Loopback)',
      type: 'loopback',
      isDefault: true,
    });

    // Try to enumerate input devices via native module
    try {
      let wasapiCapture;
      try {
        wasapiCapture = require('../dist/main/audio/WASAPIAudioCapture');
      } catch {
        wasapiCapture = require('../src/main/audio/WASAPIAudioCapture');
      }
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
const audioCaptureManager = new AudioCaptureManager();

module.exports = {
  AudioCaptureManager,
  audioCaptureManager
};