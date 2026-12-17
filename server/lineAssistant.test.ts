// @vitest-environment node
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { lineAssistant } from './lineAssistant';

vi.mock('node:fs/promises', () => ({
  readdir: vi.fn(async () => ['12345678-1234-1234-1234-123456789abc.7531.line.json']),
  readFile: vi.fn(async () => JSON.stringify({ userId: `U${'a'.repeat(32)}` })),
}));

beforeEach(() => vi.restoreAllMocks());

it('passes only tasks visible to the linked LINE user to the AI', async () => {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/run')) {
      const request = JSON.parse(String(init.body));
      expect(request.messages[1].content).toContain('visible task');
      expect(request.messages[1].content).not.toContain('private task');
      return { ok: true, json: async () => ({ status:'completed', content: 'ok' }) };
    }
    return { ok: true };
  });
  vi.stubGlobal('fetch', fetchMock);
  const plugin = lineAssistant({ LINE_CHANNEL_SECRET: 'secret', LINE_CHANNEL_ACCESS_TOKEN: 'token', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'key' }, {
    loadWorkspace: async () => ({
      [STORAGE_KEYS.users]: [{ id: 'u1', name: 'User', role: 'staff' }],
      [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'Project', memberIds: ['u1'] }, { id: 'p2', name: 'Other', memberIds: [] }],
      [STORAGE_KEYS.tasks]: [{ id: 't1', title: 'visible task', projectId: 'p1', assigneeId: 'u1', status: 'todo' }, { id: 't2', title: 'private task', projectId: 'p2', assigneeId: 'u1', status: 'todo' }],
    }),
  });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const body = JSON.stringify({ events: [{ type: 'message', message: { type: 'text', text: 'งานของฉัน' }, source: { type: 'user', userId: `U${'a'.repeat(32)}` }, replyToken: 'reply' }] });
  const req = Object.assign(Readable.from([Buffer.from(body)]), { url: '/api/line/webhook', method: 'POST', headers: { 'x-line-signature': createHmac('sha256', 'secret').update(body).digest('base64') } });
  const res = { writeHead: vi.fn(), end: vi.fn() };
  await handler(req, res, vi.fn());
  expect(res.writeHead).toHaveBeenCalledWith(200);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});

it('answers a 1:1 LINE chat through the configured provider', async () => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/run')) {
      urls.push(url);
      expect(JSON.parse(String(init.body))).not.toHaveProperty('thinking');
      return { ok: true, status: 200, json: async () => ({ status:'completed', content: 'ok' }) };
    }
    return { ok: true };
  }));
  const plugin = lineAssistant({ LINE_CHANNEL_SECRET: 'secret', LINE_CHANNEL_ACCESS_TOKEN: 'token', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'g' }, {
    loadWorkspace: async () => ({ [STORAGE_KEYS.users]: [{ id: 'u1', name: 'User', role: 'staff' }], [STORAGE_KEYS.projects]: [], [STORAGE_KEYS.tasks]: [] }),
  });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const body = JSON.stringify({ events: [{ type: 'message', message: { type: 'text', text: 'hi' }, source: { type: 'user', userId: `U${'a'.repeat(32)}` }, replyToken: 'reply' }] });
  const req = Object.assign(Readable.from([Buffer.from(body)]), { url: '/api/line/webhook', method: 'POST', headers: { 'x-line-signature': createHmac('sha256', 'secret').update(body).digest('base64') } });
  await handler(req, { writeHead: vi.fn(), end: vi.fn() }, vi.fn());
  expect(urls).toEqual(['http://127.0.0.1:4000/v1/assistants/bot/run']);
  vi.unstubAllGlobals();
});

it.each(['message','postback'])('replies to a private approval %s with one reply token despite exhausted push quota',async type=>{
  const id='U'+'a'.repeat(32);
  const calls=vi.fn(async (_url:string,_init:RequestInit)=>({ok:true}));
  vi.stubGlobal('fetch',calls);
  let channel!:import('./sheetApprovalInbox').Channel;
  const approvals={
    register:(_:string,c:typeof channel)=>{channel=c},
    handle:async(_platform:string,chat:string,action:string)=>{
      if(action!==(type==='message'?'โครงการรอตรวจ':'ap:pd:list'))return false;
      await channel.send(chat,{text:'ก'.repeat(4100),buttons:[{label:'ดู 1',data:'ap:pd:1'}]});
      return true;
    }
  } as unknown as import('./sheetApprovalInbox').ApprovalInbox;
  const plugin=lineAssistant({LINE_CHANNEL_SECRET:'secret',LINE_CHANNEL_ACCESS_TOKEN:'token'},{approvals});
  let handler:any;
  (plugin.configureServer as Function)({middlewares:{use:(fn:any)=>{handler=fn}}});
  const body=JSON.stringify({events:[{type,source:{type:'user',userId:id},replyToken:'token1',
    message:{type:'text',text:'โครงการรอตรวจ'},postback:{data:'ap:pd:list'}}]});
  const req=Object.assign(Readable.from([Buffer.from(body)]),{url:'/api/line/webhook',method:'POST',headers:{
    'x-line-signature':createHmac('sha256','secret').update(body).digest('base64')}});
  await handler(req,{writeHead:vi.fn(),end:vi.fn()},vi.fn());
  expect(calls).toHaveBeenCalledOnce();
  const [url,init]=calls.mock.calls[0];
  expect(url).toMatch(/message\/reply$/);
  const sent=JSON.parse(String(init.body));
  expect(sent.replyToken).toBe('token1');
  expect(sent.to).toBeUndefined();
  expect(sent.messages).toHaveLength(2);
  expect(sent.messages[1].quickReply.items[0].action.data).toBe('ap:pd:1');
  vi.unstubAllGlobals();
});

it.each(['list','/list'])('sends private %s pages in one LINE reply without push',async text=>{
  const calls=vi.fn(async (_url:string,_init:RequestInit)=>new Response('{"sentMessages":[]}'));
  vi.stubGlobal('fetch',calls);
  const checklist=(async (m:Parameters<import('./checklist').Checklist>[0])=>{
    await m.respond!('งานแรก');
    await m.respond!('งานถัดไป');
    return true;
  }) as import('./checklist').Checklist;
  checklist.register=vi.fn();
  const plugin=lineAssistant({LINE_CHANNEL_SECRET:'secret',LINE_CHANNEL_ACCESS_TOKEN:'token'},{checklist});
  let handler:any;
  (plugin.configureServer as Function)({middlewares:{use:(fn:any)=>{handler=fn}}});
  const body=JSON.stringify({events:[{type:'message',source:{type:'user',userId:'U'+'a'.repeat(32)},replyToken:'token1',message:{type:'text',text}}]});
  const req=Object.assign(Readable.from([Buffer.from(body)]),{url:'/api/line/webhook',method:'POST',headers:{
    'x-line-signature':createHmac('sha256','secret').update(body).digest('base64')}});
  await handler(req,{writeHead:vi.fn(),end:vi.fn()},vi.fn());
  expect(calls).toHaveBeenCalledOnce();
  const [url,init]=calls.mock.calls[0];
  expect(url).toMatch(/message\/reply$/);
  expect(JSON.parse(String(init.body))).toEqual({replyToken:'token1',messages:[{type:'text',text:'งานแรก\n\nงานถัดไป'}]});
  vi.unstubAllGlobals();
});
