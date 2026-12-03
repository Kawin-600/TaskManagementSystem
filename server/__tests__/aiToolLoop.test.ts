// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deepSeekComplete, runToolLoop, type LoopMessage, type ToolDef } from '../aiToolLoop';

const say = (content: string): LoopMessage => ({ role: 'assistant', content });
const callTool = (name: string, args: string, id = 'c1'): LoopMessage => ({
  role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: args } }],
});
const echo: ToolDef = { name: 'echo', description: 'echo', parameters: { type: 'object' }, run: (args) => ({ got: args.v }) };
const start = [{ role: 'user', content: 'hi' }];

describe('runToolLoop', () => {
  it('returns a plain answer after one call, without tools', async () => {
    const complete = vi.fn(async (_m: LoopMessage[], _t: ToolDef[] | undefined, _ms: number) => say('answer'));
    expect(await runToolLoop({ complete, messages: start, tools: [] })).toBe('answer');
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][1]).toBeUndefined();
  });

  it('runs a tool and feeds its result back', async () => {
    const complete = vi.fn().mockResolvedValueOnce(callTool('echo', '{"v":7}')).mockResolvedValueOnce(say('done'));
    expect(await runToolLoop({ complete, messages: start, tools: [echo] })).toBe('done');
    const second = complete.mock.calls[1][0] as LoopMessage[];
    expect(second.at(-2)?.tool_calls?.[0].function.name).toBe('echo');
    expect(second.at(-1)).toEqual({ role: 'tool', tool_call_id: 'c1', content: '{"got":7}' });
    expect(complete.mock.calls[1][1]).toEqual([echo]);
  });

  it('turns a throwing tool, bad JSON or an unknown name into an error result and goes on', async () => {
    const boom: ToolDef = { ...echo, name: 'boom', run: () => { throw new Error('nope'); } };
    const complete = vi.fn()
      .mockResolvedValueOnce({ role: 'assistant', content: '', tool_calls: [
        { id: 'a', type: 'function', function: { name: 'boom', arguments: '{}' } },
        { id: 'b', type: 'function', function: { name: 'echo', arguments: '{bad' } },
        { id: 'c', type: 'function', function: { name: 'ghost', arguments: '{}' } },
      ] })
      .mockResolvedValueOnce(say('ok'));
    expect(await runToolLoop({ complete, messages: start, tools: [echo, boom] })).toBe('ok');
    const results = (complete.mock.calls[1][0] as LoopMessage[]).filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content!));
    expect(results.map((r) => typeof r.error)).toEqual(['string', 'string', 'string']);
  });

  it('stops after 20 tool rounds and asks for a final answer without tools', async () => {
    const complete = vi.fn(async (_m: LoopMessage[], tools: ToolDef[] | undefined) => (tools ? callTool('echo', '{}') : say('final')));
    expect(await runToolLoop({ complete, messages: start, tools: [echo] })).toBe('final');
    expect(complete).toHaveBeenCalledTimes(21);
    const last = complete.mock.calls[20][0] as LoopMessage[];
    expect(last.at(-1)).toMatchObject({ role: 'user', content: 'ข้อมูลเท่าที่มีพอแล้ว ตอบเลย ห้ามเรียก tool' });
  });

  it('keeps 8 s for the final answer even when every call uses all its time', async () => {
    let t = 0;
    const complete = vi.fn(async (_m: LoopMessage[], tools: ToolDef[] | undefined, ms: number) => { t += ms; return tools ? callTool('echo', '{}') : say('late'); });
    expect(await runToolLoop({ complete, messages: start, tools: [echo], now: () => t })).toBe('late');
    // the round may use 45 - 8 = 37 s; the final call gets the 8 s that are left, and the total stays at 45 s
    expect(complete.mock.calls.map((c) => c[2])).toEqual([37_000, 8_000]);
    expect(t).toBe(45_000);
  });

  it('answers from what it has when a later round fails', async () => {
    const complete = vi.fn()
      .mockResolvedValueOnce(callTool('echo', '{"v":1}'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(say('from round 1'));
    expect(await runToolLoop({ complete, messages: start, tools: [echo] })).toBe('from round 1');
    expect(complete.mock.calls[2][1]).toBeUndefined();
  });

  it('still fails when the first call fails', async () => {
    const complete = vi.fn().mockRejectedValue(new Error('down'));
    await expect(runToolLoop({ complete, messages: start, tools: [echo] })).rejects.toThrow('down');
  });

  it('stops calling tools once 40 000 characters of results are used', async () => {
    const big: ToolDef = { ...echo, name: 'big', run: () => 'x'.repeat(7000) };
    const complete = vi.fn(async (_m: LoopMessage[], tools: ToolDef[] | undefined) => (tools ? callTool('big', '{}') : say('enough')));
    expect(await runToolLoop({ complete, messages: start, tools: [big] })).toBe('enough');
    expect(complete).toHaveBeenCalledTimes(7); // 6 rounds × 7000 = 42 000 > 40 000, then the final call
  });

  it('gives a tool call without an id one, so the next request stays valid', async () => {
    const complete = vi.fn()
      .mockResolvedValueOnce({ role: 'assistant', content: '', tool_calls: [{ type: 'function', function: { name: 'echo', arguments: '{}' } }] })
      .mockResolvedValueOnce(say('ok'));
    await runToolLoop({ complete, messages: start, tools: [echo] });
    const sent = complete.mock.calls[1][0] as LoopMessage[];
    expect(sent.at(-2)!.tool_calls![0].id).toBeTruthy();
    expect(sent.at(-1)!.tool_call_id).toBe(sent.at(-2)!.tool_calls![0].id);
  });

  it('uses the final note the caller gives', async () => {
    const complete = vi.fn(async (_m: LoopMessage[], tools: ToolDef[] | undefined) => (tools ? callTool('echo', '{}') : say('x')));
    await runToolLoop({ complete, messages: start, tools: [echo], maxRounds: 1, finalNote: 'ตอบเป็น JSON' });
    expect((complete.mock.calls[1][0] as LoopMessage[]).at(-1)!.content).toBe('ตอบเป็น JSON');
  });

  it('cuts tool results to 8000 characters', async () => {
    const big: ToolDef = { ...echo, name: 'big', run: () => 'x'.repeat(9000) };
    const complete = vi.fn().mockResolvedValueOnce(callTool('big', '{}')).mockResolvedValueOnce(say('ok'));
    await runToolLoop({ complete, messages: start, tools: [big] });
    expect((complete.mock.calls[1][0] as LoopMessage[]).at(-1)!.content!.length).toBe(8000);
  });
});

describe('deepSeekComplete', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('sends tools only when given and returns the message', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'x' } }] }));
    }));
    const complete = deepSeekComplete('k', { temperature: 0.2, max_tokens: 100, json: true });
    expect(await complete([{ role: 'user', content: 'q' }], undefined, 1000)).toMatchObject({ content: 'x' });
    await complete([{ role: 'user', content: 'q' }], [echo], 1000);
    expect(bodies[0]).not.toHaveProperty('tools');
    expect(bodies[0]).toMatchObject({ model: 'deepseek-flash', response_format: { type: 'json_object' }, temperature: 0.2, max_tokens: 100 });
    expect(bodies[1].tools).toEqual([{ type: 'function', function: { name: 'echo', description: 'echo', parameters: { type: 'object' } } }]);
  });
  it('throws on an HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    await expect(deepSeekComplete('k', { temperature: 0, max_tokens: 1 })([], undefined, 1000)).rejects.toThrow();
  });
});
