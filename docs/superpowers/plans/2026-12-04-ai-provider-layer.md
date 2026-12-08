# AI Provider Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** Every AI call goes through server/aiClient.ts, so the provider is chosen in env.
**Spec:** docs/superpowers/specs/2026-12-04-ai-provider-layer-design.md

## Global Constraints
- Env names: AI_PROVIDER, AI_API_KEY, AI_MODEL, AI_BASE_URL. DEEPSEEK_API_KEY still works on its own.
- The key appears in no log line, error message or HTTP response to the browser.
- The deepseek preset alone sends `thinking: { type: 'disabled' }`.

## Review Focus
1. A setup with only DEEPSEEK_API_KEY sends byte-for-byte the same model/URL/thinking as before.
2. A provider without tool support still gets an answer: on 400 the client retries without tools or JSON.
3. The key never leaks into errors that reach users or logs.
4. Ollama works with no key, sending no Authorization header.
5. /summary JSON parsing tolerates fences and prose.

### Task 1: server/aiClient.ts
**Produces:**
- `type AiConfig = { provider: string; label: string; baseUrl: string; model: string; apiKey: string; extraBody?: Record<string, unknown> }`
- `aiConfigFromEnv(env: Record<string, string | undefined>, warn?): AiConfig | null`
- `chatComplete(config, { temperature, max_tokens, json? }): Complete`
- `askAi(config, messages, { temperature?, max_tokens, timeoutMs }): Promise<string>`

- [ ] Tests:
  - the presets (url, model, label)
  - the DEEPSEEK_API_KEY fallback
  - overrides
  - an unknown provider and an incomplete custom give null
  - the deepseek-only thinking field
  - Bearer header present for openai, absent for keyless ollama
  - a 400 with tools retries once without tools and without response_format
  - an error message does not contain the key
- [ ] Remove `deepSeekComplete` from aiToolLoop and move its test.
- [ ] Commit `feat: provider-neutral AI client chosen by env`.

### Task 2: harness callers use the config
- createSummaryAi(config), lineAssistant group AI, Telegram group answer, index.ts wiring.
- [ ] Existing tests are updated to pass config/env, and the DEEPSEEK_API_KEY env tests keep passing.
- [ ] Commit.

### Task 3: one-shot callers, web assistant, texts, JSON
- LINE 1:1, Telegram 1:1 (askAi).
- Rename deepseekAssistant to aiAssistant(config), including vite.config.
- Replace the "DeepSeek" texts and status flags.
- validateProposal extracts JSON.
- [ ] Tests: the web assistant returns `label · model`; validateProposal reads fenced JSON.
- [ ] Commit.

### Task 4: docs and review
- [ ] Add `.env.example` with the AI_* lines.
- [ ] Run the full suite, the strict tsc check and the final opus review, and do the fix pass.
