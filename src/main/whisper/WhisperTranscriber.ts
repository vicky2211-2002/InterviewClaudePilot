import { EventEmitter } from 'events';
import { Settings, TranscriptSegment } from '@shared/types';
import { SpeakerDiarizer } from './SpeakerDiarizer';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { spawn, execFile } from 'child_process';
import { whisperBinDir, modelsDir, bundledModelsDir } from '../paths';
// VAD - using dynamic import to avoid type issues
const { MicVAD } = require('@ricky0123/vad-web');

const MODEL_URLS: Record<string, string> = {
  'ggml-tiny.bin': 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
  'ggml-base.bin': 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
  'ggml-small.bin': 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
  'ggml-medium.bin': 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin',
  'ggml-large-v3.bin': 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3.bin',
};

/**
 * Continuous Rolling Transcriber with Ring Buffer
 *
 * Architecture:
 * - Ring buffer: always keeps the last 30 s of audio (960 KB at 16 kHz mono)
 * - Continuous transcription: one 3.5 s window every 1 s, max 2 in flight,
 *   emitted strictly in submission order
 * - Overlap de-duplication: only the new tail of each window is emitted
 * - Force transcribe: re-reads any timestamp from the ring buffer
 * - VAD: WebRTC voice activity detection with an RMS fallback
 */
export class WhisperTranscriber extends EventEmitter {
  private settings: Settings;
  private whisperProcesses = new Set<any>();
  private isInitialized = false;
  private languageCode = 'en';
  private downloading: Promise<string> | null = null;
  private segmentId = 0;
  private tempFileCounter = 0;

  // Rolling buffer: 30 seconds at 16kHz mono 16-bit = 30 * 16000 * 2 = 960,000 bytes
  private readonly ROLLING_BUFFER_MS = 30000;
  private readonly ROLLING_BUFFER_BYTES = 30 * 16000 * 2; // 960KB
  private rollingBuffer = Buffer.alloc(0);
  /** Arrival time + byte length for each chunk still inside the ring buffer. */
  private bufferChunks: { at: number; bytes: number }[] = [];

  // Continuous transcription
  private continuousTranscriptionTimer: NodeJS.Timeout | null = null;
  private readonly MICRO_TRANSCRIPTION_INTERVAL_MS = 1000; // Submit every 1s
  private readonly MICRO_WINDOW_MS = 3500; // 3.5-second window (more context = fewer errors)
  private isContinuousTranscribing = false;
  private pendingTranscriptions = 0;
  private maxConcurrentTranscriptions = 2;

  // Sliding-window de-duplication: overlapping ASR windows repeat the previous
  // words. We remember what has already been emitted and only push the new tail.
  private committedWords: string[] = [];
  private lastEmittedAt = 0;

  // Ordered emission. Two windows can be in flight at once and they can finish
  // out of order; results are buffered by submission sequence and flushed in
  // order, otherwise older audio would be appended after newer audio (duplicate
  // and backwards transcript).
  private microSeq = 0;
  private nextEmitSeq = 0;
  private microResults = new Map<number, { text: string; timestamp: number }>();

  // VAD (Voice Activity Detection) - WebRTC based
  private vadInstance: any = null;
  private vadEnabled = false;

  // Configurable via settings
  private get bufferTargetMs(): number {
    return this.settings.transcriptionBufferMs ?? 1500;
  }
  private get silenceThreshold(): number {
    return this.settings.transcriptionSilenceThreshold ?? 0.001;
  }

  // Constants
  private readonly SAMPLE_RATE = 16000;
  private readonly BYTES_PER_SAMPLE = 2;
  private readonly CHUNK_MS = 100; // Process in 100ms chunks for VAD

  onTranscript: ((segment: TranscriptSegment) => void) | null = null;
  onStatus: ((status: { status: 'loading' | 'ready' | 'error' | 'transcribing'; progress?: number; error?: string; model?: string }) => void) | null = null;

  constructor(settings: Settings) {
    super();
    this.settings = settings;
    this.languageCode = this.mapLanguage(settings.whisperLanguage || 'en');
  }

  updateSettings(settings: Settings) {
    const providerChanged = settings.transcriptionProvider !== this.settings.transcriptionProvider;
    this.settings = settings;
    this.languageCode = this.mapLanguage(settings.whisperLanguage || 'en');
    if (providerChanged && this.isInitialized) {
      this.isInitialized = false;
      void this.initialize();
    }
  }

  setDiarizer(diarizer: SpeakerDiarizer) {
    this.diarizer = diarizer;
  }
  
  private diarizer: SpeakerDiarizer | null = null;

  private mapLanguage(lang: string): string {
    const langMap: Record<string, string> = {
      english: 'en', spanish: 'es', french: 'fr', german: 'de',
      italian: 'it', portuguese: 'pt', russian: 'ru', chinese: 'zh',
      japanese: 'ja', korean: 'ko', arabic: 'ar', hindi: 'hi',
      auto: 'auto',
    };
    return langMap[lang.toLowerCase()] || lang;
  }

  private activeApiProfile(): { baseUrl: string; apiKey: string; model: string; name: string } {
    const profiles = this.settings.transcriptionProfiles ?? [];
    const selected = profiles.find((p) => p.id === this.settings.selectedTranscriptionProfile) ?? profiles[0];
    if (selected) {
      return {
        baseUrl: (selected.baseUrl || '').trim().replace(/\/+$/, ''),
        apiKey: (selected.apiKey || '').trim(),
        model: (selected.model || 'whisper-1').trim(),
        name: selected.name || selected.model,
      };
    }
    return {
      baseUrl: (this.settings.transcriptionApiBaseUrl || '').trim().replace(/\/+$/, ''),
      apiKey: (this.settings.transcriptionApiKey || '').trim(),
      model: (this.settings.transcriptionApiModel || 'whisper-1').trim(),
      name: this.settings.transcriptionApiModel || 'whisper-1',
    };
  }

  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    this.emitStatus({ status: 'loading', progress: 0 });

    if (this.settings.transcriptionProvider === 'api') {
      const profile = this.activeApiProfile();
      if (!profile.baseUrl) {
        throw new Error(
          'Transcription API is not configured. Open Settings → API → Transcription, add a Base URL + API key (e.g. Groq https://api.groq.com/openai/v1), or switch to Local (offline).',
        );
      }
      this.isInitialized = true;
      this.emitStatus({ status: 'ready', progress: 100, model: `api:${profile.model}` });
      console.log('[Whisper] transcription provider: API →', profile.name, '|', profile.baseUrl);
      
      // Initialize VAD for API mode too
      await this.initVAD();
      return;
    }

    try {
      const whisperPath = await this.getWhisperBinary();
      if (!whisperPath) throw new Error('whisper.cpp binary not found. Reinstall the app.');

      const existing = this.findExistingModel();
      this.isInitialized = true;

      if (existing) {
        this.emitStatus({ status: 'ready', progress: 100 });
        console.log('[Whisper] ready:', path.basename(existing));
      } else {
        this.emitStatus({ status: 'loading', progress: 0 });
        console.log('[Whisper] binary ready, model', this.modelFilename(), 'will download on first use');
      }

      await this.initVAD();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[Whisper] init error:', message);
      this.emitStatus({ status: 'error', error: message });
      throw error;
    }
  }

  private async initVAD(): Promise<void> {
    try {
      // @ricky0123/vad-web exports MicVAD class
      this.vadInstance = new MicVAD({
        // WebRTC VAD settings
        positiveSpeechThreshold: 0.5,
        negativeSpeechThreshold: 0.35,
        minSpeechFrames: 3,
        preSpeechPadFrames: 2,
        redemptionFrames: 10,
      });
      this.vadEnabled = true;
      console.log('[Whisper] VAD initialized (WebRTC)');
    } catch (e) {
      console.warn('[Whisper] VAD not available, falling back to RMS:', e);
      this.vadEnabled = false;
    }
  }

  private findExistingModel(): string | null {
    const name = this.modelFilename();
    const bundled = path.join(bundledModelsDir(), name);
    if (fs.existsSync(bundled)) return bundled;
    const local = path.join(modelsDir(), name);
    if (fs.existsSync(local)) return local;
    return null;
  }

  private async getWhisperBinary(): Promise<string | null> {
    const candidates = [
      path.join(whisperBinDir(), 'whisper-cli.exe'),
      path.join(whisperBinDir(), 'main.exe'),
      path.join(whisperBinDir(), 'whisper.exe'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    try {
      await new Promise<void>((resolve, reject) => {
        execFile('whisper-cli', ['--help'], { timeout: 5000 }, (err) => (err ? reject(err) : resolve()));
      });
      return 'whisper-cli';
    } catch {
      return null;
    }
  }

  private modelFilename(): string {
    return `ggml-${this.settings.whisperModel || 'base'}.bin`;
  }

  /** Build a short glossary prompt to bias ASR toward names / tech jargon. */
  private keytermsPrompt(): string {
    const raw = (this.settings.transcriptionKeyterms || '').trim();
    if (!raw) return '';
    const terms = raw
      .split(/[,\n;]/)
      .map((term) => term.trim())
      .filter(Boolean)
      .slice(0, 40)
      .join(', ');
    return terms ? `Glossary: ${terms}.` : '';
  }

  private async getModelPath(): Promise<string> {
    const existing = this.findExistingModel();
    if (existing) return existing;
    const downloaded = await this.downloadModel(this.modelFilename());
    this.emitStatus({ status: 'ready', progress: 100 });
    return downloaded;
  }

  private async downloadModel(modelName: string): Promise<string> {
    if (this.downloading) return this.downloading;

    this.downloading = (async () => {
      const url = MODEL_URLS[modelName];
      if (!url) throw new Error(`Unknown Whisper model: ${modelName}`);

      const target = path.join(modelsDir(), modelName);
      const tmp = `${target}.part`;
      this.emitStatus({ status: 'loading', progress: 5 });
      console.log('[Whisper] downloading model', modelName);

      const res = await fetch(url);
      if (!res.ok || !res.body) throw new Error(`Model download failed (${res.status})`);

      const total = Number(res.headers.get('content-length') || 0);
      let got = 0;
      const out = fs.createWriteStream(tmp);

      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        const buf = Buffer.from(chunk as Uint8Array);
        got += buf.length;
        out.write(buf);
        if (total) {
          this.emitStatus({ status: 'loading', progress: 5 + Math.floor((got / total) * 90) });
        }
      }
      await new Promise<void>((resolve, reject) => out.end((err?: Error) => (err ? reject(err) : resolve())));
      fs.renameSync(tmp, target);
      this.emitStatus({ status: 'loading', progress: 95 });
      console.log('[Whisper] model saved:', target);
      return target;
    })();

    try {
      return await this.downloading;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.emitStatus({ status: 'error', error: msg });
      throw e;
    } finally {
      this.downloading = null;
    }
  }

  private makeWav(pcm: Buffer): Buffer {
    const header = Buffer.alloc(44);
    const byteRate = this.SAMPLE_RATE * this.BYTES_PER_SAMPLE;
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(this.SAMPLE_RATE, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(this.BYTES_PER_SAMPLE, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
  }

  private writeWav(pcm: Buffer, file: string): void {
    fs.writeFileSync(file, this.makeWav(pcm));
  }

  // ============================================================
  // ROLLING BUFFER - Always keeps last 30 seconds
  // ============================================================

  private appendToRollingBuffer(audioData: Buffer, timestamp: number): void {
    if (audioData.length === 0) return;

    this.rollingBuffer = Buffer.concat([this.rollingBuffer, audioData]);
    this.bufferChunks.push({ at: timestamp, bytes: audioData.length });

    // Drop whole chunks from the front until we are back inside the capacity.
    while (this.rollingBuffer.length > this.ROLLING_BUFFER_BYTES && this.bufferChunks.length > 1) {
      const first = this.bufferChunks.shift();
      if (!first) break;
      this.rollingBuffer = this.rollingBuffer.subarray(first.bytes);
    }
  }

  /**
   * Return the last `windowMs` of audio (or the window ending at `fromTimestamp`).
   *
   * Chunk timestamps are real arrival times and are never rewritten. An earlier
   * version shifted every timestamp when the buffer trimmed, so after a minute
   * the window start landed after every chunk and the slice came back empty —
   * transcription silently stopped mid-interview.
   */
  private getRollingBufferWindow(windowMs: number, fromTimestamp?: number): Buffer {
    if (this.rollingBuffer.length === 0 || this.bufferChunks.length === 0) return Buffer.alloc(0);

    const endTime = fromTimestamp ?? Date.now();
    const startTime = endTime - windowMs;

    let bytes = 0;
    for (let i = this.bufferChunks.length - 1; i >= 0; i -= 1) {
      const chunk = this.bufferChunks[i];
      if (chunk.at > endTime) continue; // newer than the requested window end
      bytes += chunk.bytes;
      // Include the chunk that straddles the start so the window is not short.
      if (chunk.at <= startTime) break;
    }

    if (bytes <= 0) return Buffer.alloc(0);
    return this.rollingBuffer.subarray(Math.max(0, this.rollingBuffer.length - bytes));
  }

  // ============================================================
  // CONTINUOUS MICRO-TRANSCRIPTION
  // ============================================================

  private startContinuousTranscription(): void {
    if (this.continuousTranscriptionTimer) return;
    
    this.isContinuousTranscribing = true;
    this.resetTranscriptState();
    this.continuousTranscriptionTimer = setInterval(() => {
      this.submitMicroTranscription();
    }, this.MICRO_TRANSCRIPTION_INTERVAL_MS);
    
    console.log('[Whisper] Continuous transcription started (1s interval, 3.5s windows, overlap-deduped)');
  }

  private stopContinuousTranscription(): void {
    if (this.continuousTranscriptionTimer) {
      clearInterval(this.continuousTranscriptionTimer);
      this.continuousTranscriptionTimer = null;
    }
    this.isContinuousTranscribing = false;
    console.log('[Whisper] Continuous transcription stopped');
  }

  private async submitMicroTranscription(): Promise<void> {
    if (this.pendingTranscriptions >= this.maxConcurrentTranscriptions) return;
    if (this.rollingBuffer.length === 0) return;

    const windowMs = this.MICRO_WINDOW_MS;
    const audioWindow = this.getRollingBufferWindow(windowMs);
    if (audioWindow.length === 0) return;

    // Do not pay for silence: a muted endpoint or a paused call would otherwise
    // POST a silent WAV every second (cost) and risk hallucinated filler text.
    if (this.isSilent(audioWindow)) return;

    const seq = this.microSeq++;
    const timestamp = Date.now();
    this.pendingTranscriptions++;

    try {
      const text = await this.transcribeAudioBuffer(audioWindow);
      const usable = text.trim() && !this.isHallucination(text) ? text : '';
      if (seq >= this.nextEmitSeq) this.microResults.set(seq, { text: usable, timestamp });
    } catch (e) {
      console.error('[Whisper] Micro-transcription error:', e);
      if (seq >= this.nextEmitSeq) this.microResults.set(seq, { text: '', timestamp });
    } finally {
      this.pendingTranscriptions--;
      this.flushMicroResults();
    }
  }

  /** Emit buffered windows strictly in submission order. */
  private flushMicroResults(): void {
    for (;;) {
      const next = this.microResults.get(this.nextEmitSeq);
      if (!next) break;
      this.microResults.delete(this.nextEmitSeq);
      this.nextEmitSeq += 1;
      if (next.text) this.emitTranscript(next.text, next.timestamp);
    }
    // A request that never settles must not stall the queue forever.
    if (this.microResults.size > 40) {
      this.microResults.clear();
      this.nextEmitSeq = this.microSeq;
    }
  }

  // ============================================================
  // PUBLIC API
  // ============================================================

  async processAudio(audioData: Buffer): Promise<void> {
    if (!this.isInitialized) return;

    const timestamp = Date.now();
    
    // Append to rolling buffer (always)
    this.appendToRollingBuffer(audioData, timestamp);

    // Start continuous transcription if not running
    if (!this.isContinuousTranscribing && this.isInitialized) {
      this.startContinuousTranscription();
    }
  }

  /** Force transcription from rolling buffer at specific time — THE KEY FIX */
  async forceTranscribe(atTimestamp?: number): Promise<string | null> {
    if (!this.isInitialized || this.rollingBuffer.length === 0) {
      console.warn('[Whisper] forceTranscribe: no audio in rolling buffer');
      return null;
    }

    const windowMs = 3000; // 3 seconds for force transcribe
    const audioWindow = this.getRollingBufferWindow(windowMs, atTimestamp);
    
    if (audioWindow.length === 0) {
      console.warn('[Whisper] forceTranscribe: no audio in window');
      return null;
    }

    console.log('[Whisper] Force transcribe from rolling buffer:', 
      atTimestamp ? `at ${new Date(atTimestamp).toISOString()}` : 'latest', 
      `${audioWindow.length} bytes`);

    try {
      const text = await this.transcribeAudioBuffer(audioWindow);
      if (text.trim() && !this.isHallucination(text)) {
        const segment = this.createTranscriptSegment({ text, timestamp: atTimestamp ?? Date.now() });
        // Manual trigger always emits, but remember the words so the next
        // continuous window does not repeat them.
        this.committedWords.push(...text.trim().split(/\s+/).map((w) => w.toLowerCase().replace(/[^a-z0-9']/g, '')).filter(Boolean));
        if (this.committedWords.length > 300) this.committedWords = this.committedWords.slice(-300);
        this.lastEmittedAt = Date.now();
        this.onTranscript?.(segment);
        return text;
      }
    } catch (e) {
      console.error('[Whisper] forceTranscribe error:', e);
    }
    return null;
  }

  // ============================================================
  // TRANSCRIPTION IMPLEMENTATION
  // ============================================================

  private async transcribeAudioBuffer(audioBuffer: Buffer): Promise<string> {
    if (this.settings.transcriptionProvider === 'api') {
      const tempDir = path.join(os.tmpdir(), 'interview-claudepilte-whisper');
      fs.mkdirSync(tempDir, { recursive: true });
      const wavFile = path.join(tempDir, `micro_${Date.now()}_${this.tempFileCounter++}.wav`);
      this.writeWav(audioBuffer, wavFile);
      try {
        return await this.transcribeWithApi(wavFile);
      } finally {
        try { fs.unlinkSync(wavFile); } catch {}
      }
    }

    const whisperPath = await this.getWhisperBinary();
    const modelPath = await this.getModelPath();
    if (!whisperPath) throw new Error('whisper.cpp binary not available');
    return this.runWhisper(whisperPath, modelPath, audioBuffer);
  }

  private async transcribeWithApi(wavFile: string): Promise<string> {
    const { baseUrl: base, apiKey: key, model } = this.activeApiProfile();
    if (!base) throw new Error('Transcription API not configured');

    const wav = fs.readFileSync(wavFile);
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), path.basename(wavFile));
    form.append('model', model);
    form.append('response_format', 'json');
    if (this.languageCode && this.languageCode !== 'auto') form.append('language', this.languageCode);
    const keyterms = this.keytermsPrompt();
    if (keyterms) form.append('prompt', keyterms);

    // A provider that never answers must not freeze the pipeline forever.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const res = await fetch(`${base}/audio/transcriptions`, {
      method: 'POST',
      // Local whisper servers often run without auth — only send a Bearer when a key exists.
      headers: key ? { Authorization: `Bearer ${key}` } : undefined,
      body: form,
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    const raw = await res.text();
    if (!res.ok) throw new Error(`Transcription API HTTP ${res.status}: ${raw.slice(0, 300)}`);
    try {
      const parsed = JSON.parse(raw) as { text?: string };
      return String(parsed.text ?? '').trim();
    } catch {
      return raw.trim();
    }
  }

  private runWhisper(binary: string, modelPath: string, wavFileOrBuffer: string | Buffer): Promise<string> {
    return new Promise((resolve, reject) => {
      const args = [
        '-m', modelPath,
        '-f', typeof wavFileOrBuffer === 'string' ? wavFileOrBuffer : '/dev/stdin',
        '-l', this.languageCode,
        '-nt', '-np',
      ];

      if (this.settings.whisperDevice !== 'cuda') {
        args.push('--no-gpu');
      }

      const keyterms = this.keytermsPrompt();
      if (keyterms) args.push('--prompt', keyterms);

      const child = spawn(binary, args, { 
        windowsHide: true,
        stdio: typeof wavFileOrBuffer === 'string' ? 'ignore' : ['pipe', 'pipe', 'pipe']
      });

      if (typeof wavFileOrBuffer !== 'string' && child.stdin) {
        child.stdin.write(wavFileOrBuffer);
        child.stdin.end();
      }

      this.whisperProcesses.add(child);

      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (d: Buffer) => (stdout += d.toString()));
      child.stderr?.on('data', (d: Buffer) => (stderr += d.toString()));

      child.on('error', (error) => {
        this.whisperProcesses.delete(child);
        reject(error);
      });
      child.on('close', (code) => {
        this.whisperProcesses.delete(child);
        const out = stdout.trim();
        if (code === 0) return resolve(this.cleanText(out));
        if (out) return resolve(this.cleanText(out));
        reject(new Error(`whisper.cpp exited ${code}: ${stderr.slice(-300)}`));
      });
    });
  }

  private isSilent(pcm: Buffer): boolean {
    if (!this.vadEnabled || !this.vadInstance) {
      // Fallback to RMS
      const samples = Math.floor(pcm.length / 2);
      if (samples === 0) return true;
      let sum = 0;
      const step = Math.max(1, Math.floor(samples / 24000));
      let counted = 0;
      for (let i = 0; i < samples; i += step) {
        const value = pcm.readInt16LE(i * 2) / 32768;
        sum += value * value;
        counted += 1;
      }
      const rms = Math.sqrt(sum / counted);
      return rms < this.silenceThreshold;
    }

    // Use WebRTC VAD
    try {
      const frameSize = 480; // 30ms at 16kHz
      const frames = Math.floor(pcm.length / (frameSize * 2));
      let speechFrames = 0;
      
      for (let i = 0; i < frames; i++) {
        const frame = pcm.subarray(i * frameSize * 2, (i + 1) * frameSize * 2);
        const isSpeech = this.vadInstance.process(frame);
        if (isSpeech) speechFrames++;
      }
      
      const speechRatio = speechFrames / frames;
      return speechRatio < 0.1; // Less than 10% speech = silence
    } catch (e) {
      // Fallback to RMS
      const samples = Math.floor(pcm.length / 2);
      if (samples === 0) return true;
      let sum = 0;
      const step = Math.max(1, Math.floor(samples / 24000));
      let counted = 0;
      for (let i = 0; i < samples; i += step) {
        const value = pcm.readInt16LE(i * 2) / 32768;
        sum += value * value;
        counted += 1;
      }
      const rms = Math.sqrt(sum / counted);
      return rms < this.silenceThreshold;
    }
  }

  private isHallucination(text: string): boolean {
    const normalized = text.trim().toLowerCase().replace(/[.!?,]+$/, '');
    if (normalized.length === 0) return true;
    const fillers = ['you', 'thank you', 'thanks', 'bye', 'okay', 'hmm', 'mm', 'music', 'applause', 'silence'];
    if (fillers.includes(normalized)) return true;
    if (/^[\[(].*[\])]$/.test(normalized)) return true;
    return false;
  }

  private cleanText(raw: string): string {
    return raw
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^\[[\d:.\s\->]+\]$/.test(l))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Append a transcription window to the running transcript without repeating
   * words an overlapping window already produced. This is what stops the AI
   * from seeing the same question dozens of times and answering it repeatedly.
   */
  private emitTranscript(rawText: string, timestamp: number): void {
    const words = rawText.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return;
    const now = Date.now();

    // After a long pause the previous context no longer applies.
    if (now - this.lastEmittedAt > 45000) this.committedWords = [];

    const norm = (word: string) => word.toLowerCase().replace(/[^a-z0-9']/g, '');
    const committedTail = this.committedWords.slice(-40).map(norm);
    const incoming = words.map(norm);

    // Longest suffix of the committed transcript matching this window's prefix.
    let overlap = 0;
    for (let k = Math.min(committedTail.length, incoming.length); k > 0; k -= 1) {
      let matches = true;
      for (let i = 0; i < k; i += 1) {
        if (committedTail[committedTail.length - k + i] !== incoming[i]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        overlap = k;
        break;
      }
    }

    const remainder = words.slice(overlap);
    const remainderNorm = remainder.map(norm).filter(Boolean);
    if (remainderNorm.length === 0) return; // pure repeat of already-emitted audio

    this.committedWords.push(...remainderNorm);
    if (this.committedWords.length > 300) this.committedWords = this.committedWords.slice(-300);
    this.lastEmittedAt = now;
    this.onTranscript?.(this.createTranscriptSegment({ text: remainder.join(' '), timestamp }));
  }

  /** Forget overlap state (new listening session / manual reset). */
  resetTranscriptState(): void {
    this.committedWords = [];
    this.lastEmittedAt = 0;
    this.microResults.clear();
    // Keep the sequence monotonic: requests that were already in flight belong
    // to the previous session and must be ignored, not emitted after a reset.
    this.nextEmitSeq = this.microSeq;
  }

  private createTranscriptSegment(result: { text: string; timestamp?: number }): TranscriptSegment {    const now = result.timestamp ?? Date.now();
    return {
      id: `seg_${++this.segmentId}_${now}`,
      speaker: this.detectSpeaker(result.text),
      text: result.text.trim(),
      timestamp: now,
      confidence: 0.9,
      isFinal: true,
    };
  }

  private detectSpeaker(text: string): 'interviewer' | 'candidate' | 'system' {
    // Meeting mode: when only the call output is captured, every segment is the
    // other side of the call. Guessing from question words alone mislabels
    // statements like "So, my team owns the payments service".
    if (this.settings.microphoneEnabled === false && this.settings.systemAudioEnabled !== false) {
      return 'interviewer';
    }
    const questionPatterns = [
      /\?$/, 
      /^(what|how|why|when|where|who|which|can you|could you|tell me|describe|explain|define)\b/i,
      /^(introduce yourself|walk me through|give me an example|what is your|what are your)\b/i,
      /\b(?:experience|background|project|role|responsibility|challenge|strength|weakness)\b/i
    ];
    return questionPatterns.some((p) => p.test(text)) ? 'interviewer' : 'candidate';
  }

  private emitStatus(status: { status: 'loading' | 'ready' | 'error' | 'transcribing'; progress?: number; error?: string; model?: string }) {
    this.onStatus?.(status);
  }

  /** Verify the configured transcription API with a 1-second silent clip. */
  async testApiConnection(): Promise<{ success: boolean; response?: string; error?: string }> {
    try {
      const { baseUrl: base, apiKey: key, model, name } = this.activeApiProfile();
      if (!base) return { success: false, error: 'Add a transcription API first (Settings → API → Transcription), then test.' };

      const pcm = Buffer.alloc(this.SAMPLE_RATE * this.BYTES_PER_SAMPLE); // 1s s16le silence
      const wav = this.makeWav(pcm);
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'test.wav');
      form.append('model', model);
      form.append('response_format', 'json');

      const res = await fetch(`${base}/audio/transcriptions`, {
        method: 'POST',
        headers: key ? { Authorization: `Bearer ${key}` } : undefined,
        body: form,
      });
      const raw = await res.text();
      if (!res.ok) {
        return { success: false, error: `HTTP ${res.status}: ${raw.slice(0, 300)}` };
      }
      try {
        const parsed = JSON.parse(raw) as { text?: string };
        return { success: true, response: parsed.text?.trim() ? parsed.text.trim() : '(API reachable — empty transcription of silence, as expected)' };
      } catch {
        return { success: true, response: raw.slice(0, 300) || '(API reachable)' };
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async shutdown(): Promise<void> {
    this.stopContinuousTranscription();
    this.resetTranscriptState();
    for (const child of this.whisperProcesses) {
      try { child.kill(); } catch {}
    }
    this.whisperProcesses.clear();
    this.isInitialized = false;
    this.rollingBuffer = Buffer.alloc(0);
    this.bufferChunks = [];
  }
}