import { EventEmitter } from 'events';
import { Settings, AIModel, AIProvider, AIModelOption, VisionCapableModel } from '@shared/types';
import OpenAI from 'openai';
import { GoogleGenerativeAI } from '@google/generative-ai';
import Anthropic from '@anthropic-ai/sdk';

export interface AIResponse {
  text: string;
  model: string;
  tokensUsed?: number;
}

export interface ProviderConfig {
  name: string;
  models: AIModelOption[];
  requiresApiKey: boolean;
  baseUrl?: string;
}

export class AIProviderManager extends EventEmitter {
  private settings: Settings;
  private providers: Map<string, BaseProvider> = new Map();
  private customModels: AIModel[] = [];

  // Built-in provider configurations
  private readonly BUILTIN_PROVIDERS: Record<AIProvider, ProviderConfig> = {
    openai: {
      name: 'OpenAI',
      models: [
        { id: 'gpt-4o', name: 'GPT-4o', description: 'Most capable GPT-4 model (vision ✓)', maxTokens: 4096, supportsVision: true },
        { id: 'gpt-4o-mini', name: 'GPT-4o Mini', description: 'Fast, affordable GPT-4 (vision ✓)', maxTokens: 4096, supportsVision: true },
        { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', description: 'High performance (vision ✓)', maxTokens: 4096, supportsVision: true },
        { id: 'gpt-3.5-turbo', name: 'GPT-3.5 Turbo', description: 'Fast, cost-effective (text only)', maxTokens: 4096, supportsVision: false },
      ],
      requiresApiKey: true,
    },
    anthropic: {
      name: 'Anthropic',
      models: [
        { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', description: 'Most intelligent (vision ✓)', maxTokens: 8192, supportsVision: true },
        { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', description: 'Fast, efficient (vision ✓)', maxTokens: 8192, supportsVision: true },
        { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', description: 'Most powerful (vision ✓)', maxTokens: 4096, supportsVision: true },
      ],
      requiresApiKey: true,
    },
    google: {
      name: 'Google',
      models: [
        { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', description: 'Best for complex tasks (vision ✓)', maxTokens: 8192, supportsVision: true },
        { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', description: 'Fast, versatile (vision ✓)', maxTokens: 8192, supportsVision: true },
        { id: 'gemini-1.0-pro', name: 'Gemini 1.0 Pro', description: 'Balanced performance (text only)', maxTokens: 2048, supportsVision: false },
      ],
      requiresApiKey: true,
    },
    nvidia: {
      name: 'NVIDIA',
      models: [
        { id: 'nvidia/nemotron-3-ultra-550b-a55b', name: 'Nemotron 3 Ultra 550B', description: 'Flagship reasoning (text only)', maxTokens: 4096, supportsVision: false },
        { id: 'nvidia/nemotron-3-super-120b-a12b', name: 'Nemotron 3 Super 120B', description: 'Fast, strong reasoning (text only)', maxTokens: 4096, supportsVision: false },
        { id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1', name: 'Llama 3.1 Nemotron Ultra 253B', description: 'NVIDIA-optimised Llama (text only)', maxTokens: 4096, supportsVision: false },
        { id: 'nvidia/llama-3.1-nemotron-70b-instruct', name: 'Llama 3.1 Nemotron 70B', description: 'Faster, lower cost (text only)', maxTokens: 4096, supportsVision: false },
      ],
      requiresApiKey: true,
      baseUrl: 'https://integrate.api.nvidia.com/v1',
    },
    custom: {
      name: 'Custom',
      models: [],
      requiresApiKey: true,
      baseUrl: '',
    },
  };

  constructor(settings: Settings) {
    super();
    this.settings = settings;
    this.customModels = settings.customModels || [];
    this.initializeProviders();
  }

  updateSettings(settings: Settings) {
    this.settings = settings;
    this.customModels = settings.customModels || [];
    this.reinitializeProviders();
  }

  private initializeProviders(): void {
    // Initialize built-in providers with API keys
    this.initOpenAI();
    this.initAnthropic();
    this.initGoogle();
    this.initNVIDIA();
    this.initCustom();
  }

  private reinitializeProviders(): void {
    this.providers.clear();
    this.initializeProviders();
  }

  private initOpenAI(): void {
    if (this.settings.openaiApiKey) {
      this.providers.set('openai', new OpenAIProvider(this.settings.openaiApiKey));
    }
  }

  private initAnthropic(): void {
    if (this.settings.anthropicApiKey) {
      this.providers.set('anthropic', new AnthropicProvider(this.settings.anthropicApiKey));
    }
  }

  private initGoogle(): void {
    if (this.settings.googleApiKey) {
      this.providers.set('google', new GoogleProvider(this.settings.googleApiKey));
    }
  }

  private initNVIDIA(): void {
    if (this.settings.nvidiaApiKey) {
      this.providers.set('nvidia', new NVIDIAProvider(this.settings.nvidiaApiKey));
    }
  }

  private initCustom(): void {
    if (this.settings.customApiKey && this.settings.customBaseUrl) {
      this.providers.set('custom', new CustomProvider(this.settings.customApiKey, this.settings.customBaseUrl));
    }
    // Also add custom models as individual providers
    this.customModels.forEach(model => {
      if (model.enabled && model.apiKey && model.baseUrl) {
        this.providers.set(`custom_${model.id}`, new CustomProvider(model.apiKey, model.baseUrl, model.model));
      }
    });
  }

  getAvailableModels(): AIModelOption[] {
    const models: AIModelOption[] = [];

    // Built-in models
    Object.entries(this.BUILTIN_PROVIDERS).forEach(([providerId, config]) => {
      const hasKey = this.hasProviderKey(providerId as AIProvider);
      if (hasKey || !config.requiresApiKey) {
        config.models.forEach(model => {
          models.push({
            ...model,
            id: `${providerId}:${model.id}`,
            name: `${config.name} - ${model.name}`,
          });
        });
      }
    });

    // Custom models
    this.customModels
      .filter(m => m.enabled)
      .forEach(model => {
        models.push({
          id: `custom:${model.id}`,
          name: `${model.name} (${model.provider})`,
          description: model.provider,
          maxTokens: model.maxTokens,
        });
      });

    return models;
  }

  // Get models that support vision (for UI to show in vision model dropdown)
  getVisionCapableModels(): VisionCapableModel[] {
    const models: VisionCapableModel[] = [];

    Object.entries(this.BUILTIN_PROVIDERS).forEach(([providerId, config]) => {
      const hasKey = this.hasProviderKey(providerId as AIProvider);
      if (hasKey || !config.requiresApiKey) {
        config.models
          .filter(m => m.supportsVision === true)
          .forEach(model => {
            models.push({
              id: `${providerId}:${model.id}`,
              name: `${config.name} - ${model.name}`,
              provider: providerId,
            });
          });
      }
    });

    // Custom models: assume vision if user configured a vision endpoint
    this.customModels
      .filter(m => m.enabled)
      .forEach(model => {
        // We can't know for sure; include all custom models as potential vision
        models.push({
          id: `custom:${model.id}`,
          name: `${model.name} (${model.provider})`,
          provider: 'custom',
        });
      });

    return models;
  }

  // Check if a specific model ID supports vision
  isModelVisionCapable(modelId: string): boolean {
    // Check built-in
    const builtIn = this.getVisionCapableModels().find(m => m.id === modelId);
    if (builtIn) return true;
    // Custom models: unknown, assume possibly vision
    if (modelId.startsWith('custom:')) return true;
    return false;
  }

  private resolveProvider(modelId: string): { provider: BaseProvider; modelName: string } {
    const idx = modelId.indexOf(':');
    const providerId = idx === -1 ? modelId : modelId.slice(0, idx);
    const modelName = idx === -1 ? '' : modelId.slice(idx + 1);

    // Direct provider match (openai, anthropic, google, nvidia, custom)
    const direct = this.providers.get(providerId);
    if (direct && providerId !== 'custom') {
      return { provider: direct, modelName };
    }

    // Custom model registered as custom_<modelId>
    // Look up the actual model name (the `model` field) from the custom model config
    let actualModelName = modelName;
    if (providerId === 'custom') {
      const customModel = this.customModels.find((m) => `custom:${m.id}` === modelId);
      if (customModel) actualModelName = customModel.model || modelName;
    }
    const customModelProvider = this.providers.get(`custom_${modelName}`);
    if (customModelProvider) return { provider: customModelProvider, modelName: actualModelName };

    // Generic custom endpoint (only if it is usable for the requested model)
    if (direct) return { provider: direct, modelName: actualModelName };

    // A bare model name (no "provider:" prefix) with a generic custom endpoint
    // configured: treat the whole string as the model name.
    const genericCustom = this.providers.get('custom');
    if (genericCustom && idx === -1) {
      return { provider: genericCustom, modelName: modelId };
    }

    throw new Error(
      `Provider not available: ${providerId}. Add an API key or configure a custom API in Settings.`
    );
  }

  private hasProviderKey(provider: AIProvider): boolean {    switch (provider) {
      case 'openai': return !!this.settings.openaiApiKey;
      case 'anthropic': return !!this.settings.anthropicApiKey;
      case 'google': return !!this.settings.googleApiKey;
      case 'nvidia': return !!this.settings.nvidiaApiKey;
      case 'custom': return !!this.settings.customApiKey && !!this.settings.customBaseUrl;
      default: return false;
    }
  }

  async generateResponse(prompt: string, modelId: string): Promise<AIResponse> {
    const { provider, modelName } = this.resolveProvider(modelId);

    const systemPrompt = this.buildSystemPrompt();

    return provider.generateResponse(systemPrompt, prompt, modelName, {
      temperature: this.settings.temperature ?? 0.7,
      maxTokens: this.settings.maxTokens ?? 2048,
    });
  }

  async generateResponseStream(
    prompt: string,
    modelId: string,
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const { provider, modelName } = this.resolveProvider(modelId);

    const systemPrompt = this.buildSystemPrompt();

    return provider.generateResponseStream(systemPrompt, prompt, modelName, {
      temperature: this.settings.temperature ?? 0.7,
      maxTokens: this.settings.maxTokens ?? 2048,
    }, onChunk);
  }

  async testModel(modelId: string, prompt: string): Promise<AIResponse> {
    return this.generateResponse(prompt, modelId);
  }

  async generateResponseStreamWithVision(
    prompt: string,
    modelId: string,
    imageDataUrls: string | string[],
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const { provider, modelName } = this.resolveProvider(modelId);

    const systemPrompt = this.buildSystemPrompt();

    // Normalize to array
    const images = Array.isArray(imageDataUrls) ? imageDataUrls : [imageDataUrls];

    // Check if provider supports vision
    if ('generateResponseStreamWithVision' in provider) {
      return (provider as any).generateResponseStreamWithVision(systemPrompt, prompt, modelName, images, {
        temperature: this.settings.temperature ?? 0.7,
        maxTokens: this.settings.maxTokens ?? 2048,
      }, onChunk);
    }

    // Fallback: use regular stream without vision
    return provider.generateResponseStream(systemPrompt, prompt, modelName, {
      temperature: this.settings.temperature ?? 0.7,
      maxTokens: this.settings.maxTokens ?? 2048,
    }, onChunk);
  }

  private buildSystemPrompt(): string {
    const context = this.buildContextPrompt();
    const verbosityGuidance: Record<string, string> = {
      terse: '- Be maximally concise: 3-6 short bullet points, no preamble, no filler.',
      balanced: '- Keep responses under 200 words unless a detailed explanation is requested.',
      verbose: '- Give a complete, well-structured answer with detail, examples and trade-offs.',
    };
    const verbosity = verbosityGuidance[this.settings?.answerVerbosity ?? 'balanced']
      ?? verbosityGuidance.balanced;
    return `You are an expert interview assistant helping a candidate during a live interview.
Provide concise, accurate, and helpful responses to interview questions.
Focus on technical accuracy, clear communication, and practical examples.

${context}

Guidelines:
${verbosity}
- Use bullet points for clarity
- Provide code examples when relevant
- Be honest about uncertainty
- Adapt to the candidate's experience level`;
  }

  // Build structured resume summary for system prompt
  private buildResumeSummary(resumeText: string): string {
    const skills: string[] = [];
    const companies: string[] = [];
    const roles: string[] = [];
    const projects: string[] = [];

    const skillKeywords = [
      'javascript', 'typescript', 'python', 'java', 'c++', 'c#', 'go', 'rust',
      'react', 'vue', 'angular', 'node.js', 'express', 'django', 'flask',
      'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'terraform',
      'sql', 'nosql', 'mongodb', 'postgresql', 'redis',
      'git', 'ci/cd', 'jenkins', 'github actions', 'gitlab',
      'microservices', 'rest', 'graphql', 'grpc',
      'testing', 'jest', 'cypress', 'selenium',
      'agile', 'scrum', 'kanban',
      'redux', 'redux-toolkit', 'mobx', 'vuex', 'pinia',
      'webpack', 'vite', 'babel', 'eslint', 'prettier',
      'jest', 'vitest', 'cypress', 'playwright',
      'ci/cd', 'github actions', 'gitlab ci', 'jenkins', 'circleci',
      'kubernetes', 'k8s', 'helm', 'docker', 'docker-compose',
      'microservices', 'serverless', 'lambda', 'cloudflare workers',
      'graphql', 'apollo', 'relay', 'react-query', 'swr',
      'tailwind', 'styled-components', 'emotion', 'chakra-ui',
      'next.js', 'nuxt', 'remix', 'gatsby',
      'prisma', 'typeorm', 'sequelize', 'mongoose',
      'postgresql', 'mysql', 'mongodb', 'redis', 'elasticsearch',
      'kafka', 'rabbitmq', 'redis', 'pub/sub', 'event-driven',
    ];

    const lowerText = resumeText.toLowerCase();
    skillKeywords.forEach(skill => {
      if (lowerText.includes(skill)) skills.push(skill);
    });

    // Extract companies
    const companyPatterns = [
      /\b(?:at|@)\s+([A-Z][a-zA-Z0-9\s&.-]+?)(?:\s|,|\.|$)/g,
      /\b(?:company|organization|employer)[:\s]+([A-Z][a-zA-Z0-9\s&.-]+)/gi,
    ];
    companyPatterns.forEach(pattern => {
      let match;
      while ((match = pattern.exec(resumeText)) !== null) {
        const company = match[1].trim();
        if (company.length > 2 && company.length < 50 && !companies.includes(company)) {
          companies.push(company);
        }
      }
    });

    // Extract roles
    const rolePatterns = [
      /\b(?:software|senior|lead|principal|staff|junior|entry.level|intern|engineer|developer|architect|manager|director|vp|cto|cio)\s+(?:engineer|developer|architect|manager|director|consultant)/gi,
      /\b(?:frontend|backend|full.stack|fullstack|devops|data|ml|ai|cloud|mobile|web)\s+(?:engineer|developer)/gi,
    ];
    rolePatterns.forEach(pattern => {
      let match;
      while ((match = pattern.exec(resumeText)) !== null) {
        const role = match[0].trim();
        if (role.length > 3 && role.length < 60 && !roles.includes(role)) {
          roles.push(role);
        }
      }
    });

    // Extract projects
    const projMatches = resumeText.match(/(?:projects?|portfolio|personal.projects?|side.projects?|open.source)[\s\S]{0,500}/gi);
    if (projMatches) {
      projects.push(...projMatches.slice(0, 3).map(p => p.substring(0, 200)));
    }

    const lines: string[] = [];
    if (skills.length > 0) lines.push(`Key Skills: ${[...new Set(skills)].slice(0, 15).join(', ')}`);
    if (companies.length > 0) lines.push(`Companies: ${[...new Set(companies)].slice(0, 5).join(', ')}`);
    if (roles.length > 0) lines.push(`Roles: ${[...new Set(roles)].slice(0, 5).join(', ')}`);
    if (projects.length > 0) lines.push(`Projects: ${projects.join('; ')}`);

    return lines.join('\n');
  }

  private buildContextPrompt(): string {
    const parts: string[] = [];

    if (this.settings.outputLanguage) {
      parts.push(`Respond in: ${this.settings.outputLanguage}`);
    }

    if (this.settings.resumeText) {
      const resumeSummary = this.buildResumeSummary(this.settings.resumeText);
      parts.push(`CANDIDATE RESUME SUMMARY:
${resumeSummary}

FULL RESUME (truncated):
${this.settings.resumeText.substring(0, 4000)}`);
    }

    if (this.settings.instructions) {
      parts.push(`CANDIDATE INSTRUCTIONS (follow strictly):\n${this.settings.instructions.substring(0, 2000)}`);
    }

    if (this.settings.jobDescription) {
      parts.push(`JOB DESCRIPTION:\n${this.settings.jobDescription.substring(0, 2000)}`);
    }

    if (this.settings.companyName) {
      parts.push(`COMPANY: ${this.settings.companyName}`);
    }

    return parts.join('\n\n');
  }

  // Get provider info for UI
  getProviderConfigs(): Record<string, ProviderConfig> {
    return this.BUILTIN_PROVIDERS;
  }

  getCustomModels(): AIModel[] {
    return this.customModels;
  }

  addCustomModel(model: AIModel): void {
    this.customModels.push(model);
    if (model.enabled && model.apiKey && model.baseUrl) {
      this.providers.set(`custom_${model.id}`, new CustomProvider(model.apiKey, model.baseUrl, model.model));
    }
  }

  removeCustomModel(modelId: string): void {
    this.customModels = this.customModels.filter(m => m.id !== modelId);
    this.providers.delete(`custom_${modelId}`);
  }
}

// Base provider interface
abstract class BaseProvider {
  abstract generateResponse(systemPrompt: string, userPrompt: string, model: string, options: { temperature: number; maxTokens: number }): Promise<AIResponse>;
  abstract generateResponseStream(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse>;
  abstract testConnection(): Promise<boolean>;
  
  // Optional vision support
  generateResponseStreamWithVision?(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    imageDataUrls: string[],
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse>;
}

// OpenAI Provider
class OpenAIProvider extends BaseProvider {
  private client: OpenAI;

  constructor(apiKey: string) {
    super();
    this.client = new OpenAI({ apiKey });
  }

  async generateResponse(systemPrompt: string, userPrompt: string, model: string, options: { temperature: number; maxTokens: number }): Promise<AIResponse> {
    const completion = await this.client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: false,
    });

    return {
      text: completion.choices[0]?.message?.content || '',
      model,
      tokensUsed: completion.usage?.total_tokens,
    };
  }

  async generateResponseStream(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const stream = await this.client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: true,
    });

    let fullText = '';
    let tokensUsed: number | undefined;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content || '';
      if (delta) {
        fullText += delta;
        onChunk(delta);
      }
      if (chunk.usage) tokensUsed = chunk.usage.total_tokens;
    }

    return { text: fullText, model, tokensUsed };
  }

  async generateResponseStreamWithVision(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    imageDataUrls: string[],
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const userContent: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'high' } }> = [
      { type: 'text', text: userPrompt },
      ...imageDataUrls.map<{ type: 'image_url'; image_url: { url: string; detail: 'high' } }>(url => ({ type: 'image_url', image_url: { url, detail: 'high' } }))
    ];

    const stream = await this.client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: true,
    });

    let fullText = '';
    let tokensUsed: number | undefined;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content || '';
      if (delta) {
        fullText += delta;
        onChunk(delta);
      }
      if (chunk.usage) tokensUsed = chunk.usage.total_tokens;
    }

    return { text: fullText, model, tokensUsed };
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.client.models.list();
      return true;
    } catch {
      return false;
    }
  }
}

// Anthropic Provider
class AnthropicProvider extends BaseProvider {
  private client: Anthropic;

  constructor(apiKey: string) {
    super();
    this.client = new Anthropic({ apiKey });
  }

  async generateResponse(systemPrompt: string, userPrompt: string, model: string, options: { temperature: number; maxTokens: number }): Promise<AIResponse> {
    const completion = await this.client.messages.create({
      model,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
    });

    const text = completion.content[0]?.type === 'text' ? completion.content[0].text : '';
    return {
      text,
      model,
      tokensUsed: completion.usage?.input_tokens + completion.usage?.output_tokens,
    };
  }

  async generateResponseStream(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const stream = this.client.messages.stream({
      model,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
    });

    let fullText = '';
    let inputTokens = 0;
    let outputTokens = 0;
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        fullText += event.delta.text;
        onChunk(event.delta.text);
      }
      if (event.type === 'message_start') {
        inputTokens = event.message.usage?.input_tokens || 0;
      }
      if (event.type === 'message_delta') {
        outputTokens = event.usage?.output_tokens || 0;
      }
    }

    return { text: fullText, model, tokensUsed: inputTokens + outputTokens };
  }

  async generateResponseStreamWithVision(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    imageDataUrls: string[],
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const content = [
      { type: 'text', text: userPrompt },
      ...imageDataUrls.map(url => {
        const base64Data = url.split(',')[1];
        return { type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64Data } } as any;
      })
    ];

    const stream = this.client.messages.stream({
      model,
      system: systemPrompt,
      messages: [{ role: 'user', content }],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
    });

    let fullText = '';
    let inputTokens = 0;
    let outputTokens = 0;
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        fullText += event.delta.text;
        onChunk(event.delta.text);
      }
      if (event.type === 'message_start') {
        inputTokens = event.message.usage?.input_tokens || 0;
      }
      if (event.type === 'message_delta') {
        outputTokens = event.usage?.output_tokens || 0;
      }
    }

    return { text: fullText, model, tokensUsed: inputTokens + outputTokens };
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.client.messages.create({
        model: 'claude-3-haiku-20240307',
        messages: [{ role: 'user', content: 'test' }],
        max_tokens: 10,
      });
      return true;
    } catch {
      return false;
    }
  }
}

// Google Provider
class GoogleProvider extends BaseProvider {
  private client: GoogleGenerativeAI;

  constructor(apiKey: string) {
    super();
    this.client = new GoogleGenerativeAI(apiKey);
  }

  async generateResponse(systemPrompt: string, userPrompt: string, model: string, options: { temperature: number; maxTokens: number }): Promise<AIResponse> {
    const generativeModel = this.client.getGenerativeModel({ model });
    const chat = generativeModel.startChat({
      generationConfig: {
        temperature: options.temperature,
        maxOutputTokens: options.maxTokens,
      },
      history: [
        { role: 'user', parts: [{ text: systemPrompt }] },
        { role: 'model', parts: [{ text: 'Understood. I will help with interview responses.' }] },
      ],
    });

    const result = await chat.sendMessage(userPrompt);
    const text = result.response.text();

    return {
      text,
      model,
      tokensUsed: (result.response as any).usageMetadata?.totalTokenCount,
    };
  }

  async generateResponseStream(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const generativeModel = this.client.getGenerativeModel({ model });
    const chat = generativeModel.startChat({
      generationConfig: {
        temperature: options.temperature,
        maxOutputTokens: options.maxTokens,
      },
      history: [
        { role: 'user', parts: [{ text: systemPrompt }] },
        { role: 'model', parts: [{ text: 'Understood. I will help with interview responses.' }] },
      ],
    });

    const result = await chat.sendMessageStream(userPrompt);
    let fullText = '';
    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) {
        fullText += text;
        onChunk(text);
      }
    }

    return { text: fullText, model };
  }

  async generateResponseStreamWithVision(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    imageDataUrls: string[],
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const generativeModel = this.client.getGenerativeModel({ model });
    
    // Extract base64 from data URLs
    const images = imageDataUrls.map(url => {
      const base64Data = url.split(',')[1];
      const mimeType = url.split(';')[0].split(':')[1];
      return { inlineData: { mimeType, data: base64Data } };
    });
    
    const result = await generativeModel.generateContentStream({
      contents: [
        { role: 'user', parts: [{ text: systemPrompt }] },
        { role: 'model', parts: [{ text: 'Understood. I will help with interview responses.' }] },
        { 
          role: 'user', 
          parts: [
            { text: userPrompt },
            ...images
          ]
        }
      ],
      generationConfig: {
        temperature: options.temperature,
        maxOutputTokens: options.maxTokens,
      },
    });

    let fullText = '';
    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) {
        fullText += text;
        onChunk(text);
      }
    }

    return { text: fullText, model };
  }

  async testConnection(): Promise<boolean> {
    try {
      const model = this.client.getGenerativeModel({ model: 'gemini-1.0-pro' });
      await model.generateContent('test');
      return true;
    } catch {
      return false;
    }
  }
}

// NVIDIA Provider (OpenAI-compatible API)
class NVIDIAProvider extends BaseProvider {
  private client: OpenAI;

  constructor(apiKey: string, baseUrl?: string) {
    super();
    this.client = new OpenAI({
      apiKey,
      baseURL: baseUrl || 'https://integrate.api.nvidia.com/v1',
    });
  }

  async generateResponse(systemPrompt: string, userPrompt: string, model: string, options: { temperature: number; maxTokens: number }): Promise<AIResponse> {
    const completion = await this.client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: false,
    });

    return {
      text: completion.choices[0]?.message?.content || '',
      model,
      tokensUsed: completion.usage?.total_tokens,
    };
  }

  async generateResponseStream(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const stream = await this.client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: true,
    });

    let fullText = '';
    let tokensUsed: number | undefined;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content || '';
      if (delta) {
        fullText += delta;
        onChunk(delta);
      }
      if (chunk.usage) tokensUsed = chunk.usage.total_tokens;
    }

    return { text: fullText, model, tokensUsed };
  }

  async generateResponseStreamWithVision(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    imageDataUrls: string[],
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const userContent: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'high' } }> = [
      { type: 'text', text: userPrompt },
      ...imageDataUrls.map<{ type: 'image_url'; image_url: { url: string; detail: 'high' } }>(url => ({ type: 'image_url', image_url: { url, detail: 'high' } }))
    ];

    const stream = await this.client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: true,
    });

    let fullText = '';
    let tokensUsed: number | undefined;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content || '';
      if (delta) {
        fullText += delta;
        onChunk(delta);
      }
      if (chunk.usage) tokensUsed = chunk.usage.total_tokens;
    }

    return { text: fullText, model, tokensUsed };
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.client.models.list();
      return true;
    } catch {
      return false;
    }
  }
}

// Custom Provider (OpenAI-compatible)
class CustomProvider extends BaseProvider {
  private client: OpenAI;
  private defaultModel: string;

  constructor(apiKey: string, baseUrl: string, defaultModel?: string) {
    super();
    this.defaultModel = defaultModel || 'custom-model';
    this.client = new OpenAI({
      apiKey,
      baseURL: baseUrl,
    });
  }

  async generateResponse(systemPrompt: string, userPrompt: string, model: string, options: { temperature: number; maxTokens: number }): Promise<AIResponse> {
    const useModel = model || this.defaultModel;
    const completion = await this.client.chat.completions.create({
      model: useModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: false,
    });

    return {
      text: completion.choices[0]?.message?.content || '',
      model: useModel,
      tokensUsed: completion.usage?.total_tokens,
    };
  }

  async generateResponseStream(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const useModel = model || this.defaultModel;
    const stream = await this.client.chat.completions.create({
      model: useModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: true,
    });

    let fullText = '';
    let reasoningText = '';
    let tokensUsed: number | undefined;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta as
        | { content?: string; reasoning_content?: string }
        | undefined;
      const content = delta?.content || '';
      if (content) {
        fullText += content;
        onChunk(content);
      }
      // Reasoning models (Nemotron, DeepSeek-R1, …) stream their thinking in
      // `reasoning_content`. If the token budget is spent there, `content`
      // stays empty and the UI would show a blank answer.
      if (delta?.reasoning_content) reasoningText += delta.reasoning_content;
      if (chunk.usage) tokensUsed = chunk.usage.total_tokens;
    }

    if (!fullText.trim() && reasoningText.trim()) {
      console.warn('[AIProvider] reasoning-only response — surfacing reasoning as the answer');
      const fallback = reasoningText.trim().slice(-4000);
      fullText = fallback;
      onChunk(fallback);
    }

    return { text: fullText, model: useModel, tokensUsed };
  }

  async generateResponseStreamWithVision(
    systemPrompt: string,
    userPrompt: string,
    model: string,
    imageDataUrls: string[],
    options: { temperature: number; maxTokens: number },
    onChunk: (chunk: string) => void
  ): Promise<AIResponse> {
    const useModel = model || this.defaultModel;
    const userContent: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'high' } }> = [
      { type: 'text', text: userPrompt },
      ...imageDataUrls.map<{ type: 'image_url'; image_url: { url: string; detail: 'high' } }>(url => ({ type: 'image_url', image_url: { url, detail: 'high' } }))
    ];

    const stream = await this.client.chat.completions.create({
      model: useModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      stream: true,
    });

    let fullText = '';
    let reasoningText = '';
    let tokensUsed: number | undefined;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta as
        | { content?: string; reasoning_content?: string }
        | undefined;
      const content = delta?.content || '';
      if (content) {
        fullText += content;
        onChunk(content);
      }
      if (delta?.reasoning_content) reasoningText += delta.reasoning_content;
      if (chunk.usage) tokensUsed = chunk.usage.total_tokens;
    }

    if (!fullText.trim() && reasoningText.trim()) {
      console.warn('[AIProvider] reasoning-only vision response — surfacing reasoning as the answer');
      const fallback = reasoningText.trim().slice(-4000);
      fullText = fallback;
      onChunk(fallback);
    }

    return { text: fullText, model: useModel, tokensUsed };
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.client.models.list();
      return true;
    } catch {
      return false;
    }
  }
}