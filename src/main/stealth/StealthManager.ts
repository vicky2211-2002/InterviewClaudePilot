import * as os from 'os';
import { BrowserWindow } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { nativeAddonsDir } from '../paths';

export class StealthManager {
  private isWindows = os.platform() === 'win32';
  private isMacOS = os.platform() === 'darwin';
  private isLinux = os.platform() === 'linux';
  
  // Native module references (loaded lazily)
  private windowsNative: any = null;
  private macNative: any = null;
  private windowsNativeLoadAttempted = false;
  private macNativeLoadAttempted = false;
  
  constructor() {
    // Don't load native modules in constructor - load lazily
  }
  
  private loadWindowsNative(): void {
    if (this.windowsNativeLoadAttempted) return;
    this.windowsNativeLoadAttempted = true;

    try {
      // Native Node addon exposing Windows stealth APIs:
      // SetWindowDisplayAffinity, DwmSetWindowAttribute, SetWindowLongPtr, SetLayeredWindowAttributes
      const nativePath = path.join(nativeAddonsDir(), 'stealth.node');
      if (!fs.existsSync(nativePath)) {
        console.warn('[Stealth] Windows native module not found at:', nativePath);
        return;
      }
      this.windowsNative = require(nativePath);
      console.log('[Stealth] Loaded Windows native module from:', nativePath);
    } catch (e: unknown) {
      console.warn(
        '[Stealth] Windows native module unavailable, falling back to PowerShell:',
        e instanceof Error ? e.message : String(e),
      );
      this.windowsNative = null;
    }
  }
  
  private loadMacNative(): void {
    try {
      // Try to load Swift native module for macOS ScreenCaptureKit
      const nativePath = path.join(nativeAddonsDir(), 'mac-stealth.node');
      if (fs.existsSync(nativePath)) {
        this.macNative = require(nativePath);
        console.log('[Stealth] Loaded macOS native module from:', nativePath);
      } else {
        console.warn('[Stealth] macOS native module not found at:', nativePath);
      }
    } catch (e: unknown) {
      console.warn('[Stealth] macOS native module not available:', e instanceof Error ? e.message : String(e));
    }
  }
  
  // ========== WINDOWS STEALTH METHODS ==========
  
  /**
   * Set window capture exclusion using WDA_EXCLUDEFROMCAPTURE
   * Windows 10 2004+ (build 19041+)
   */
  async setWindowCaptureExclusion(window: BrowserWindow, exclude: boolean): Promise<boolean> {
    if (!this.isWindows) return false;
    
    this.loadWindowsNative();
    
    const hwnd = window.getNativeWindowHandle();
    let handle: bigint;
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
  
  private async setWindowCaptureExclusionPS(handle: bigint, exclude: boolean): Promise<boolean> {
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
   * DWMWA_CLOAK = 14, DWMWA_CLOAKED = 15
   * Works on Windows 8+ including Windows 10 pre-20H1
   */
  async setDWMExclusion(window: BrowserWindow, cloak: boolean): Promise<boolean> {
    if (!this.isWindows) return false;
    
    this.loadWindowsNative();
    
    const hwnd = window.getNativeWindowHandle();
    let handle: bigint;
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
  
  private async setDWMExclusionPS(handle: bigint, cloak: boolean): Promise<boolean> {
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
  async setWindowExStyle(window: BrowserWindow, applyStealth: boolean): Promise<boolean> {
    if (!this.isWindows) return false;
    
    this.loadWindowsNative();
    
    const hwnd = window.getNativeWindowHandle();
    let handle: bigint;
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
  
  private async setWindowExStylePS(handle: bigint, applyStealth: boolean): Promise<boolean> {
    // GWL_EXSTYLE = -20
    // WS_EX_TOOLWINDOW = 0x00000080
    // WS_EX_NOACTIVATE = 0x08000000
    // WS_EX_LAYERED = 0x00080000
    // WS_EX_TRANSPARENT = 0x00000020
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
  async setClickThrough(window: BrowserWindow, enable: boolean): Promise<boolean> {
    if (!this.isWindows) return false;
    
    this.loadWindowsNative();
    
    const hwnd = window.getNativeWindowHandle();
    let handle: bigint;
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
  async setWindowOpacity(window: BrowserWindow, opacity: number): Promise<boolean> {
    if (!this.isWindows) return false;
    
    this.loadWindowsNative();
    
    const hwnd = window.getNativeWindowHandle();
    let handle: bigint;
    if (typeof hwnd === 'bigint') {
      handle = hwnd;
    } else if (Buffer.isBuffer(hwnd)) {
      handle = BigInt(hwnd.readBigUInt64LE(0));
    } else {
      handle = BigInt(Number(hwnd));
    }
    const alpha = Math.round(Math.max(0, Math.min(1, opacity)) * 255);

    if (this.windowsNative?.setWindowOpacity) {
      return this.windowsNative.setWindowOpacity(handle, alpha);
    }
    
    // Ensure layered style is set
    await this.setWindowExStylePS(handle, true);
    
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
      [Opacity]::SetLayeredWindowAttributes([IntPtr]::new(${handle}), 0, ${alpha}, $LWA_ALPHA)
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
  async setMacOSCaptureExclusion(window: BrowserWindow, exclude: boolean): Promise<boolean> {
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
  async setMacOSWindowVisibility(window: BrowserWindow, visible: boolean): Promise<boolean> {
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
  async applyStealth(window: BrowserWindow, settings: any): Promise<{ success: boolean; methods: string[] }> {
    const hwnd = window.getNativeWindowHandle();
    const methods: string[] = [];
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
      
      // Method 2: never DWM-cloak during normal operation.
      // DWMWA_CLOAK hides the window from the *user*, it is not a capture
      // exclusion API. Using it here made the overlay invisible on screen.
      // Capture exclusion is handled by WDA_EXCLUDEFROMCAPTURE (Method 1);
      // cloaking is reserved for panicMode() only.
      if (await this.setDWMExclusion(window, false)) {
        methods.push('DWM_UNCLOAK');
      }
      if (settings.invisibleOnScreenShare && !isWin10_2004Plus) {
        console.warn(
          '[Stealth] WDA_EXCLUDEFROMCAPTURE needs Windows 10 2004+; ' +
            'screen-share exclusion is unavailable on this build. Window stays visible.'
        );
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
  async removeStealth(window: BrowserWindow): Promise<boolean> {
    if (this.isWindows) {
      const hwnd = window.getNativeWindowHandle();
      let handle: bigint;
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
  
  // ========== WINDOWS VERSION DETECTION ==========
  
  checkWindowsVersion(): { major: number; minor: number; build: number } {
    if (!this.isWindows) return { major: 0, minor: 0, build: 0 };
    
    try {
      const { execSync } = require('child_process');
      const output = execSync('cmd /ver', { encoding: 'utf-8', timeout: 5000 });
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
  
  isCaptureExclusionSupported(): boolean {
    const version = this.checkWindowsVersion();
    return version.major > 10 || (version.major === 10 && version.build >= 19041);
  }
  
  getRecommendedSettings(): {
    captureExclusion: boolean;
    dwmCloak: boolean;
    toolWindow: boolean;
    clickThrough: boolean;
  } {
    const version = this.checkWindowsVersion();
    const isWin10_2004Plus = version.major > 10 || (version.major === 10 && version.build >= 19041);
    
    return {
      captureExclusion: isWin10_2004Plus,
      dwmCloak: version.major >= 8,
      toolWindow: true,
      clickThrough: true,
    };
  }
  
  // ========== PANIC MODE ==========
  
  /**
   * Instant panic - hide window and disable all capture
   */
  async panicMode(window: BrowserWindow): Promise<void> {
    // Instantly hide
    console.log('[Stealth] panicMode: hiding window');
    window.hide();
    
    // Disable capture exclusion (restore visibility to system)
    if (this.isWindows) {
      const hwnd = window.getNativeWindowHandle();
      let handle: bigint;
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
  
  // ========== NATIVE MODULE INTERFACE ==========
  
  /**
   * Load native modules for better performance
   */
  loadNativeModules(): { windows: boolean; mac: boolean } {
    let windows = false;
    let mac = false;
    
    this.loadWindowsNative();
    if (this.windowsNative) windows = true;
    
    // macOS native loading would go here if implemented
    // this.loadMacNative();
    // if (this.macNative) mac = true;
    
    console.log('[Stealth] loadNativeModules: result:', { windows, mac });
    return { windows, mac };
  }
}

// Native module interface for C++/Swift addons
export interface INativeStealth {
  // Windows
  setWindowCaptureExclusion(hwnd: bigint, exclude: boolean): boolean;
  setDWMExclusion(hwnd: bigint, cloak: boolean): boolean;
  setWindowExStyle(hwnd: bigint, applyStealth: boolean): boolean;
  setClickThrough(hwnd: bigint, enable: boolean): boolean;
  setWindowOpacity(hwnd: bigint, alpha: number): boolean;
  
  // macOS
  setCaptureExclusion(hwnd: number, exclude: boolean): boolean;
  setWindowVisibility(hwnd: number, visible: boolean): boolean;
}

// Stub for native module loading
export function loadNativeStealth(): INativeStealth | null {
  try {
    const nativePath = require('path').join(__dirname, '../../native/stealth.node');
    if (require('fs').existsSync(nativePath)) {
      return require(nativePath);
    }
  } catch {}
  return null;
}