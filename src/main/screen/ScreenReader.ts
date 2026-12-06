import { desktopCapturer, screen, BrowserWindow } from 'electron';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { spawn, execFile } from 'child_process';
import { resourcesRoot } from '../paths';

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

export class ScreenReader {
  private tesseractPath: string = '';
  private ocrLanguages: string = 'eng';
  private targetMonitorId: string | null = null;
  private targetAppName: string | null = null;
  private lastResult: ScreenReadResult | null = null;
  private isReading = false;
  
  // Known target applications for coding interviews
  private readonly CODING_APPS = [
    'code',           // VS Code
    'visual studio code',
    'intellij',
    'idea',           // IntelliJ IDEA
    'pycharm',
    'webstorm',
    'rider',
    'clion',
    'android studio',
    'vim',
    'nvim',
    'neovim',
    'emacs',
    'sublime',
    'atom',
    'vscode',
    'cursor',
    'zed',
  ];
  
  private readonly BROWSER_CODING_APPS = [
    'leetcode',
    'hackerrank',
    'codeforces',
    'codechef',
    'atcoder',
    'codesignal',
    'coderpad',
    'codesandbox',
    'codepen',
    'replit',
    'github.dev',
    'vscode.dev',
    'stackblitz',
    'codewars',
    'edabit',
    'exercism',
  ];
  
  async initialize(): Promise<void> {
    await this.findTesseract();
    console.log('[ScreenReader] Initialized');
  }
  
  private async findTesseract(): Promise<void> {
    const bundled = path.join(resourcesRoot(), 'tesseract', 'tesseract.exe');
    const candidates = [
      // Bundled with the app (dev: <project>/resources, packaged: process.resourcesPath)
      bundled,
      path.join(resourcesRoot(), 'tesseract', 'tesseract'),
      // System paths
      'tesseract',
      '/usr/bin/tesseract',
      '/usr/local/bin/tesseract',
      '/opt/homebrew/bin/tesseract',
      'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
      'C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe',
    ];

    for (const candidate of candidates) {
      try {
        await new Promise<void>((resolve, reject) => {
          execFile(candidate, ['--version'], { timeout: 8000, windowsHide: true }, (err) => {
            if (!err) resolve(); else reject(err);
          });
        });
        this.tesseractPath = candidate;
        console.log('[ScreenReader] Found Tesseract at:', candidate);
        return;
      } catch { /* try next */ }
    }
    console.warn('[ScreenReader] Tesseract not found, OCR will not work');
  }
  
  /**
   * Set the monitor to capture from (for multi-monitor setups)
   */
  setTargetMonitor(displayId: string): void {
    this.targetMonitorId = displayId;
  }
  
  /**
   * Set target application name filter
   */
  setTargetApp(appName: string | null): void {
    this.targetAppName = appName?.toLowerCase() || null;
  }

  /** Configure the Tesseract language pack(s), e.g. "eng" or "eng+deu". */
  setOcrLanguages(langs: string): void {
    this.ocrLanguages = langs && langs.trim() ? langs.trim() : 'eng';
  }

  /** Absolute path to the Tesseract binary, or '' when unavailable. */
  getTesseractPath(): string {
    return this.tesseractPath;
  }
  
  /**
   * Get list of capturable windows (for UI selection)
   */
  async getCapturableWindows(): Promise<TargetWindow[]> {
    const sources = await desktopCapturer.getSources({ 
      types: ['window', 'screen'],
      thumbnailSize: { width: 320, height: 180 }
    });
    
    return sources
      .filter(s => s.id.startsWith('window:') || s.id.startsWith('screen:'))
      .map(s => ({
        id: s.id,
        name: s.name,
        appName: this.extractAppName(s.name),
        bounds: { 
          x: 0, y: 0, 
          width: s.thumbnail.getSize().width, 
          height: s.thumbnail.getSize().height 
        },
        displayId: s.display_id || 'unknown',
      }));
  }
  
  /**
   * Read the target window - main entry point
   * Priority: Accessibility Tree > OCR > Clipboard
   */
  async readTargetWindow(options?: { 
    targetApp?: string;
    monitorId?: string;
    bounds?: { x: number; y: number; width: number; height: number };
  }): Promise<ScreenReadResult> {
    if (this.isReading) {
      throw new Error('Screen read already in progress');
    }
    
    this.isReading = true;
    
    try {
      // 1. Determine target window
      const target = await this.resolveTargetWindow(options);
      if (!target) {
        throw new Error('No suitable target window found');
      }
      
      // 2. Try Accessibility Tree first (fastest, structured)
      const a11yResult = await this.readAccessibilityTree(target);
      if (a11yResult && a11yResult.text.length > 50) {
        this.lastResult = a11yResult;
        return a11yResult;
      }
      
      // 3. Fallback to OCR on captured image
      const ocrResult = await this.readOCR(target);
      if (ocrResult) {
        this.lastResult = ocrResult;
        return ocrResult;
      }
      
      // 4. Last resort: clipboard (if user copied)
      const clipboardResult = await this.readClipboard();
      if (clipboardResult) {
        this.lastResult = clipboardResult;
        return clipboardResult;
      }
      
      throw new Error('Could not extract text from target window');
    } finally {
      this.isReading = false;
    }
  }
  
  private async resolveTargetWindow(options?: any): Promise<any> {
    const sources = await desktopCapturer.getSources({ 
      types: ['window', 'screen'],
      thumbnailSize: { width: 1920, height: 1080 }
    });
    
    // Filter by monitor if specified
    let candidates = sources;
    if (options?.monitorId || this.targetMonitorId) {
      const monitorId = options?.monitorId || this.targetMonitorId;
      candidates = sources.filter(s => s.display_id === monitorId);
    }
    
    // Filter by app name if specified
    const appName = (options?.targetApp || this.targetAppName || '').toLowerCase();
    if (appName) {
      candidates = candidates.filter(s => 
        s.name.toLowerCase().includes(appName) ||
        this.extractAppName(s.name).toLowerCase().includes(appName)
      );
    }
    
    // Prefer coding apps
    const codingCandidates = candidates.filter(s => 
      this.CODING_APPS.some(a => s.name.toLowerCase().includes(a)) ||
      this.BROWSER_CODING_APPS.some(a => s.name.toLowerCase().includes(a))
    );
    
    if (codingCandidates.length > 0) {
      return codingCandidates[0];
    }
    
    // Fallback: first window on target monitor
    if (candidates.length > 0) {
      return candidates[0];
    }
    
    // Last resort: primary screen
    return sources.find(s => s.id.startsWith('screen:')) || sources[0];
  }
  
  private extractAppName(windowTitle: string): string {
    // Extract app name from window title
    // e.g., "main.ts - interviewclaudepilte - Visual Studio Code" -> "Visual Studio Code"
    const parts = windowTitle.split(' - ');
    return parts[parts.length - 1] || windowTitle;
  }
  
  /**
   * Read via Accessibility Tree (fastest, structured)
   * Windows: UI Automation (UIA)
   * macOS: AXUIElement
   * Linux: AT-SPI
   */
  private async readAccessibilityTree(target: any): Promise<ScreenReadResult | null> {
    try {
      // This requires native modules:
      // Windows: UIA via C++ addon (UIAutomationClient)
      // macOS: AXUIElement via Swift addon
      // Linux: AT-SPI via node-atspi
      
      // For now, return null to fall back to OCR
      // TODO: Implement native accessibility modules
      
      // Placeholder for when native modules are available:
      /*
      const nativeA11y = require('./native/a11y.node');
      const tree = await nativeA11y.getAccessibilityTree(target.id);
      if (tree && tree.text.length > 50) {
        return {
          text: tree.text,
          source: 'accessibility',
          bounds: target.bounds,
          appName: target.appName,
          windowTitle: target.name,
          timestamp: Date.now(),
        };
      }
      */
      
      return null;
    } catch (e) {
      console.warn('[ScreenReader] Accessibility tree read failed:', e);
      return null;
    }
  }
  
  /**
   * OCR on captured window image
   */
  private async readOCR(target: any): Promise<ScreenReadResult | null> {
    if (!this.tesseractPath) {
      console.warn('[ScreenReader] Tesseract not available');
      return null;
    }
    
    try {
      // Capture window thumbnail at high resolution
      const thumbnail = target.thumbnail;
      if (!thumbnail || thumbnail.isEmpty()) {
        return null;
      }
      
      // Save to temp file
      const tempDir = path.join(os.tmpdir(), 'interview-claudepilte-screenread');
      fs.mkdirSync(tempDir, { recursive: true });
      const tempFile = path.join(tempDir, `screenread_${Date.now()}.png`);
      
      const pngBuffer = thumbnail.toPNG();
      fs.writeFileSync(tempFile, pngBuffer);
      
      // Run Tesseract
      const text = await this.runTesseract(tempFile);
      
      // Cleanup
      try { fs.unlinkSync(tempFile); } catch {}
      
      if (!text || text.trim().length < 10) {
        return null;
      }
      
      return {
        text: text.trim(),
        source: 'ocr',
        bounds: { 
          x: 0, y: 0, 
          width: thumbnail.getSize().width, 
          height: thumbnail.getSize().height 
        },
        appName: target.appName,
        windowTitle: target.name,
        timestamp: Date.now(),
      };
    } catch (e) {
      console.error('[ScreenReader] OCR failed:', e);
      return null;
    }
  }
  
  /**
   * OCR an arbitrary PNG buffer — used by "Analyse Screen" so the model always
   * receives the text that is on screen (code, a coding prompt, an MCQ), even
   * when the vision model cannot see the image.
   */
  async ocrImage(png: Buffer, label = 'screen'): Promise<string> {
    if (!this.tesseractPath) {
      console.warn('[ScreenReader] OCR skipped: Tesseract not available');
      return '';
    }
    const tempDir = path.join(os.tmpdir(), 'interview-claudepilte-screenread');
    fs.mkdirSync(tempDir, { recursive: true });
    const tempFile = path.join(tempDir, `ocr_${label}_${Date.now()}.png`);
    try {
      fs.writeFileSync(tempFile, png);
      const text = await this.runTesseract(tempFile);
      return (text || '').trim();
    } catch (e) {
      console.error('[ScreenReader] ocrImage failed:', e);
      return '';
    } finally {
      try { fs.unlinkSync(tempFile); } catch {}
    }
  }

  private async runTesseract(imagePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const args = [
        imagePath,
        'stdout',
        '-l', this.ocrLanguages,
        '--psm', '3',  // Fully automatic page segmentation (screenshots of UI/code)
        '--oem', '1',  // LSTM engine only
        '-c', 'preserve_interword_spaces=1',
      ];

      // Tesseract 4/5 expects TESSDATA_PREFIX to be the directory that holds the
      // *.traineddata files. Bundled traineddata live next to tesseract.exe.
      const env = { ...process.env };
      const exeDir = path.dirname(this.tesseractPath);
      env.TESSDATA_PREFIX = exeDir;

      const child = spawn(this.tesseractPath, args, { 
        timeout: 30000,
        windowsHide: true,
        env,
      });
      
      let stdout = '';
      let stderr = '';
      
      child.stdout.on('data', (d: Buffer) => stdout += d.toString());
      child.stderr.on('data', (d: Buffer) => stderr += d.toString());
      
      child.on('close', (code) => {
        if (code === 0) {
          resolve(stdout.trim());
        } else {
          reject(new Error(`Tesseract exited ${code}: ${stderr}`));
        }
      });
      
      child.on('error', reject);
    });
  }
  
  /**
   * Read from clipboard (last resort)
   */
  private async readClipboard(): Promise<ScreenReadResult | null> {
    try {
      const { clipboard } = require('electron');
      const text = clipboard.readText();
      if (text && text.length > 20) {
        return {
          text: text.trim(),
          source: 'clipboard',
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          appName: 'Clipboard',
          windowTitle: 'Clipboard',
          timestamp: Date.now(),
        };
      }
    } catch {}
    return null;
  }
  
  /**
   * Capture a specific region of the screen
   */
  async captureRegion(bounds: { x: number; y: number; width: number; height: number }): Promise<string | null> {
    try {
      const sources = await desktopCapturer.getSources({ 
        types: ['screen'],
        thumbnailSize: { 
          width: bounds.width, 
          height: bounds.height 
        }
      });
      
      const primary = sources[0];
      if (!primary) return null;
      
      // Crop to region (would need native image processing)
      // For now return full screen capture
      return primary.thumbnail.toDataURL();
    } catch (e) {
      console.error('[ScreenReader] Region capture failed:', e);
      return null;
    }
  }
  
  /**
   * Get the last successful read result
   */
  getLastResult(): ScreenReadResult | null {
    return this.lastResult;
  }
  
  /**
   * Check if OCR is available
   */
  isOCRAvailable(): boolean {
    return !!this.tesseractPath;
  }
  
  /**
   * Check if accessibility tree reading is available.
   *
   * Screen reading in this app is implemented with Tesseract OCR (bundled) and
   * a clipboard fallback. Windows UI Automation text extraction is not wired
   * up, so this honestly reports `false` rather than promising a capability
   * that would silently return nothing.
   */
  isAccessibilityAvailable(): boolean {
    return false;
  }
}

// Singleton instance
export const screenReader = new ScreenReader();