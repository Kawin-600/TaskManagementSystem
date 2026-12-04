/**
 * The one place that knows which AI provider is used. Everything else (the tool loop, the bots, the web assistant) gets a
 * `Complete` or text from here. Providers are chosen in env:
 *   AI_PROVIDER = deepseek | openai | gemini | anthropic | openrouter | groq | ollama | custom
 *   AI_API_KEY, and optionally AI_MODEL and AI_BASE_URL to override the preset.
 * With none of those, DEEPSEEK_API_KEY alone keeps the old DeepSeek setup working.
 * All presets speak the OpenAI chat-completions API (Claude through Anthropic's OpenAI-compatible endpoint).
 */
import type { Complete, LoopMessage } from './aiToolLoop';

export type AiConfig = {
  provider: string; label: string; baseUrl: string; model: string; apiKey: string;
  /** Provider-only request fields, e.g. DeepSeek's `thinking`. */
  extraBody?: Record<string, unknown>;
};

type Preset = { label: string; baseUrl: string; model: string; extraBody?: Record<string, unknown>; keyless?: boolean };
export const PROVIDERS: Record<string, Preset> = {
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', extraBody: { thinking: { type: 'disabled' } } },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  gemini: { label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  anthropic: { label: 'Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
  groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  ollama: { label: 'Ollama', baseUrl: 'http://host.docker.internal:11434/v1', model: 'llama3.1', keyless: true },
  custom: { label: 'AI', baseUrl: '', model: '', keyless: true },
};

/** The AI settings from env, or null (with a warning when something was set but is unusable). Never logs the key. */
export function aiConfigFromEnv(env: Record<string, string | undefined>, warn: (message: string) => void = console.warn): AiConfig | null {
  const value = (name: string) => (env[name] ?? '').trim();
  let provider = value('AI_PROVIDER').toLowerCase();
  let apiKey = value('AI_API_KEY');
  if (!provider && !apiKey) {
    if (!value('DEEPSEEK_API_KEY')) return null;
    provider = 'deepseek';
    apiKey = value('DEEPSEEK_API_KEY');
  }
  if (!provider) provider = 'deepseek';
  const preset = PROVIDERS[provider];
  if (!preset) { warn(`AI_PROVIDER "${provider}" is not one of ${Object.keys(PROVIDERS).join(', ')}; AI is off.`); return null; }
  if (!apiKey && !preset.keyless) { warn(`AI_PROVIDER is ${provider} but AI_API_KEY is empty; AI is off.`); return null; }
  const baseUrl = (value('AI_BASE_URL') || preset.baseUrl).replace(/\/+$/, '');
  const model = value('AI_MODEL') || preset.model;
  if (!baseUrl || !model) { warn(`AI_PROVIDER is ${provider}: set AI_BASE_URL and AI_MODEL; AI is off.`); return null; }
  return { provider, label: preset.label, baseUrl, model, apiKey, ...(preset.extraBody ? { extraBody: preset.extraBody } : {}) };
}

/** Text shown to people, e.g. "OpenAI · gpt-4.1-mini". */
export const aiLabel = (config: AiConfig) => `${config.label} · ${config.model}`;

/**
 * One chat completion for the tool loop. When a request that carried tools or JSON mode is rejected with 400 (the model
 * lacks them), it is sent once more without either, so the bot still answers.
 */
export function chatComplete(config: AiConfig, extra: { temperature: number; max_tokens: number; json?: boolean }): Complete {
  const send = async (messages: LoopMessage[], tools: Parameters<Complete>[1], timeoutMs: number, plain: boolean) => fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}) },
    body: JSON.stringify({
      model: config.model, messages, temperature: extra.temperature, max_tokens: extra.max_tokens, ...config.extraBody,
      ...(!plain && extra.json ? { response_format: { type: 'json_object' } } : {}),
      ...(!plain && tools?.length ? { tools: tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return async (messages, tools, timeoutMs) => {
    const started = Date.now();
    let response = await send(messages, tools, timeoutMs, false);
    if (response.status === 400 && (tools?.length || extra.json)) {
      console.warn(`${config.label} rejected tools/JSON mode (400); retrying without them.`);
      response = await send(messages, undefined, Math.max(timeoutMs - (Date.now() - started), 1000), true);
    }
    if (!response.ok) throw new Error(`AI request failed: ${config.label} ${response.status}`);
    const message = ((await response.json()) as { choices?: { message?: LoopMessage }[] }).choices?.[0]?.message;
    if (!message) throw new Error('Empty AI response');
    return message;
  };
}

/** A single question with no tools; returns the trimmed answer, throwing when it is empty. */
export async function askAi(
  config: AiConfig, messages: LoopMessage[], opts: { temperature?: number; max_tokens: number; timeoutMs: number },
): Promise<string> {
  const reply = await chatComplete(config, { temperature: opts.temperature ?? 0.7, max_tokens: opts.max_tokens })(messages, undefined, opts.timeoutMs);
  const text = (reply.content ?? '').trim();
  if (!text) throw new Error('Empty AI response');
  return text;
}
