/** A capped tool-calling loop for DeepSeek's OpenAI-style chat API. Tools are read-only by convention of their callers. */

export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type LoopMessage = { role: string; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };
export type ToolDef = { name: string; description: string; parameters: object; run(args: Record<string, unknown>): unknown };
/** One chat completion; `tools` undefined means a plain call. */
export type Complete = (messages: LoopMessage[], tools: ToolDef[] | undefined, timeoutMs: number) => Promise<LoopMessage>;

export const MAX_ROUNDS = 20;
export const DEADLINE_MS = 45_000;
/** Kept back for the final answer call, so a slow round cannot leave it without time. */
const FINAL_RESERVE_MS = 8_000;
/** A tool round starts only with at least this much time left on top of the reserve. */
const MIN_ROUND_MS = 10_000;
const MAX_RESULT = 8000;
/** Tool result characters per run; past it no more tools run and the loop asks for the answer. */
const MAX_TOTAL_RESULTS = 40_000;
export const FINAL_NOTE = 'ข้อมูลเท่าที่มีพอแล้ว ตอบเลย ห้ามเรียก tool';

async function runTool(tools: ToolDef[], call: ToolCall): Promise<string> {
  let result: unknown;
  try {
    const tool = tools.find((t) => t.name === call.function?.name);
    if (!tool) throw new Error(`unknown tool ${String(call.function?.name)}`);
    let args: unknown;
    try { args = JSON.parse(call.function.arguments || '{}'); } catch { throw new Error('arguments are not valid JSON'); }
    result = await tool.run(args && typeof args === 'object' ? args as Record<string, unknown> : {});
  } catch (error) {
    result = { error: error instanceof Error ? error.message : String(error) };
  }
  const text = typeof result === 'string' ? result : JSON.stringify(result ?? null);
  return text.slice(0, MAX_RESULT);
}

/**
 * Calls the AI, runs any tools it asks for and calls again, until it answers. Limits: `maxRounds` calls with tools,
 * `deadlineMs` in total (8 s of it kept for the answer), and 40 000 characters of tool results. Past any limit, or when a
 * later round fails, one last call without tools asks for the answer from what was gathered. A failing first call throws.
 */
export async function runToolLoop(opts: {
  complete: Complete; messages: LoopMessage[]; tools: ToolDef[];
  maxRounds?: number; deadlineMs?: number; now?: () => number; finalNote?: string;
}): Promise<string> {
  const now = opts.now ?? Date.now;
  const maxRounds = opts.maxRounds ?? MAX_ROUNDS;
  const end = now() + (opts.deadlineMs ?? DEADLINE_MS);
  const messages = [...opts.messages];
  const timeLeft = () => Math.max(end - now(), 1000);
  if (!opts.tools.length) return (await opts.complete(messages, undefined, timeLeft())).content ?? '';
  let used = 0;
  for (let round = 0; round < maxRounds && used <= MAX_TOTAL_RESULTS; round += 1) {
    const left = end - now();
    if (left < MIN_ROUND_MS + FINAL_RESERVE_MS) break;
    let reply: LoopMessage;
    try { reply = await opts.complete(messages, opts.tools, left - FINAL_RESERVE_MS); } catch (error) {
      if (round === 0) throw error;
      break; // answer from what the earlier rounds gathered
    }
    if (!reply.tool_calls?.length) return reply.content ?? '';
    const calls = reply.tool_calls.map((call, i) => ({ ...call, id: call.id || `call_${round}_${i}` }));
    messages.push({ role: 'assistant', content: reply.content ?? '', tool_calls: calls });
    for (const call of calls) {
      const content = used > MAX_TOTAL_RESULTS ? JSON.stringify({ error: 'tool budget used up; answer now' }) : await runTool(opts.tools, call);
      used += content.length;
      messages.push({ role: 'tool', tool_call_id: call.id, content });
    }
  }
  messages.push({ role: 'user', content: opts.finalNote ?? FINAL_NOTE });
  return (await opts.complete(messages, undefined, timeLeft())).content ?? '';
}

export function deepSeekComplete(apiKey: string, extra: { temperature: number; max_tokens: number; json?: boolean }): Complete {
  return async (messages, tools, timeoutMs) => {
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'deepseek-flash', messages, thinking: { type: 'disabled' }, temperature: extra.temperature, max_tokens: extra.max_tokens,
        ...(extra.json ? { response_format: { type: 'json_object' } } : {}),
        ...(tools?.length ? { tools: tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`AI request failed: ${response.status}`);
    const message = ((await response.json()) as { choices?: { message?: LoopMessage }[] }).choices?.[0]?.message;
    if (!message) throw new Error('Empty AI response');
    return message;
  };
}
