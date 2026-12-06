import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { resourcesRoot } from '../paths';

export interface DiarizationSegment {
  speaker: 'interviewer' | 'candidate' | 'unknown';
  startTime: number;
  endTime: number;
  confidence: number;
}

export interface DiarizationResult {
  segments: DiarizationSegment[];
  numSpeakers: number;
}

export interface SpeakerEmbedding {
  vector: Float32Array;
  timestamp: number;
}

/**
 * Local speaker diarization using ONNX Runtime
 * Models: pyannote/segmentation-3.0 + pyannote/embedding
 * Converted to ONNX for local inference
 */
export class SpeakerDiarizer {
  private session: any = null;
  private embeddingSession: any = null;
  private readonly SAMPLE_RATE = 16000;
  private readonly FRAME_SIZE = 480;
  private readonly EMBEDDING_DIM = 192;

  private speakerEmbeddings: Map<string, Float32Array[]> = new Map();
  private speakerLabels: Map<string, 'interviewer' | 'candidate'> = new Map();
  private nextSpeakerId = 0;

  private minSegmentDuration = 0.5;
  private maxSpeakers = 4;
  private clusteringThreshold = 0.75;

  async initialize(modelDir?: string): Promise<void> {
    const baseDir = modelDir || path.join(resourcesRoot(), 'models');
    
    try {
      const ort = await import('onnxruntime-node');
      
      const segModelPath = path.join(baseDir, 'pyannote-segmentation.onnx');
      if (fs.existsSync(segModelPath)) {
        this.session = await ort.InferenceSession.create(segModelPath, {
          executionProviders: ['cpu'],
          graphOptimizationLevel: 'all',
        });
        console.log('[Diarizer] Loaded segmentation model');
      }
      
      const embModelPath = path.join(baseDir, 'pyannote-embedding.onnx');
      if (fs.existsSync(embModelPath)) {
        this.embeddingSession = await ort.InferenceSession.create(embModelPath, {
          executionProviders: ['cpu'],
          graphOptimizationLevel: 'all',
        });
        console.log('[Diarizer] Loaded embedding model');
      }
      
      if (!this.session && !this.embeddingSession) {
        console.warn('[Diarizer] No ONNX models found, using fallback diarization');
      }
    } catch (e) {
      console.warn('[Diarizer] ONNX Runtime not available, using fallback diarization:', e instanceof Error ? e.message : String(e));
    }
  }
  
  async diarize(pcm: Buffer, sampleRate: number = 16000): Promise<DiarizationResult> {
    const audio16k = sampleRate === 16000 ? pcm : this.resample(pcm, sampleRate, 16000);
    
    if (this.session && this.embeddingSession) {
      return this.diarizeWithONNX(audio16k);
    }
    
    return this.fallbackDiarize(audio16k);
  }
  
  private async diarizeWithONNX(pcm: Buffer): Promise<DiarizationResult> {
    const vadSegments = await this.runSegmentation(pcm);
    const embeddings = await this.extractEmbeddings(pcm, vadSegments);
    const clusters = this.clusterSpeakers(embeddings);
    const labeled = this.assignLabels(clusters, vadSegments);
    
    return {
      segments: labeled,
      numSpeakers: clusters.size,
    };
  }
  
  private async runSegmentation(pcm: Buffer): Promise<Array<{start: number, end: number}>> {
    if (!this.session) return this.fallbackVAD(pcm);
    
    const float32 = this.pcmToFloat32(pcm);
    const input = new Float32Array(float32);
    
    try {
      const feeds = { waveform: new this.session.inputType(input, [1, 1, input.length]) };
      const results = await this.session.run(feeds);
      const output = results[this.session.outputNames[0]] as Float32Array;
      return this.parseSegmentationOutput(output);
    } catch (e) {
      console.error('[Diarizer] Segmentation failed:', e);
      return this.fallbackVAD(pcm);
    }
  }
  
  private async extractEmbeddings(pcm: Buffer, segments: Array<{start: number, end: number}>): Promise<{vector: Float32Array, timestamp: number}[]> {
    if (!this.embeddingSession) return [];
    
    const embeddings: {vector: Float32Array, timestamp: number}[] = [];
    
    for (const seg of segments) {
      const startSample = Math.floor(seg.start * this.SAMPLE_RATE);
      const endSample = Math.floor(seg.end * this.SAMPLE_RATE);
      const segmentPcm = pcm.subarray(startSample * 2, endSample * 2);
      
      if (segmentPcm.length < this.SAMPLE_RATE * 0.5) continue;
      
      try {
        const float32 = this.pcmToFloat32(segmentPcm);
        const feeds = { waveform: new this.embeddingSession.inputType(new Float32Array(float32), [1, 1, float32.length]) };
        const results = await this.embeddingSession.run(feeds);
        const embedding = results[this.embeddingSession.outputNames[0]] as Float32Array;
        
        embeddings.push({
          vector: new Float32Array(embedding),
          timestamp: (seg.start + seg.end) / 2,
        });
      } catch (e) {
        console.warn('[Diarizer] Embedding extraction failed for segment:', e);
      }
    }
    
    return embeddings;
  }
  
  private clusterSpeakers(embeddings: {vector: Float32Array, timestamp: number}[]): Map<number, {vector: Float32Array, timestamp: number}[]> {
    const clusters = new Map<number, {vector: Float32Array, timestamp: number}[]>();
    let nextClusterId = 0;
    
    for (const emb of embeddings) {
      let bestCluster = -1;
      let bestSim = -1;
      
      for (const [clusterId, members] of clusters) {
        let simSum = 0;
        for (const member of members) {
          simSum += this.cosineSimilarity(emb.vector, member.vector);
        }
        const avgSim = simSum / members.length;
        if (avgSim > bestSim && avgSim > this.clusteringThreshold) {
          bestSim = avgSim;
          bestCluster = clusterId;
        }
      }
      
      if (bestCluster >= 0) {
        clusters.get(bestCluster)!.push({ vector: emb.vector, timestamp: emb.timestamp });
      } else {
        clusters.set(nextClusterId++, [{ vector: emb.vector, timestamp: emb.timestamp }]);
      }
    }
    
    return clusters;
  }
  
  private assignLabels(clusters: Map<number, {vector: Float32Array, timestamp: number}[]>, segments: Array<{start: number, end: number}>): DiarizationSegment[] {
    const labeled: DiarizationSegment[] = [];
    
    for (const [clusterId, members] of clusters) {
      let speaker: 'interviewer' | 'candidate' = 'candidate';
      if (clusterId === 0) speaker = 'interviewer';
      
      for (const member of members) {
        const seg = segments.find(s => Math.abs(s.start - member.timestamp) < 1.0);
        if (seg) {
          labeled.push({
            speaker,
            startTime: seg.start,
            endTime: seg.end,
            confidence: 0.8,
          });
        }
      }
    }
    
    return labeled.sort((a, b) => a.startTime - b.startTime);
  }
  
  private fallbackDiarize(pcm: Buffer): DiarizationResult {
    const segments = this.fallbackVAD(pcm);
    const labeled: DiarizationSegment[] = segments.map((seg, i) => ({
      speaker: (i % 2 === 0 ? 'interviewer' : 'candidate') as 'interviewer' | 'candidate',
      startTime: seg.start,
      endTime: seg.end,
      confidence: 0.5,
    }));
    
    return { segments: labeled, numSpeakers: 2 };
  }
  
  private fallbackVAD(pcm: Buffer): Array<{start: number, end: number}> {
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
    const frameSize = this.FRAME_SIZE;
    const numFrames = Math.floor(samples.length / frameSize);
    const threshold = 0.01;
    
    const segments: Array<{start: number, end: number}> = [];
    let inSpeech = false;
    let segmentStart = 0;
    
    for (let i = 0; i < numFrames; i++) {
      const frame = samples.subarray(i * this.FRAME_SIZE, (i + 1) * this.FRAME_SIZE);
      let energy = 0;
      for (let j = 0; j < frame.length; j++) {
        const val = frame[j] / 32768;
        energy += val * val;
      }
      energy = Math.sqrt(energy / frame.length);
      
      const isSpeech = energy > threshold;
      const time = i * (this.FRAME_SIZE / this.SAMPLE_RATE);
      
      if (isSpeech && !inSpeech) {
        inSpeech = true;
        segmentStart = time;
      } else if (!isSpeech && inSpeech) {
        inSpeech = false;
        if (time - segmentStart >= this.minSegmentDuration) {
          segments.push({ start: segmentStart, end: time });
        }
      }
    }
    
    if (inSpeech) {
      const time = numFrames * (this.FRAME_SIZE / this.SAMPLE_RATE);
      if (time - segmentStart >= this.minSegmentDuration) {
        segments.push({ start: segmentStart, end: time });
      }
    }
    
    return segments;
  }
  
  private pcmToFloat32(pcm: Buffer): Float32Array {
    const int16 = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }
    return float32;
  }
  
  private resample(pcm: Buffer, fromRate: number, toRate: number): Buffer {
    if (fromRate === toRate) return pcm;
    const ratio = toRate / fromRate;
    const input = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
    const outputLen = Math.round(input.length * ratio);
    const output = new Int16Array(outputLen);
    
    for (let i = 0; i < outputLen; i++) {
      const srcIdx = i / ratio;
      const idx0 = Math.floor(srcIdx);
      const idx1 = Math.min(idx0 + 1, input.length - 1);
      const frac = srcIdx - idx0;
      output[i] = Math.round(input[idx0] * (1 - frac) + input[idx1] * frac);
    }
    return Buffer.from(output.buffer);
  }
  
  private parseSegmentationOutput(output: Float32Array): Array<{start: number, end: number}> {
    const frames = output.length / 2;
    const segments: Array<{start: number, end: number}> = [];
    
    let inSpeech = false;
    let segmentStart = 0;
    
    for (let i = 0; i < frames; i++) {
      const speechProb = output[i * 2];
      const time = i * 0.03;
      
      if (speechProb > 0.5 && !inSpeech) {
        inSpeech = true;
        segmentStart = time;
      } else if (speechProb <= 0.5 && inSpeech) {
        inSpeech = false;
        if (time - segmentStart >= this.minSegmentDuration) {
          segments.push({ start: segmentStart, end: time });
        }
      }
    }
    
    return segments;
  }
  
  private cosineSimilarity(a: Float32Array, b: Float32Array): number {
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }
  
  setClusteringThreshold(threshold: number): void {
    this.clusteringThreshold = Math.max(0.5, Math.min(0.95, threshold));
  }
  
  setMaxSpeakers(max: number): void {
    this.maxSpeakers = Math.max(2, Math.min(8, max));
  }
  
  setMinSegmentDuration(seconds: number): void {
    this.minSegmentDuration = Math.max(0.2, seconds);
  }
  
  reset(): void {
    this.speakerEmbeddings.clear();
    this.speakerLabels.clear();
    this.nextSpeakerId = 0;
  }
}