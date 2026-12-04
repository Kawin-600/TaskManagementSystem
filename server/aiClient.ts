/**
 * The one place that knows which AI provider is used. Everything else (the tool loop, the bots, the web assistant) gets a
 * `Complete` or text from here. Providers are chosen in env:
 *   AI_PROVIDER = deepseek | openai | gemini | anthropic | openrouter | groq | ollama | custom
 *   AI_API_KEY, and optionally AI_MODEL and AI_BASE_URL to override the preset.
 * With none of those, DEEPSEEK_API_KEY alone keeps the old DeepSeek setup working (also when AI_PROVIDER=deepseek has no AI_API_KEY).
 * All presets speak the OpenAI chat-completions API (Claude through Anthropic's OpenAI-compatible endpoint).
 */
import type { Complete, LoopMessage, ToolDef } from './aiToolLoop';

export type AiConfig = {
  provider: string; label: string; baseUrl: string; model: string; apiKey: string;
  /** Provider-only request fields, e.g. DeepSeek's `thinking`. */
  extraBody?: Record<string, unknown>;
  /** The model rejects a temperature (Claude 4.7+ needs it absent). */
  noTemperature?: boolean;
  /** The provider has no response_format json_object; the prompt asks for JSON instead. */
  noJsonMode?: boolean;
};

type Preset = { label: string; baseUrl: string; model: string; extraBody?: Record<string, unknown>; keyless?: boolean; noTemperature?: boolean; noJsonMode?: boolean };
export const PROVIDERS: Record<string, Preset> = {
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', extraBody: { thinking: { type: 'disabled' } } },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  gemini: { label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  anthropic: { label: 'Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5', noTemperature: true, noJsonMode: true },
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
  if (!provider && apiKey) { warn('AI_API_KEY is set but AI_PROVIDER is empty; set AI_PROVIDER so the key goes to the right company. AI is off.'); return null; }
  if (!provider) {
    if (!value('DEEPSEEK_API_KEY')) return null;
    provider = 'deepseek';
  }
  if (provider === 'deepseek' && !apiKey) apiKey = value('DEEPSEEK_API_KEY');
  const preset = Object.hasOwn(PROVIDERS, provider) ? PROVIDERS[provider] : undefined;
  if (!preset) { warn(`AI_PROVIDER "${provider}" is not one of ${Object.keys(PROVIDERS).join(', ')}; AI is off.`); return null; }
  if (!apiKey && !preset.keyless) { warn(`AI_PROVIDER is ${provider} but AI_API_KEY is empty; AI is off.`); return null; }
  const baseUrl = (value('AI_BASE_URL') || preset.baseUrl).replace(/\/+$/, '');
  const model = value('AI_MODEL') || preset.model;
  if (!baseUrl || !model) { warn(`AI_PROVIDER is ${provider}: set AI_BASE_URL and AI_MODEL; AI is off.`); return null; }
  return {
    provider, label: preset.label, baseUrl, model, apiKey,
    ...(preset.extraBody ? { extraBody: preset.extraBody } : {}),
    ...(preset.noTemperature ? { noTemperature: true } : {}),
    ...(preset.noJsonMode ? { noJsonMode: true } : {}),
  };
}

/** Text shown to people, e.g. "OpenAI · gpt-4.1-mini". */
export const aiLabel = (config: AiConfig) => `${config.label} · ${config.model}`;

/** Added to the system message: some models (DeepSeek) slip Chinese words into Thai answers. */
const LANGUAGE_NOTE = 'ตอบเป็นภาษาไทย (หรือภาษาอังกฤษถ้าผู้ใช้ถามเป็นภาษาอังกฤษ) ห้ามใช้อักษรจีน';
const HAN = /[㐀-䶿一-鿿豈-﫿]/g;
const CJK_PUNCTUATION: Record<string, string> = { '，': ', ', '、': ', ', '。': '. ', '：': ': ', '；': '; ', '！': '! ', '？': '? ', '（': ' (', '）': ') ', '「': '"', '」': '"', '“': '"', '”': '"' };

/** Removes Chinese characters and swaps Chinese punctuation for ordinary punctuation; other text is left as it is. */
export function stripChinese(text: string): string {
  if (!/[　-〿㐀-䶿一-鿿豈-﫿！-？]/.test(text)) return text;
  return text
    .replace(HAN, '')
    .replace(/[，、。：；！？（）「」“”]/g, (c) => CJK_PUNCTUATION[c])
    .replace(/[ \t]+([,.:;!?)])/g, '$1')
    .replace(/([,.:;!?]) {2,}/g, '$1 ')
    .replace(/[ \t]+$/gm, '');
}

/** The messages with the language note added to the first system message (the caller's array is not changed). */
function withLanguageNote(messages: LoopMessage[]): LoopMessage[] {
  const i = messages.findIndex((m) => m.role === 'system');
  if (i < 0) return messages;
  return messages.map((m, j) => (j === i ? { ...m, content: `${m.content ?? ''}
${LANGUAGE_NOTE}` } : m));
}

/**
 * Earlier tool calls and results as plain text, for a request that sends no tools: some providers reject tool messages
 * without tool definitions. Consecutive user turns are merged so roles still alternate.
 */
function flattenToolHistory(messages: LoopMessage[]): LoopMessage[] {
  const out: LoopMessage[] = [];
  const push = (role: string, content: string) => {
    const last = out[out.length - 1];
    if (last && last.role === role && role === 'user') last.content = `${last.content ?? ''}\n\n${content}`;
    else out.push({ role, content });
  };
  for (const m of messages) {
    if (m.role === 'tool') push('user', `[ผลจากเครื่องมือ]: ${m.content ?? ''}`);
    else if (m.tool_calls?.length) {
      const calls = m.tool_calls.map((c) => `${c.function.name}(${c.function.arguments})`).join(', ');
      push('assistant', [m.content, `[เรียกเครื่องมือ: ${calls}]`].filter(Boolean).join('\n'));
    } else out.push({ ...m });
  }
  return out;
}

/**
 * One chat completion for the tool loop. A 400 on a request with JSON mode or tools (a model without them) is retried:
 * first without JSON mode, keeping the tools, then without tools. Requests without tools carry no tool messages.
 */
export function chatComplete(config: AiConfig, extra: { temperature?: number; max_tokens: number; json?: boolean }): Complete {
  const send = (messages: LoopMessage[], tools: ToolDef[] | undefined, json: boolean, timeoutMs: number) => fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}) },
    body: JSON.stringify({
      model: config.model,
      messages: withLanguageNote(tools?.length ? messages : flattenToolHistory(messages)),
      ...(extra.temperature !== undefined && !config.noTemperature ? { temperature: extra.temperature } : {}),
      max_tokens: extra.max_tokens, ...config.extraBody,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
      ...(tools?.length ? { tools: tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  /** The provider's error text, cut short and with the key masked in case the provider echoes it. */
  const errorText = async (response: Response) => {
    const text = (await response.text().catch(() => '')).slice(0, 300);
    return config.apiKey ? text.split(config.apiKey).join('***') : text;
  };
  return async (messages, tools, timeoutMs) => {
    const started = Date.now();
    const left = () => Math.max(timeoutMs - (Date.now() - started), 1000);
    let json = Boolean(extra.json) && !config.noJsonMode;
    let sendTools = tools?.length ? tools : undefined;
    let response = await send(messages, sendTools, json, timeoutMs);
    while (response.status === 400 && (json || sendTools)) {
      const detail = await errorText(response);
      const dropping = json ? 'JSON mode' : 'tools';
      console.warn(`${config.label} rejected the request (400) with ${dropping}; retrying without it. ${detail}`);
      if (json) json = false; else sendTools = undefined;
      response = await send(messages, sendTools, json, left());
    }
    if (!response.ok) {
      const detail = await errorText(response);
      throw new Error(`AI request failed: ${config.label} ${response.status} ${detail}`.trim());
    }
    const message = ((await response.json()) as { choices?: { message?: LoopMessage }[] }).choices?.[0]?.message;
    if (!message) throw new Error('Empty AI response');
    return typeof message.content === 'string' ? { ...message, content: stripChinese(message.content) } : message;
  };
}

/** A single question with no tools; returns the trimmed answer, throwing when it is empty. */
export async function askAi(
  config: AiConfig, messages: LoopMessage[], opts: { temperature?: number; max_tokens: number; timeoutMs: number },
): Promise<string> {
  const reply = await chatComplete(config, { temperature: opts.temperature, max_tokens: opts.max_tokens })(messages, undefined, opts.timeoutMs);
  const text = (reply.content ?? '').trim();
  if (!text) throw new Error('Empty AI response');
  return text;
}
