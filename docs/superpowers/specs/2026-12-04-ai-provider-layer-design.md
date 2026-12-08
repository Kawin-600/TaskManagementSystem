# Switch the AI provider through configuration

Date: 2026-12-04. Size: a small project. Approved by the user (option A).

## Why
Every AI call is hard-wired to DeepSeek: the URL, the model `deepseek-flash`, and DeepSeek-only `thinking` sit in five places. Using another provider means editing backend code. The user wants two separate layers:
1. the harness: the tool loop, tools and limits;
2. the AI call: a provider is chosen by configuration only, and any provider works.

## Goal
- The provider is chosen in `.env.local` and takes effect after the container restarts.
- Non-goal: changing it from the web (option B, kept for later, see Later).
- Anti-goal: an existing setup with only `DEEPSEEK_API_KEY` stops working.

## Approaches
- **Picked: one OpenAI-compatible client with a preset per provider.** It covers DeepSeek, OpenAI, Gemini, Claude (through Anthropic's OpenAI-compatible endpoint), OpenRouter, Groq, Ollama and custom URLs.
- Rejected: one native client per provider. That is several times the code for the same result today.
- Rejected: a third-party SDK. It is a new dependency, and the call shape is already the same everywhere.

## Design
**Configuration** (server/aiClient.ts, `aiConfigFromEnv(env)`).
- `AI_PROVIDER` is one of deepseek | openai | gemini | anthropic | openrouter | groq | ollama | custom.
- `AI_API_KEY` is the key. `AI_MODEL` and `AI_BASE_URL` are optional and override the preset.
- Fallback: with no `AI_PROVIDER`/`AI_API_KEY` but a `DEEPSEEK_API_KEY`, the provider is deepseek.
- An unknown provider, or custom without a URL or model, gives null plus a warning.
- Ollama needs no key.
- The key is never logged or sent to the browser.

**Client.** `chatComplete(config, { temperature, max_tokens, json? })` returns the loop's `Complete`. `askAi(config, messages, opts)` returns text, for one-shot calls.
- Preset-only body fields (DeepSeek's `thinking`) are sent only for that provider.
- When a request that carried `tools` or JSON mode gets HTTP 400, the client retries once without either. The bot then still answers on models that lack tools or JSON mode.

**Harness.** `runToolLoop` and the tools are unchanged. `deepSeekComplete` is removed.

**Callers.** These all take the config:
- group Q&A on LINE and Telegram;
- /summary;
- 1:1 chat on LINE and Telegram;
- the web assistant (`server/aiAssistant.ts`, renamed from deepseekAssistant).

Status flags (`aiConfigured`) and user-facing texts stop saying "DeepSeek". The web assistant shows `<label> · <model>`.

**Summary JSON.** `validateProposal` accepts JSON wrapped in ```json fences or surrounded by prose, taking the outermost `{…}`.

## Calls made by Claude (check these)
- Claude goes through Anthropic's OpenAI-compatible endpoint, not a native client.
- Default models are only presets; `AI_MODEL` overrides them.
- Retrying without tools or JSON happens on HTTP 400 only.

## Later (option B, not now)
An admin page to choose the provider, paste the key, test it and save, with no restart. The key would be stored encrypted and never returned to the browser.
