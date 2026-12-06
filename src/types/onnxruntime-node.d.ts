declare module 'onnxruntime-node' {
  export interface InferenceSession {
    inputType: new (data: Float32Array, dims: number[]) => any;
    outputNames: string[];
    run(feeds: Record<string, any>): Promise<Record<string, any>>;
    release(): void;
  }

  export interface InferenceSessionOptions {
    executionProviders?: string[];
    graphOptimizationLevel?: 'all' | 'basic' | 'extended' | 'disabled';
    enableCpuMemArena?: boolean;
    enableMemPattern?: boolean;
    executionMode?: 'sequential' | 'parallel';
    interOpNumThreads?: number;
    intraOpNumThreads?: number;
  }

  export class InferenceSession {
    static create(modelPath: string, options?: InferenceSessionOptions): Promise<InferenceSession>;
    inputType: new (data: Float32Array, dims: number[]) => any;
    outputNames: string[];
    run(feeds: Record<string, any>): Promise<Record<string, any>>;
    release(): void;
  }
}