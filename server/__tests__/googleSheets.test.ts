// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import { SheetAccessError, createGoogleSheets, googleSheetsFromEnv, spreadsheetIdFromUrl } from '../googleSheets';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const EMAIL = 'bot@proj.iam.gserviceaccount.com';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const CREDS = JSON.stringify({
  client_email: EMAIL,
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
});
const HEADER = ['ประเภท', 'Module', 'Task'];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Call = { url: string; init?: RequestInit };

function fakeFetch(opts: { metaStatus?: number } = {}) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === TOKEN_URL) return json({ access_token: 'tok', expires_in: 3600 });
    if (url.includes('fields=')) {
      if (opts.metaStatus) return json({ error: { message: 'nope' } }, opts.metaStatus);
      return json({
        sheets: [
          { properties: { sheetId: 11, title: 'Notes' }, merges: [] },
          {
            properties: { sheetId: 22, title: "Team's Tasks" },
            merges: [{ sheetId: 22, startRowIndex: 0, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 1 }],
          },
        ],
      });
    }
    if (url.includes('values:batchGet')) {
      return json({ valueRanges: [{ values: [['x', 'y']] }, { values: [HEADER] }] });
    }
    if (url.includes('/values/')) return json({ values: [HEADER, ['a', 'b', 'c']] });
    if (url.endsWith(':batchUpdate')) return json({});
    return json({}, 500);
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

describe('createGoogleSheets', () => {
  it('returns null without credentials', () => {
    expect(createGoogleSheets(undefined)).toBeNull();
    expect(createGoogleSheets('not json')).toBeNull();
  });

  it('signs a JWT and caches the token', async () => {
    const { fn, calls } = fakeFetch();
    const sheets = createGoogleSheets(CREDS, { fetch: fn, now: () => 1_000_000 })!;
    expect(sheets.clientEmail).toBe(EMAIL);
    await sheets.readTaskSheet('S1');
    await sheets.readTaskSheet('S1');
    const tokenCalls = calls.filter((c) => c.url === TOKEN_URL);
    expect(tokenCalls).toHaveLength(1);
    const body = new URLSearchParams(String(tokenCalls[0].init?.body));
    expect(body.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [h, p, s] = body.get('assertion')!.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, 'base64url'));
    expect(ok).toBe(true);
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    expect(payload.iss).toBe(EMAIL);
    expect(payload.scope).toBe(SCOPE);
    expect(payload.aud).toBe(TOKEN_URL);
    expect(payload.exp - payload.iat).toBe(3600);
    const api = calls.find((c) => c.url.includes('fields='))!;
    expect((api.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('refreshes the token 60 s before expiry', async () => {
    const { fn, calls } = fakeFetch();
    let now = 1_000_000;
    const sheets = createGoogleSheets(CREDS, { fetch: fn, now: () => now })!;
    await sheets.readTaskSheet('S1');
    now += (3600 - 61) * 1000;
    await sheets.readTaskSheet('S1');
    expect(calls.filter((c) => c.url === TOKEN_URL)).toHaveLength(1);
    now = 1_000_000 + (3600 - 59) * 1000;
    await sheets.readTaskSheet('S1');
    expect(calls.filter((c) => c.url === TOKEN_URL)).toHaveLength(2);
  });

  it('readTaskSheet picks the task worksheet', async () => {
    const { fn, calls } = fakeFetch();
    const sheets = createGoogleSheets(CREDS, { fetch: fn })!;
    const grid = await sheets.readTaskSheet('S1');
    expect(grid).toEqual({
      spreadsheetId: 'S1',
      sheetId: 22,
      title: "Team's Tasks",
      values: [HEADER, ['a', 'b', 'c']],
      merges: [{ sheetId: 22, startRowIndex: 0, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 1 }],
    });
    const valuesCall = calls.find((c) => /\/values\/[^:]/.test(c.url))!;
    expect(valuesCall.url).toContain('valueRenderOption=UNFORMATTED_VALUE');
    expect(valuesCall.url).toContain('dateTimeRenderOption=SERIAL_NUMBER');
    expect(decodeURIComponent(valuesCall.url)).toContain("/values/'Team''s Tasks'!A1:Z?");
  });

  it('batchUpdate posts the requests', async () => {
    const { fn, calls } = fakeFetch();
    const sheets = createGoogleSheets(CREDS, { fetch: fn })!;
    await sheets.batchUpdate('S1', [{ a: 1 }]);
    const c = calls.find((x) => x.url.endsWith('S1:batchUpdate'))!;
    expect(c.init?.method).toBe('POST');
    expect(JSON.parse(String(c.init?.body))).toEqual({ requests: [{ a: 1 }] });
  });

  it.each([403, 404])('maps %i to SheetAccessError without leaking the key', async (status) => {
    const { fn } = fakeFetch({ metaStatus: status });
    const sheets = createGoogleSheets(CREDS, { fetch: fn })!;
    const err = await sheets.readTaskSheet('S1').catch((e) => e);
    expect(err).toBeInstanceOf(SheetAccessError);
    expect(err.status).toBe(status);
    expect(err.spreadsheetId).toBe('S1');
    expect(err.message).not.toContain('private_key');
    expect(err.message).not.toContain('PRIVATE KEY');
  });

  it('throws a generic error for other statuses', async () => {
    const { fn } = fakeFetch({ metaStatus: 500 });
    const sheets = createGoogleSheets(CREDS, { fetch: fn })!;
    await expect(sheets.readTaskSheet('S1')).rejects.toThrow('Google Sheets request failed: 500');
  });
});

describe('spreadsheetIdFromUrl', () => {
  it('extracts the id', () => {
    expect(spreadsheetIdFromUrl('https://docs.google.com/spreadsheets/d/abc_-1/edit')).toBe('abc_-1');
    expect(spreadsheetIdFromUrl('https://example.com/x')).toBeNull();
  });
});

describe('googleSheetsFromEnv', () => {
  it('warns with a fixed message, never the value, when the variable is set but unusable', () => {
    const warn = vi.fn();
    const secret = '{"client_email":"x@y","private_key_typo":"-----BEGIN SECRET-----"}';
    expect(googleSheetsFromEnv(secret, warn)).toBeNull();
    expect(googleSheetsFromEnv('not json', warn)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    for (const [message] of warn.mock.calls) {
      expect(message).toBe('GOOGLE_SERVICE_ACCOUNT_JSON is set but is not a usable service-account key; Google Sheet updates are off.');
    }
  });

  it('is silent when the variable is unset or valid', () => {
    const warn = vi.fn();
    expect(googleSheetsFromEnv(undefined, warn)).toBeNull();
    expect(googleSheetsFromEnv('', warn)).toBeNull();
    expect(googleSheetsFromEnv(CREDS, warn)?.clientEmail).toBe(EMAIL);
    expect(warn).not.toHaveBeenCalled();
  });
});
