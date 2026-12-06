import { useCallback, useRef } from 'react';

export interface CaptureOptions {
  systemAudio: boolean;
  microphone: boolean;
  /**
   * How to capture the interviewer / call output.
   * - `loopback` (default): Electron desktopCapturer loopback of the default output.
   * - `input`: a routed device such as VB-Cable "CABLE Output" or "Stereo Mix".
   */
  audioSourceMode?: 'loopback' | 'input';
  /** Input device id used when audioSourceMode === 'input'. */
  systemInputDeviceId?: string;
  micDeviceId?: string;
  /** Play the captured system audio back to the user's real speakers/headphones. */
  monitorEnabled?: boolean;
  /** Output device id for monitoring ('' = default output). */
  monitorOutputDeviceId?: string;
  onLevel?: (level: number) => void;
  /** Fired once when captured system audio has been digitally silent for a few seconds. */
  onSilentWarning?: () => void;
}

const SILENCE_RMS = 0.0009;
const SILENCE_WARN_MS = 4000;
const TARGET_RATE = 16000;

/** Linear-interpolation resample to 16 kHz (used when a driver refuses 16k). */
function resampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (Math.abs(sourceRate - TARGET_RATE) < 1) return input;
  const ratio = sourceRate / TARGET_RATE;
  const length = Math.floor(input.length / ratio);
  const output = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const position = i * ratio;
    const index = Math.floor(position);
    const fraction = position - index;
    const a = input[index] ?? 0;
    const b = input[index + 1] ?? a;
    output[i] = a + (b - a) * fraction;
  }
  return output;
}

export const VB_CABLE_HINT =
  'No usable system audio. Many Realtek / Intel SST laptops block loopback capture. ' +
  'Fix: install VB-Cable (vb-audio.com/Cable), set Windows Output = "CABLE Input", then open ' +
  'Settings → API → Audio Sources → System audio source = "Input device (VB-Cable)" and pick "CABLE Output".';

/**
 * Captures system (loopback / routed input) and/or microphone audio in the
 * renderer using Web Audio, resamples to 16 kHz mono s16le and streams it to
 * the main process.
 *
 * Optional monitoring replays the captured system audio to the user's real
 * headphones — required when Windows output is routed to a virtual cable, which
 * otherwise makes the call completely inaudible.
 */
export function useAudioCapture() {
  const contextRef = useRef<AudioContext | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sinkRef = useRef<GainNode | null>(null);
  const monitorRef = useRef<HTMLAudioElement[]>([]);
  const runningRef = useRef(false);
  const warnedSilentRef = useRef(false);

  const stop = useCallback(async () => {
    runningRef.current = false;
    warnedSilentRef.current = false;
    try {
      processorRef.current?.disconnect();
      processorRef.current = null;
      sinkRef.current?.disconnect();
      sinkRef.current = null;

      monitorRef.current.forEach((el) => {
        try {
          el.pause();
          el.srcObject = null;
          el.remove();
        } catch {
          /* ignore */
        }
      });
      monitorRef.current = [];

      streamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      streamsRef.current = [];
      if (contextRef.current) {
        await contextRef.current.close().catch(() => undefined);
        contextRef.current = null;
      }
    } catch (error) {
      console.warn('[Audio] stop failed', error);
    }
  }, []);

  const start = useCallback(
    async (options: CaptureOptions) => {
      if (runningRef.current) return;
      const {
        systemAudio,
        microphone,
        audioSourceMode = 'loopback',
        systemInputDeviceId,
        micDeviceId,
        monitorEnabled,
        monitorOutputDeviceId,
        onLevel,
        onSilentWarning,
      } = options;

      try {
        // 16 kHz keeps every downstream stage cheap. Some virtual/legacy drivers
        // reject the option, so fall back to the device default rate.
        let context: AudioContext;
        try {
          context = new AudioContext({ sampleRate: 16000 });
        } catch {
          context = new AudioContext();
        }
        contextRef.current = context;
        if (context.state === 'suspended') {
          await context.resume().catch(() => undefined);
        }

        const sources: MediaStreamAudioSourceNode[] = [];
        let systemStream: MediaStream | null = null;

        if (systemAudio && audioSourceMode === 'input') {
          // Routed capture: the meeting app plays into a virtual cable / Stereo
          // Mix and we record the matching input device.
          try {
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: systemInputDeviceId ? { deviceId: { exact: systemInputDeviceId } } : true,
            });
            if (stream.getAudioTracks().length === 0) throw new Error('Selected input device has no audio track.');
            systemStream = stream;
          } catch (err) {
            const detail = err instanceof Error && err.message ? err.message : String(err);
            throw new Error(`Could not open the system-audio input device (${detail}). ${VB_CABLE_HINT}`);
          }
        } else if (systemAudio) {
          try {
            const loopback = await window.electronAPI.getLoopbackSource();
            if (!loopback) throw new Error('no screen source available');

            const desktopStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                mandatory: {
                  chromeMediaSource: 'desktop',
                  chromeMediaSourceId: loopback.id,
                },
              },
              video: {
                mandatory: {
                  chromeMediaSource: 'desktop',
                  chromeMediaSourceId: loopback.id,
                },
              },
            } as unknown as MediaStreamConstraints);

            // Video track is only a by-product of the capture request.
            desktopStream.getVideoTracks().forEach((track) => track.stop());

            if (desktopStream.getAudioTracks().length === 0) {
              desktopStream.getTracks().forEach((track) => track.stop());
              throw new Error('the system output returned no audio track');
            }
            systemStream = desktopStream;
          } catch (err) {
            const detail = err instanceof Error && err.message ? err.message : String(err);
            throw new Error(`System audio loopback failed (${detail}). ${VB_CABLE_HINT}`);
          }
        }

        if (systemStream) {
          streamsRef.current.push(systemStream);
          sources.push(context.createMediaStreamSource(systemStream));
        }

        if (microphone) {
          try {
            const micStream = await navigator.mediaDevices.getUserMedia({
              audio: micDeviceId ? { deviceId: { exact: micDeviceId } } : true,
            });
            if (micStream.getAudioTracks().length === 0) throw new Error('no audio track');
            streamsRef.current.push(micStream);
            sources.push(context.createMediaStreamSource(micStream));
          } catch (err) {
            const detail = err instanceof Error && err.message ? err.message : String(err);
            throw new Error(
              `Microphone could not be opened (${detail}). Pick another microphone in Settings → API → Audio Sources.`,
            );
          }
        }

        if (sources.length === 0) {
          throw new Error('Enable system audio or microphone in Settings → API → Audio Sources.');
        }

        // ---- Monitoring: replay captured system audio to real headphones ----
        // Never monitor the microphone (instant feedback loop).
        if (monitorEnabled && systemStream) {
          try {
            const el = document.createElement('audio');
            el.autoplay = true;
            el.muted = false;
            el.volume = 1;
            el.style.display = 'none';
            el.srcObject = systemStream;
            const anyEl = el as unknown as { setSinkId?: (id: string) => Promise<void> };
            if (monitorOutputDeviceId && typeof anyEl.setSinkId === 'function') {
              await anyEl.setSinkId(monitorOutputDeviceId).catch(() => undefined);
            }
            document.body.appendChild(el);
            await el.play().catch((err) => console.warn('[Audio] monitor play blocked:', err));
            monitorRef.current.push(el);
          } catch (err) {
            console.warn('[Audio] monitor setup failed:', err);
          }
        }

        const processor = context.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        const sink = context.createGain();
        sink.gain.value = 0; // keep the graph alive without echoing audio back
        sinkRef.current = sink;

        sources.forEach((source) => {
          const gain = context.createGain();
          gain.gain.value = sources.length > 1 ? 0.7 : 1;
          source.connect(gain).connect(processor);
        });

        processor.connect(sink).connect(context.destination);

        let silentSince = 0;

        processor.onaudioprocess = (event) => {
          if (!runningRef.current) return;
          const raw = event.inputBuffer.getChannelData(0);
          // Some drivers only offer 44.1/48 kHz even when 16 kHz is requested —
          // without this the transcript would be sped up and unintelligible.
          const input = context.sampleRate === TARGET_RATE ? raw : resampleTo16k(raw, context.sampleRate);
          const pcm = new Int16Array(input.length);
          let sum = 0;
          for (let i = 0; i < input.length; i += 1) {
            const sample = Math.max(-1, Math.min(1, input[i]));
            pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
            sum += sample * sample;
          }
          const rms = Math.sqrt(sum / input.length);
          onLevel?.(Math.min(1, rms * 6));
          window.electronAPI.sendAudioChunk(pcm.buffer);

          // Digital-silence watchdog: catches "listening" with no audio routed in.
          if (rms < SILENCE_RMS) {
            if (!silentSince) silentSince = Date.now();
            if (!warnedSilentRef.current && Date.now() - silentSince > SILENCE_WARN_MS) {
              warnedSilentRef.current = true;
              onSilentWarning?.();
            }
          } else {
            silentSince = 0;
            if (rms > SILENCE_RMS * 8) warnedSilentRef.current = false;
          }
        };

        runningRef.current = true;
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Audio capture failed — check Settings → API → Audio Sources.';
        console.error('[Audio] start failed:', message);
        await stop();
        throw new Error(message);
      }
    },
    [stop],
  );

  return { start, stop, isRunning: () => runningRef.current };
}
