// @vitest-environment node
import { createHmac } from 'node:crypto';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { facebookAssistant } from '../facebookAssistant';

const env = {
  FACEBOOK_PAGE_ACCESS_TOKEN: 'page-token-xyz', FACEBOOK_APP_SECRET: 'app-secret', FACEBOOK_VERIFY_TOKEN: 'verify-me',
  AI_PROVIDER: 'deepseek', AI_API_KEY: 'ai-key',
};
const workspace = '12345678-1234-1234-1234-123456789abc';
const snapshot = {
  [STORAGE_KEYS.users]: [{ id: 'u1', name: 'User', role: 'staff' }],
  [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'Project', memberIds: ['u1'] }, { id: 'p2', name: 'Other', memberIds: [] }],
  [STORAGE_KEYS.tasks]: [{ id: 't1', title: 'visible task', projectId: 'p1', assigneeId: 'u1', status: 'todo' }, { id: 't2', title: 'private task', projectId: 'p2', assigneeId: 'u1', status: 'todo' }],
};

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A plugin with a fake Graph API and AI; returns helpers to call its endpoints. */
async function setup(options: { aiAnswer?: string; envOverride?: Record<string, string>; pageReadDenied?: boolean } = {}) {
  const storageDir = await mkdtemp(join(tmpdir(), 'fb-'));
  const sent: { recipient: string; text: string }[] = [];
  const aiBodies: any[] = [];
  const graph: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url.includes('/chat/completions')) {
      aiBodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: options.aiAnswer ?? 'คำตอบ' } }] }));
    }
    graph.push({ url, init });
    if (url.includes('/me/messages')) {
      const body = JSON.parse(String(init.body));
      sent.push({ recipient: body.recipient.id, text: body.message.text });
      return new Response(JSON.stringify({ recipient_id: body.recipient.id, message_id: 'm' }));
    }
    if (url.includes('/me?fields=')) {
      return options.pageReadDenied
        ? new Response(JSON.stringify({ error: { message: "(#100) requires the 'pages_read_engagement' permission", code: 100 } }), { status: 400 })
        : new Response(JSON.stringify({ username: 'teampage', id: '999' }));
    }
    return new Response(JSON.stringify({ result: 'success' }));
  }));
  const plugin = facebookAssistant({ ...env, ...options.envOverride }, { storageDir, loadWorkspace: async () => snapshot });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (m: any) => { handler = m; } } });
  async function call(url: string, init: { method?: string; body?: string; headers?: Record<string, string>; address?: string } = {}) {
    const req = Object.assign(Readable.from(init.body ? [Buffer.from(init.body)] : []), {
      url, method: init.method ?? 'GET', headers: { host: 'localhost:3000', ...init.headers }, socket: { remoteAddress: init.address ?? '127.0.0.1' },
    });
    let status = 0; let text = '';
    const next = vi.fn();
    await handler(req, { writeHead: (s: number) => { status = s; }, end: (b?: string) => { text = b ?? ''; } }, next);
    return { status, text, next };
  }
  const sign = (body: string, secret = 'app-secret') => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  const webhook = (messaging: object[], secret?: string) => {
    const body = JSON.stringify({ object: 'page', entry: [{ id: '999', time: 1, messaging }] });
    return call('/api/facebook/webhook', { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(body, secret) } });
  };
  const settings = (action: string, extra: { address?: string; userId?: string } = {}) => call('/api/facebook/settings', {
    method: 'POST', body: JSON.stringify({ userId: extra.userId ?? 'u1', action }), address: extra.address,
    headers: { 'content-type': 'application/json', 'x-taskflow-workspace': workspace },
  });
  const text = (psid: string, value: string, extra: object = {}) => ({ sender: { id: psid }, recipient: { id: '999' }, timestamp: 1, message: { mid: `m-${value}`, text: value, ...extra } });
  return { storageDir, sent, aiBodies, graph, call, webhook, settings, text };
}

/** Connects u1 through a settings link and the referral event; returns the code. */
async function link(t: Awaited<ReturnType<typeof setup>>, psid = '555', via: 'referral' | 'postback' = 'referral', userId = 'u1') {
  const before = t.sent.length;
  const { text } = await t.settings('connect', { userId });
  const url = new URL(JSON.parse(text).url);
  const ref = url.searchParams.get('ref')!;
  const event = via === 'referral'
    ? { sender: { id: psid }, recipient: { id: '999' }, timestamp: 1, referral: { ref, source: 'SHORTLINK', type: 'OPEN_THREAD' } }
    : { sender: { id: psid }, recipient: { id: '999' }, timestamp: 1, postback: { title: 'Get Started', payload: 'GET_STARTED', referral: { ref, source: 'SHORTLINK', type: 'OPEN_THREAD' } } };
  expect((await t.webhook([event])).status).toBe(200);
  await vi.waitFor(() => expect(t.sent.slice(before).some((m) => m.recipient === psid && m.text.startsWith('เชื่อมบัญชี TaskFlow แล้ว'))).toBe(true));
  return { url, ref };
}

describe('facebookAssistant webhook', () => {
  it('answers the verification GET only with the right verify token', async () => {
    const t = await setup();
    expect(await t.call('/api/facebook/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=4242')).toMatchObject({ status: 200, text: '4242' });
    expect((await t.call('/api/facebook/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=4242')).status).toBe(403);
  });

  it('rejects a POST whose signature does not match the App Secret, and does nothing', async () => {
    const t = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await t.webhook([t.text('555', 'hi')], 'forged')).status).toBe(401);
    const unsigned = await t.call('/api/facebook/webhook', { method: 'POST', body: '{"object":"page","entry":[]}', headers: { 'content-type': 'application/json' } });
    expect(unsigned.status).toBe(401);
    await new Promise((r) => setTimeout(r, 20));
    expect(t.sent).toHaveLength(0);
    expect(t.aiBodies).toHaveLength(0);
  });

  it('links through the m.me ref and then answers from that user’s visible tasks only', async () => {
    const t = await setup();
    const { url } = await link(t);
    expect(url.origin + url.pathname).toBe('https://m.me/teampage');
    expect(await readdir(t.storageDir)).toContain(`${workspace}.${Buffer.from('u1').toString('hex')}.facebook.json`);
    expect(JSON.parse((await t.settings('status')).text)).toMatchObject({ configured: true, botConfigured: true });

    await t.webhook([t.text('555', 'งานฉันมีอะไรบ้าง')]);
    await vi.waitFor(() => expect(t.sent.some((m) => m.text === 'คำตอบ')).toBe(true));
    const context = JSON.stringify(t.aiBodies[0].messages);
    expect(context).toContain('visible task');
    expect(context).not.toContain('private task');
    expect(context).toContain('งานฉันมีอะไรบ้าง');
  });

  it('links a brand-new person through the Get Started postback referral', async () => {
    const t = await setup();
    await link(t, '777', 'postback');
    expect(JSON.parse((await t.settings('status')).text).configured).toBe(true);
  });

  it('tells an already linked person they are linked when an old link is opened again', async () => {
    const t = await setup();
    const { ref } = await link(t);
    const before = t.sent.length;
    await t.webhook([{ sender: { id: '555' }, timestamp: 1, referral: { ref, source: 'SHORTLINK' } }]);
    await t.webhook([{ sender: { id: '555' }, timestamp: 1, referral: { ref: 'old-code', source: 'SHORTLINK' } }]);
    await vi.waitFor(() => expect(t.sent.length).toBe(before + 2));
    for (const message of t.sent.slice(before)) {
      expect(message.text).toContain('เชื่อมบัญชี TaskFlow ไว้แล้ว');
      expect(message.text).not.toContain('หมดอายุ');
    }
    expect((await readdir(t.storageDir)).filter((name) => name.endsWith('.facebook.json'))).toHaveLength(1);
  });

  it('does not link with an unknown, reused or expired code', async () => {
    const t = await setup();
    await t.webhook([{ sender: { id: '555' }, timestamp: 1, referral: { ref: 'not-a-code', source: 'SHORTLINK' } }]);
    await vi.waitFor(() => expect(t.sent).toHaveLength(1));
    expect(t.sent[0].text).toContain('หมดอายุ');
    const { ref } = await link(t);
    await t.webhook([{ sender: { id: '666' }, timestamp: 1, referral: { ref, source: 'SHORTLINK' } }]);
    await vi.waitFor(() => expect(t.sent.filter((m) => m.recipient === '666')).toHaveLength(1));
    expect(t.sent.find((m) => m.recipient === '666')!.text).toContain('หมดอายุ');

    const t2 = await setup();
    const now = Date.now();
    const { text } = await t2.settings('connect');
    const late = new URL(JSON.parse(text).url).searchParams.get('ref');
    vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60 * 1000);
    await t2.webhook([{ sender: { id: '555' }, timestamp: 1, referral: { ref: late, source: 'SHORTLINK' } }]);
    await vi.waitFor(() => expect(t2.sent).toHaveLength(1));
    expect(await readdir(t2.storageDir)).not.toContain(`${workspace}.${Buffer.from('u1').toString('hex')}.facebook.json`);
  });

  it('asks an unlinked person to link first and does not call the AI', async () => {
    const t = await setup();
    await t.webhook([t.text('555', 'hi')]);
    await vi.waitFor(() => expect(t.sent).toHaveLength(1));
    expect(t.sent[0].text).toContain('เชื่อม');
    expect(t.aiBodies).toHaveLength(0);
  });

  it('ignores echoes of the page’s own messages', async () => {
    const t = await setup();
    await link(t);
    const before = t.sent.length;
    await t.webhook([{ sender: { id: '999' }, recipient: { id: '555' }, timestamp: 1, message: { mid: 'e', text: 'คำตอบ', is_echo: true, app_id: 1 } }]);
    await new Promise((r) => setTimeout(r, 30));
    expect(t.sent.length).toBe(before);
    expect(t.aiBodies).toHaveLength(0);
  });

  it('sends a long answer in order, in pieces of at most 2000 characters', async () => {
    const answer = Array.from({ length: 90 }, (_, i) => `บรรทัดที่ ${i} ${'ก'.repeat(40)}`).join('\n');
    const t = await setup({ aiAnswer: answer });
    await link(t);
    const before = t.sent.length;
    await t.webhook([t.text('555', 'สรุปทั้งหมด')]);
    await vi.waitFor(() => expect(t.sent.slice(before).map((m) => m.text).join('\n')).toBe(answer));
    const pieces = t.sent.slice(before);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((m) => m.text.length <= 2000)).toBe(true);
  });

  it('sets the Get Started button and never puts the page token in a URL or a browser response', async () => {
    const t = await setup();
    const { text } = await t.settings('connect');
    await vi.waitFor(() => expect(t.graph.some((g) => g.url.includes('/me/messenger_profile'))).toBe(true));
    const profile = t.graph.find((g) => g.url.includes('/me/messenger_profile'))!;
    expect(JSON.parse(String(profile.init.body))).toMatchObject({ get_started: { payload: 'GET_STARTED' } });
    expect(t.graph.every((g) => !g.url.includes('page-token-xyz'))).toBe(true);
    expect(t.graph.every((g) => (g.init.headers as Record<string, string>).Authorization === 'Bearer page-token-xyz')).toBe(true);
    expect(text).not.toContain('page-token-xyz');
  });
});

describe('facebookAssistant review fixes', () => {
  it('moves a Messenger account to the newest link instead of silently dropping it (review #3)', async () => {
    const t = await setup();
    await link(t, '555', 'referral', 'u1');
    await link(t, '555', 'referral', 'u2');
    expect(JSON.parse((await t.settings('status', { userId: 'u1' })).text).configured).toBe(false);
    expect(JSON.parse((await t.settings('status', { userId: 'u2' })).text).configured).toBe(true);
    const files = (await readdir(t.storageDir)).filter((f) => f.endsWith('.facebook.json'));
    expect(files).toEqual([`${workspace}.${Buffer.from('u2').toString('hex')}.facebook.json`]);
  });

  it('signs every Graph call with appsecret_proof, so "Require App Secret" works (review #9)', async () => {
    const t = await setup();
    await link(t);
    const proof = createHmac('sha256', 'app-secret').update('page-token-xyz').digest('hex');
    expect(t.graph.length).toBeGreaterThan(2);
    expect(t.graph.every((g) => new URL(g.url).searchParams.get('appsecret_proof') === proof)).toBe(true);
  });
});

describe('facebookAssistant page id for the m.me link', () => {
  it('uses FACEBOOK_PAGE_ID without asking Graph (a Messenger token cannot read the page)', async () => {
    const t = await setup({ pageReadDenied: true, envOverride: { FACEBOOK_PAGE_ID: '61550000000001' } });
    const { status, text } = await t.settings('connect');
    expect(status).toBe(200);
    expect(JSON.parse(text).url.startsWith('https://m.me/61550000000001?ref=')).toBe(true);
    expect(t.graph.some((g) => g.url.includes('/me?fields='))).toBe(false);
  });

  it('learns the page id from an incoming webhook event', async () => {
    const t = await setup({ pageReadDenied: true });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await t.webhook([t.text('555', 'hi')]);
    await vi.waitFor(() => expect(t.sent).toHaveLength(1));
    expect(JSON.parse((await t.settings('connect')).text).url.startsWith('https://m.me/999?ref=')).toBe(true);
  });

  it('says FACEBOOK_PAGE_ID is needed when the page cannot be found', async () => {
    const t = await setup({ pageReadDenied: true });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { status, text } = await t.settings('connect');
    expect(status).toBe(502);
    expect(JSON.parse(text)).toEqual({ error: 'page_unknown' });
  });
});

describe('facebookAssistant logging', () => {
  it('logs the kinds of events Meta sends, without text or sender ids', async () => {
    const t = await setup();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await t.webhook([t.text('555', 'ความลับ'), { sender: { id: '555' }, timestamp: 1, referral: { ref: 'x', source: 'SHORTLINK' } }]);
    await vi.waitFor(() => expect(info).toHaveBeenCalled());
    const line = info.mock.calls.map((c) => c.join(' ')).join(' | ');
    expect(line).toContain('Facebook webhook: message, referral');
    expect(line).not.toContain('ความลับ');
    expect(line).not.toContain('555');
  });
});

describe('facebookAssistant verification log', () => {
  it('logs whether Meta verified the webhook, without the token', async () => {
    const t = await setup();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await t.call('/api/facebook/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=1');
    await t.call('/api/facebook/webhook?hub.mode=subscribe&hub.verify_token=wrong-one&hub.challenge=1');
    expect(info.mock.calls.join(' ')).toContain('Facebook webhook verified by Meta');
    expect(warn.mock.calls.join(' ')).toContain('does not match FACEBOOK_VERIFY_TOKEN');
    expect([...info.mock.calls, ...warn.mock.calls].join(' ')).not.toMatch(/verify-me|wrong-one/);
  });
});

describe('facebookAssistant typed link code', () => {
  it('links when the person types the short code from the settings page, in any case and with spaces', async () => {
    const t = await setup();
    const { code } = JSON.parse((await t.settings('connect')).text);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    await t.webhook([t.text('777', ` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)} `)]);
    await vi.waitFor(() => expect(t.sent).toContainEqual({ recipient: '777', text: expect.stringContaining('เชื่อมบัญชี TaskFlow แล้ว') }));
    expect(JSON.parse((await t.settings('status')).text)).toMatchObject({ configured: true, pending: false });
    expect(t.aiBodies).toHaveLength(0);
  });

  it('uses a code once: the m.me ref of the same link no longer works after the typed code', async () => {
    const t = await setup();
    const { code, url } = JSON.parse((await t.settings('connect')).text);
    await t.webhook([t.text('777', code)]);
    await vi.waitFor(() => expect(t.sent.some((m) => m.recipient === '777')).toBe(true));
    const ref = new URL(url).searchParams.get('ref');
    await t.webhook([{ sender: { id: '888' }, recipient: { id: '999' }, timestamp: 1, referral: { ref, source: 'SHORTLINK', type: 'OPEN_THREAD' } }]);
    await vi.waitFor(() => expect(t.sent).toContainEqual({ recipient: '888', text: expect.stringContaining('หมดอายุหรือใช้ไม่ได้') }));
  });

  it('treats a six-letter word that is not a pending code as a question, and tells unlinked people about the code', async () => {
    const t = await setup();
    await t.webhook([t.text('777', 'HELLO2')]);
    await vi.waitFor(() => expect(t.sent).toContainEqual({ recipient: '777', text: expect.stringContaining('รหัสเชื่อมต่อ') }));
  });
});

describe('facebookAssistant settings', () => {
  it('sends a test message to the linked Messenger account', async () => {
    const t = await setup();
    expect(JSON.parse((await t.settings('test')).text)).toEqual({ result: 'not_linked' });
    await link(t);
    const before = t.sent.length;
    expect(JSON.parse((await t.settings('test')).text)).toEqual({ result: 'accepted' });
    expect(t.sent.slice(before)).toEqual([{ recipient: '555', text: expect.stringContaining('ข้อความทดสอบจาก TaskFlow') }]);
  });

  it('reports a test message that Messenger refused', async () => {
    const t = await setup();
    await link(t);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = globalThis.fetch as ReturnType<typeof vi.fn>;
    const original = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url: string, init?: RequestInit) => (url.includes('/me/messages')
      ? new Response(JSON.stringify({ error: { message: 'outside the allowed window' } }), { status: 400 })
      : original(url, init)));
    expect(JSON.parse((await t.settings('test')).text)).toEqual({ result: 'failed' });
  });

  it('clears a link, after which messages get the link prompt again', async () => {
    const t = await setup();
    await link(t);
    expect(JSON.parse((await t.settings('clear')).text).configured).toBe(false);
    const before = t.sent.length;
    await t.webhook([t.text('555', 'hi')]);
    await vi.waitFor(() => expect(t.sent.length).toBe(before + 1));
    expect(t.aiBodies).toHaveLength(0);
  });

  it('refuses settings requests that are not local', async () => {
    const t = await setup();
    expect((await t.settings('status', { address: '8.8.8.8' })).status).toBe(403);
  });

  it('reports the bot as not configured without a page token', async () => {
    const t = await setup({ envOverride: { FACEBOOK_PAGE_ACCESS_TOKEN: '' } });
    expect(JSON.parse((await t.settings('status')).text)).toMatchObject({ configured: false, botConfigured: false });
    expect((await t.settings('connect')).status).toBe(503);
  });

  it('passes other requests on', async () => {
    const t = await setup();
    expect((await t.call('/api/other')).next).toHaveBeenCalled();
  });
});
