import React, { useEffect, useState } from 'react';
import { AIModel, AIModelOption, AudioDevice, Settings, TranscriptionProfile } from '@shared/types';

interface ApiTabProps {
  settings: Settings;
  onUpdate: (partial: Partial<Settings>) => void;
}

const WHISPER_MODELS: { id: Settings['whisperModel']; label: string }[] = [
  { id: 'tiny', label: 'Tiny — ~75 MB, fastest' },
  { id: 'base', label: 'Base — ~142 MB, recommended (bundled)' },
  { id: 'small', label: 'Small — ~466 MB' },
  { id: 'medium', label: 'Medium — ~1.5 GB' },
  { id: 'large-v3', label: 'Large v3 — ~3 GB, best accuracy' },
];

const LANGUAGES: { id: string; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'it', label: 'Italian' },
  { id: 'ru', label: 'Russian' },
  { id: 'zh', label: 'Chinese' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'ar', label: 'Arabic' },
  { id: 'auto', label: 'Auto-detect' },
];

export function ApiTab({ settings, onUpdate }: ApiTabProps) {
  const [models, setModels] = useState<AIModelOption[]>([]);
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [outputDevices, setOutputDevices] = useState<{ deviceId: string; name: string }[]>([]);
  const [customBaseUrl, setCustomBaseUrl] = useState(settings.customBaseUrl || '');
  const [customKey, setCustomKey] = useState(settings.customApiKey || '');
  const [customModel, setCustomModel] = useState('');
  const [customCanCode, setCustomCanCode] = useState(true);
  const [customCanText, setCustomCanText] = useState(true);
  const [customCanImage, setCustomCanImage] = useState(false);
  const [customCanReason, setCustomCanReason] = useState(false);
  const [status, setStatus] = useState('');
  const [testing, setTesting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [testingTranscription, setTestingTranscription] = useState(false);
  const [transcriptionStatus, setTranscriptionStatus] = useState('');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileName, setProfileName] = useState('');
  const [profileBaseUrl, setProfileBaseUrl] = useState('');
  const [profileKey, setProfileKey] = useState('');
  const [profileModel, setProfileModel] = useState('');

  const refreshModels = () => {
    window.electronAPI
      .getAvailableModels()
      .then(setModels)
      .catch(() => undefined);
  };

  const refreshDevices = async () => {
    try {
      const media = navigator.mediaDevices;
      if (!media) return;
      // Labels are hidden until the user grants mic permission at least once.
      // A throwaway capture unlocks friendly names for both inputs and outputs.
      try {
        const probe = await media.getUserMedia({ audio: true });
        probe.getTracks().forEach((track) => track.stop());
      } catch {
        /* permission denied — we still list generic names */
      }
      const list = await media.enumerateDevices();
      setDevices(
        list
          .filter((device) => device.kind === 'audioinput')
          .map((device) => ({
            deviceId: device.deviceId,
            name: device.label || `Microphone ${device.deviceId.slice(0, 6)}`,
            isLoopback: /stereo mix|virtual|loopback|cable|vb-audio/i.test(device.label),
            isMicrophone: true,
            isDefault: device.deviceId === 'default',
            sampleRates: [16000, 44100, 48000],
          })),
      );
      setOutputDevices(
        list
          .filter((device) => device.kind === 'audiooutput')
          .map((device) => ({
            deviceId: device.deviceId,
            name: device.label || `Output ${device.deviceId.slice(0, 6)}`,
          })),
      );
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    refreshModels();
    refreshDevices();
  }, []);

  const saveCustom = async () => {
    const baseUrl = customBaseUrl.trim();
    const apiKey = customKey.trim();
    const modelId = customModel.trim();
    if (!baseUrl || !modelId) {
      setStatus('Base URL and model name are required.');
      return;
    }

    const payload: AIModel = {
      id: editingId ?? modelId,
      name: modelId,
      provider: 'custom',
      model: modelId,
      apiKey,
      baseUrl,
      enabled: true,
      canCode: customCanCode,
      canText: customCanText,
      canImage: customCanImage,
      canReason: customCanReason,
    };

    try {
      await window.electronAPI.updateSettings({ customBaseUrl: baseUrl, customApiKey: apiKey });
      await window.electronAPI.addCustomModel(payload);
      if (editingId) {
        setStatus(`Saved ${modelId}`);
      } else {
        await window.electronAPI.updateSettings({ selectedModel: `custom:${modelId}` });
        setStatus(`Added and selected ${modelId}`);
      }
      setEditingId(null);
      cancelEdit();
      refreshModels();
    } catch (error) {
      setStatus(`Failed — ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const testTranscription = async () => {
    setTestingTranscription(true);
    setTranscriptionStatus('');
    try {
      const res = await window.electronAPI.testTranscription();
      setTranscriptionStatus(res.success ? res.response || 'Connection OK' : `Failed — ${res.error || 'unknown error'}`);
    } catch (error) {
      setTranscriptionStatus(`Failed — ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setTestingTranscription(false);
    }
  };

  const startEditModel = (model: AIModel) => {
    setEditingId(model.id);
    setCustomBaseUrl(model.baseUrl || '');
    setCustomModel(model.model || '');
    setCustomKey(model.apiKey || '');
    setCustomCanCode(model.canCode ?? true);
    setCustomCanText(model.canText ?? true);
    setCustomCanImage(model.canImage ?? false);
    setCustomCanReason(model.canReason ?? false);
    setStatus(`Editing ${model.name}`);
  };

  const deleteModel = async (id: string) => {
    try {
      await window.electronAPI.removeCustomModel(id);
      if (editingId === id) setEditingId(null);
      setStatus('Deleted.');
      refreshModels();
    } catch (error) {
      setStatus(`Delete failed — ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const cancelEdit = () => {
    setEditingId(null);
    setCustomBaseUrl('');
    setCustomKey('');
    setCustomModel('');
    setCustomCanCode(true);
    setCustomCanText(true);
    setCustomCanImage(false);
    setCustomCanReason(false);
    setStatus('');
  };

  // ---------------------------------------------------------------- transcription profiles
  const transcriptionProfiles = settings.transcriptionProfiles ?? [];
  const activeProfile =
    transcriptionProfiles.find((p) => p.id === settings.selectedTranscriptionProfile) ?? transcriptionProfiles[0] ?? null;

  const saveProfile = () => {
    const name = profileName.trim();
    const baseUrl = profileBaseUrl.trim().replace(/\/+$/, '');
    const apiKey = profileKey.trim();
    const model = profileModel.trim();
    if (!name || !baseUrl || !model) {
      setTranscriptionStatus('Name, Base URL and Model are required.');
      return;
    }
    if (editingProfileId) {
      onUpdate({
        transcriptionProfiles: transcriptionProfiles.map((p) =>
          p.id === editingProfileId ? { ...p, name, baseUrl, apiKey, model } : p,
        ),
      });
      setTranscriptionStatus(`Saved ${name}`);
    } else {
      const id = `profile-${Date.now()}`;
      onUpdate({
        transcriptionProfiles: [...transcriptionProfiles, { id, name, baseUrl, apiKey, model }],
        selectedTranscriptionProfile: id,
      });
      setTranscriptionStatus(`Added and selected ${name}`);
    }
    setEditingProfileId(null);
    setProfileName('');
    setProfileBaseUrl('');
    setProfileKey('');
    setProfileModel('');
  };

  const startEditProfile = (profile: TranscriptionProfile) => {
    setEditingProfileId(profile.id);
    setProfileName(profile.name);
    setProfileBaseUrl(profile.baseUrl);
    setProfileKey(profile.apiKey);
    setProfileModel(profile.model);
    setTranscriptionStatus(`Editing ${profile.name}`);
  };

  const cancelProfileEdit = () => {
    setEditingProfileId(null);
    setProfileName('');
    setProfileBaseUrl('');
    setProfileKey('');
    setProfileModel('');
    setTranscriptionStatus('');
  };

  const deleteProfile = (id: string) => {
    const remaining = transcriptionProfiles.filter((p) => p.id !== id);
    const patch: Partial<Settings> = { transcriptionProfiles: remaining };
    if (settings.selectedTranscriptionProfile === id) {
      patch.selectedTranscriptionProfile = remaining[0]?.id ?? '';
    }
    if (editingProfileId === id) cancelProfileEdit();
    onUpdate(patch);
    setTranscriptionStatus('Deleted.');
  };

  const useProfile = (id: string) => {
    onUpdate({ selectedTranscriptionProfile: id });
    setTranscriptionStatus('');
  };

  const testModel = async () => {
    setTesting(true);
    setStatus('');
    try {
      const result = await window.electronAPI.testModel(settings.selectedModel, 'Reply with exactly: OK');
      setStatus(result.success ? `OK — ${String(result.response || '').slice(0, 100)}` : `Failed — ${result.error}`);
    } catch (error) {
      setStatus(`Failed — ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div data-ui className="space-y-4 px-6 pb-6 pt-5">
      {/* Model */}
      <section className="section">
        <h3 className="text-[16px] font-semibold text-gray-900">AI Response Model</h3>
        <p className="mt-1 text-[14px] text-gray-500">The model used for answers, screen analysis and chat.</p>

        <div className="mt-4 flex items-center gap-3">
          <select
            value={settings.selectedModel}
            onChange={(event) => onUpdate({ selectedModel: event.target.value })}
            className="field max-w-[520px]"
          >
            {models.length === 0 && <option value="">No models yet — add an API key below</option>}
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} — {model.id}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void testModel()}
            disabled={testing || !settings.selectedModel}
            className="rounded-md bg-emerald-500 px-4 py-2 text-[13.5px] font-medium text-white disabled:opacity-50"
          >
            {testing ? 'Testing…' : 'Test'}
          </button>
        </div>
        {status && <p className="mt-2 break-words text-[12.5px] text-gray-500">{status}</p>}
      </section>

      {/* Custom API */}
      <section className="section">
        <h3 className="text-[16px] font-semibold text-gray-900">Custom API (OpenAI-compatible)</h3>
        <p className="mt-1 text-[14px] text-gray-500">
          Point the app at any <code className="rounded bg-gray-100 px-1">/v1/chat/completions</code> endpoint:
          OpenRouter, Groq, NVIDIA NIM, Ollama, LM Studio, LiteLLM, vLLM, your own server.
        </p>
        <div className="mt-4 grid gap-2">
          <input
            className="field"
            placeholder="Base URL — e.g. https://openrouter.ai/api/v1"
            value={customBaseUrl}
            onChange={(event) => setCustomBaseUrl(event.target.value)}
          />
          <input
            className="field"
            type="password"
            placeholder="API key"
            value={customKey}
            onChange={(event) => setCustomKey(event.target.value)}
          />
          <div className="flex gap-2">
            <input
              className="field"
              placeholder="Model name — e.g. google/gemini-2.0-flash-exp:free"
              value={customModel}
              onChange={(event) => setCustomModel(event.target.value)}
            />
            <button
              type="button"
              onClick={() => void saveCustom()}
              className="shrink-0 rounded-md bg-gray-900 px-4 py-2 text-[13.5px] font-medium text-white"
            >
              {editingId ? 'Save' : 'Add'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={cancelEdit}
                className="shrink-0 rounded-md border border-gray-300 px-4 py-2 text-[13.5px] font-medium text-gray-700"
              >
                Cancel
              </button>
            )}
          </div>
          {editingId && (
            <div className="mt-1 text-[12px] text-indigo-600">Editing {customModel} — Save to update, Cancel to discard</div>
          )}

          {/* Model Capabilities */}
          <div className="mt-3 p-3 rounded-md bg-gray-50 border border-gray-200">
            <label className="block text-[12px] font-medium text-gray-700 mb-2">Model Capabilities</label>
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-1.5 text-[12px] text-gray-800">
                <input
                  type="checkbox"
                  checked={customCanCode}
                  onChange={(e) => setCustomCanCode(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-500 rounded"
                />
                <span className="font-medium text-emerald-700">C</span>
                <span className="text-gray-500">Code</span>
              </label>
              <label className="flex items-center gap-1.5 text-[12px] text-gray-800">
                <input
                  type="checkbox"
                  checked={customCanText}
                  onChange={(e) => setCustomCanText(e.target.checked)}
                  className="h-3.5 w-3.5 accent-blue-500 rounded"
                />
                <span className="font-medium text-blue-700">T</span>
                <span className="text-gray-500">Text</span>
              </label>
              <label className="flex items-center gap-1.5 text-[12px] text-gray-800">
                <input
                  type="checkbox"
                  checked={customCanImage}
                  onChange={(e) => setCustomCanImage(e.target.checked)}
                  className="h-3.5 w-3.5 accent-purple-500 rounded"
                />
                <span className="font-medium text-purple-700">I</span>
                <span className="text-gray-500">Image</span>
              </label>
              <label className="flex items-center gap-1.5 text-[12px] text-gray-800">
                <input
                  type="checkbox"
                  checked={customCanReason}
                  onChange={(e) => setCustomCanReason(e.target.checked)}
                  className="h-3.5 w-3.5 accent-amber-500 rounded"
                />
                <span className="font-medium text-amber-700">R</span>
                <span className="text-gray-500">Reason</span>
              </label>
            </div>
            <p className="mt-1.5 text-[10.5px] text-gray-500">
              C = coding/refactoring · T = text generation · I = vision/multimodal · R = reasoning (chain-of-thought)
            </p>
          </div>

          {settings.customModels.length > 0 && (
            <div className="mt-4">
              <h4 className="text-[13px] font-medium text-gray-700">Saved Custom Models</h4>
              <ul className="mt-2 space-y-2">
                {settings.customModels.map((model) => (
                  <li key={model.id} className="flex items-center justify-between gap-3 rounded-md border border-gray-200 bg-white p-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="truncate text-[13px] font-medium">{model.name}</span>
                        {model.canCode && <span className="cap-badge cap-code" title="Code">C</span>}
                        {model.canText && <span className="cap-badge cap-text" title="Text">T</span>}
                        {model.canImage && <span className="cap-badge cap-image" title="Image/Vision">I</span>}
                        {model.canReason && <span className="cap-badge cap-reason" title="Reasoning">R</span>}
                      </div>
                      <div className="truncate text-[11px] text-gray-500">{model.model}</div>
                      <div className="tip truncate text-[10px] text-gray-400" data-tip={model.baseUrl}>{model.baseUrl}</div>
                    </div>
                    <div className="flex shrink-0 gap-3">
                      <button type="button" onClick={() => startEditModel(model)} className="text-[12px] text-indigo-600 hover:underline">Edit</button>
                      <button type="button" onClick={() => deleteModel(model.id)} className="text-[12px] text-red-600 hover:underline">Delete</button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* Provider keys */}
      <section className="section">
        <h3 className="text-[16px] font-semibold text-gray-900">Provider API Keys</h3>
        <p className="mt-1 text-[14px] text-gray-500">Optional. Add whichever providers you already use.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {(
            [
              ['openaiApiKey', 'OpenAI', 'sk-...'],
              ['anthropicApiKey', 'Anthropic', 'sk-ant-...'],
              ['googleApiKey', 'Google AI', 'AIza...'],
              ['nvidiaApiKey', 'NVIDIA NIM', 'nvapi-...'],
            ] as const
          ).map(([key, label, placeholder]) => (
            <div key={key}>
              <label className="mb-1.5 block text-[13px] font-medium text-gray-700">{label}</label>
              <input
                type="password"
                className="field"
                placeholder={placeholder}
                value={(settings as unknown as Record<string, string>)[key] || ''}
                onChange={(event) => onUpdate({ [key]: event.target.value } as Partial<Settings>)}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Transcription */}
      <section className="section">
        <h3 className="text-[16px] font-semibold text-gray-900">Transcription</h3>
        <p className="mt-1 text-[14px] text-gray-500">
          Choose how interview audio becomes text — fully offline with whisper.cpp, or an OpenAI‑compatible speech‑to‑text API for higher accuracy.
        </p>

        {/* Provider toggle */}
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg border border-gray-200 bg-gray-50 p-1">
          <button
            type="button"
            onClick={() => onUpdate({ transcriptionProvider: 'local' })}
            className={`rounded-md px-3 py-2 text-[13px] font-medium transition ${
              settings.transcriptionProvider === 'local' ? 'bg-white text-gray-900 shadow-sm ring-1 ring-gray-200' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Local (offline)
            <span className="block text-[11px] font-normal text-gray-400">whisper.cpp · no network</span>
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ transcriptionProvider: 'api' })}
            className={`rounded-md px-3 py-2 text-[13px] font-medium transition ${
              settings.transcriptionProvider === 'api' ? 'bg-white text-gray-900 shadow-sm ring-1 ring-gray-200' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            API (cloud)
            <span className="block text-[11px] font-normal text-gray-400">OpenAI‑compatible /audio/transcriptions</span>
          </button>
        </div>

        {settings.transcriptionProvider === 'local' ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Keyterms / names (optional)</label>
              <input
                className="field"
                placeholder="e.g. Kubernetes, Kafka, PostgreSQL, Shivani Babar, gen AI"
                value={settings.transcriptionKeyterms ?? ''}
                onChange={(event) => onUpdate({ transcriptionKeyterms: event.target.value })}
              />
              <p className="mt-1.5 text-[11px] text-gray-400">
                Comma-separated jargon and proper nouns. Biases Whisper toward correct spellings (big win for accent-heavy and technical speech).
              </p>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Whisper model (downloaded once)</label>
              <select
                className="field"
                value={settings.whisperModel}
                onChange={(event) => onUpdate({ whisperModel: event.target.value as Settings['whisperModel'] })}
              >
                {WHISPER_MODELS.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[11px] text-gray-400">Base ships bundled; larger models download on first use.</p>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Spoken language</label>
              <select
                className="field"
                value={settings.whisperLanguage}
                onChange={(event) => onUpdate({ whisperLanguage: event.target.value })}
              >
                {LANGUAGES.map((language) => (
                  <option key={language.id} value={language.id}>
                    {language.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Transcription window (ms)</label>
              <input
                type="number"
                className="field"
                min="2000"
                max="8000"
                step="250"
                value={settings.transcriptionBufferMs ?? 3500}
                onChange={(event) => onUpdate({ transcriptionBufferMs: parseInt(event.target.value) || 3500 })}
              />
              <p className="mt-1.5 text-[11px] text-gray-400">How much audio each request covers (3500 ms default). Lower = faster but more fragmented; raise it for noisy audio or heavy accents.</p>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Silence threshold</label>
              <input
                type="number"
                className="field"
                min="0.0001"
                max="0.01"
                step="0.0001"
                value={settings.transcriptionSilenceThreshold ?? 0.001}
                onChange={(event) => onUpdate({ transcriptionSilenceThreshold: parseFloat(event.target.value) || 0.001 })}
              />
              <p className="mt-1.5 text-[11px] text-gray-400">Lower = more sensitive (0.001 default). Increase if picking up background noise.</p>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {activeProfile && !editingProfileId && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12.5px] text-emerald-800">
                Active: <span className="font-medium">{activeProfile.name}</span> · {activeProfile.model} · {activeProfile.baseUrl}
              </div>
            )}

            {/* Add / edit form */}
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Keyterms / names (optional)</label>
              <input
                className="field"
                placeholder="e.g. Kubernetes, Kafka, PostgreSQL, Shivani Babar"
                value={settings.transcriptionKeyterms ?? ''}
                onChange={(event) => onUpdate({ transcriptionKeyterms: event.target.value })}
              />
              <p className="mt-1.5 text-[11px] text-gray-400">Sent as the ASR prompt so names and jargon come through correctly.</p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Name</label>
                <input
                  className="field"
                  placeholder="e.g. Groq Whisper (free)"
                  value={profileName}
                  onChange={(event) => setProfileName(event.target.value)}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Base URL</label>
                <input
                  className="field"
                  placeholder="https://api.groq.com/openai/v1"
                  value={profileBaseUrl}
                  onChange={(event) => setProfileBaseUrl(event.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-gray-700">API Key</label>
                <input
                  className="field"
                  type="password"
                  placeholder="gsk_… / sk-…"
                  value={profileKey}
                  onChange={(event) => setProfileKey(event.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-gray-700">Model</label>
                <input
                  className="field"
                  placeholder="whisper-large-v3"
                  value={profileModel}
                  onChange={(event) => setProfileModel(event.target.value)}
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={saveProfile}
                className="rounded-md bg-gray-900 px-4 py-2 text-[13.5px] font-medium text-white"
              >
                {editingProfileId ? 'Save' : 'Add'}
              </button>
              {editingProfileId && (
                <button
                  type="button"
                  onClick={cancelProfileEdit}
                  className="rounded-md border border-gray-300 px-4 py-2 text-[13.5px] font-medium text-gray-700"
                >
                  Cancel
                </button>
              )}
            </div>
            {editingProfileId && (
              <div className="mt-1 text-[12px] text-indigo-600">Editing {profileName} — Save to update, Cancel to discard</div>
            )}

            {/* Saved profiles */}
            {transcriptionProfiles.length > 0 && (
              <div className="mt-2">
                <h4 className="text-[13px] font-medium text-gray-700">Saved Transcription APIs</h4>
                <ul className="mt-2 space-y-2">
                  {transcriptionProfiles.map((profile) => {
                    const isActive = activeProfile?.id === profile.id;
                    return (
                      <li
                        key={profile.id}
                        className={`flex items-center justify-between gap-3 rounded-md border p-3 ${
                          isActive ? 'border-emerald-300 bg-emerald-50/50' : 'border-gray-200 bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium">{profile.name}</span>
                            {isActive && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-gray-500">{profile.model}</div>
                          <div className="tip truncate text-[10px] text-gray-400" data-tip={profile.baseUrl}>
                            {profile.baseUrl}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => useProfile(profile.id)}
                              className="text-[12px] font-medium text-emerald-700 hover:underline"
                            >
                              Use
                            </button>
                          )}
                          <button type="button" onClick={() => startEditProfile(profile)} className="text-[12px] text-indigo-600 hover:underline">
                            Edit
                          </button>
                          <button type="button" onClick={() => deleteProfile(profile.id)} className="text-[12px] text-red-600 hover:underline">
                            Delete
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void testTranscription()}
                disabled={testingTranscription || !activeProfile}
                className="rounded-md border border-gray-300 px-4 py-2 text-[13px] font-medium text-gray-700 disabled:opacity-50"
              >
                {testingTranscription ? 'Testing…' : 'Test connection'}
              </button>
              {transcriptionStatus && <span className="text-[12px] text-gray-600">{transcriptionStatus}</span>}
            </div>
            <p className="text-[11px] text-gray-400">
              Every ~3 s of audio is sent to <code>{'{baseUrl}'}/audio/transcriptions</code> (multipart WAV). Works with OpenAI whisper-1, Groq whisper-large-v3, and self-hosted faster-whisper servers. Test connection checks the <span className="font-medium">active</span> saved API. Audio never leaves the device only while Local is selected.
            </p>
          </div>
        )}
      </section>

      {/* Audio */}
      <section className="section">
        <h3 className="text-[16px] font-semibold text-gray-900">Audio Sources</h3>
        <p className="mt-1 text-[14px] text-gray-500">
          Choose how the interviewer / call output is captured. Loopback needs no cable; routed input works on
          laptops whose Realtek / Intel SST driver blocks loopback.
        </p>

        <div className="mt-4 space-y-3">
          <label className="flex items-center gap-3 text-[14px] text-gray-800">
            <input
              type="checkbox"
              checked={settings.systemAudioEnabled}
              onChange={(event) => onUpdate({ systemAudioEnabled: event.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            System audio (interviewer / call output)
          </label>

          {settings.systemAudioEnabled && (
            <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
              <span className="label-caps">System audio source</span>
              <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-gray-200 bg-white p-1">
                <button
                  type="button"
                  onClick={() => onUpdate({ audioSourceMode: 'loopback' })}
                  className={`rounded-md px-3 py-2 text-left text-[12.5px] font-medium transition ${
                    (settings.audioSourceMode ?? 'loopback') === 'loopback'
                      ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Windows loopback
                  <span className="block text-[11px] font-normal text-gray-400">automatic · no cable</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ audioSourceMode: 'input' })}
                  className={`rounded-md px-3 py-2 text-left text-[12.5px] font-medium transition ${
                    settings.audioSourceMode === 'input'
                      ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Input device (VB-Cable)
                  <span className="block text-[11px] font-normal text-gray-400">CABLE Output / Stereo Mix</span>
                </button>
              </div>

              {settings.audioSourceMode === 'input' && (
                <div className="mt-3 flex items-center gap-2">
                  <select
                    className="field max-w-[420px]"
                    value={settings.systemInputDeviceId}
                    onChange={(event) => onUpdate({ systemInputDeviceId: event.target.value })}
                  >
                    <option value="">Default input</option>
                    {devices.map((device) => (
                      <option key={device.deviceId} value={device.deviceId}>
                        {device.name}
                        {device.isLoopback ? ' (virtual / cable)' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void refreshDevices()}
                    className="shrink-0 rounded-md border border-gray-300 px-3 py-2 text-[13px] text-gray-700"
                  >
                    Refresh
                  </button>
                </div>
              )}

              <label className="mt-3 flex items-center gap-3 text-[13.5px] text-gray-800">
                <input
                  type="checkbox"
                  checked={settings.monitorAudioEnabled}
                  onChange={(event) => onUpdate({ monitorAudioEnabled: event.target.checked })}
                  className="h-4 w-4 accent-emerald-500"
                />
                Play captured call audio to my headphones
              </label>
              {settings.monitorAudioEnabled && (
                <select
                  className="field mt-2 max-w-[420px]"
                  value={settings.monitorOutputDeviceId}
                  onChange={(event) => onUpdate({ monitorOutputDeviceId: event.target.value })}
                >
                  <option value="">Default output</option>
                  {outputDevices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.name}
                    </option>
                  ))}
                </select>
              )}
              <p className="mt-2 text-[11.5px] text-gray-500">
                If Windows output is set to “CABLE Input”, you stop hearing the meeting — turn on monitoring to hear it
                again. Never monitor the microphone (feedback).
              </p>
            </div>
          )}

          <label className="flex items-center gap-3 text-[14px] text-gray-800">
            <input
              type="checkbox"
              checked={settings.microphoneEnabled}
              onChange={(event) => onUpdate({ microphoneEnabled: event.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            Microphone (your own voice)
          </label>

          {settings.microphoneEnabled && (
            <div className="flex items-center gap-2">
              <select
                className="field max-w-[420px]"
                value={settings.microphoneDeviceId}
                onChange={(event) => onUpdate({ microphoneDeviceId: event.target.value })}
              >
                <option value="">Default microphone</option>
                {devices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void refreshDevices()}
                className="shrink-0 rounded-md border border-gray-300 px-3 py-2 text-[13px] text-gray-700"
              >
                Refresh
              </button>
            </div>
          )}

          <p className="text-[11.5px] text-gray-400">
            VB-Cable setup (one-time): install from vb-audio.com/Cable → Windows Output = “CABLE Input”, Windows Input
            = “CABLE Output” → in the meeting app pick Speaker = “CABLE Input” and Mic = your real mic. Then select
            System audio source = “Input device (VB-Cable)” and choose “CABLE Output” above.
          </p>
        </div>
      </section>

      {/* Behavior */}
      <section className="section">
        <h3 className="text-[16px] font-semibold text-gray-900">Behavior</h3>
        <div className="mt-4 space-y-3">
          <label className="flex items-center gap-3 text-[14px] text-gray-800">
            <input
              type="checkbox"
              checked={settings.autoTriggerAI}
              onChange={(event) => onUpdate({ autoTriggerAI: event.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            Auto-answer when a question is detected
          </label>
          <label className="flex items-center gap-3 text-[14px] text-gray-800">
            <input
              type="checkbox"
              checked={settings.alwaysOnTop}
              onChange={(event) => onUpdate({ alwaysOnTop: event.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            Always on top
          </label>
          <label className="flex items-center gap-3 text-[14px] text-gray-800">
            <input
              type="checkbox"
              checked={settings.autoStart}
              onChange={(event) => onUpdate({ autoStart: event.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            Start with Windows
          </label>
        </div>
      </section>
    </div>
  );
}
