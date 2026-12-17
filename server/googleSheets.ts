import crypto from 'node:crypto';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets/';
const TIMEOUT_MS = 15000;
const REFRESH_MARGIN_MS = 60_000;
const REQUIRED_HEADERS = ['ประเภท', 'Module', 'Task'];

export type GridRange = { sheetId?: number; startRowIndex: number; endRowIndex: number; startColumnIndex: number; endColumnIndex: number };
export type SheetGrid = { spreadsheetId: string; sheetId: number; title: string; values: unknown[][]; merges: GridRange[] };

export class SheetAccessError extends Error {
  constructor(readonly status: 403 | 404, readonly spreadsheetId: string) {
    super(`Google Sheet ${spreadsheetId} is not accessible (${status})`);
    this.name = 'SheetAccessError';
  }
}

export interface GoogleSheets {
  readonly clientEmail: string;
  taskTemplate?(grid:SheetGrid):Promise<import('./projectRows').Template>;
  /** Reads the first worksheet whose row 1 has ประเภท, Module and Task. */
  readTaskSheet(spreadsheetId: string): Promise<SheetGrid>;
  batchUpdate(spreadsheetId: string, requests: object[]): Promise<void>;
}

export function spreadsheetIdFromUrl(url: string): string | null {
  return /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(url)?.[1] ?? null;
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/** createGoogleSheets for server start-up: a set but unusable key gets a fixed warning that never includes the value. */
export function googleSheetsFromEnv(value: string | undefined, warn: (message: string) => void = console.warn): GoogleSheets | null {
  const sheets = createGoogleSheets(value);
  if (value && !sheets) warn('GOOGLE_SERVICE_ACCOUNT_JSON is set but is not a usable service-account key; Google Sheet updates are off.');
  return sheets;
}

export function createGoogleSheets(
  credentialsJson: string | undefined,
  deps: { fetch?: typeof fetch; now?: () => number } = {},
): GoogleSheets | null {
  if (!credentialsJson) return null;
  let clientEmail: string;
  let privateKey: string;
  try {
    const parsed = JSON.parse(credentialsJson);
    if (typeof parsed?.client_email !== 'string' || typeof parsed?.private_key !== 'string') return null;
    clientEmail = parsed.client_email;
    privateKey = parsed.private_key;
  } catch {
    return null;
  }
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;

  let token: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && now() < token.expiresAt - REFRESH_MARGIN_MS) return token.value;
    const iat = Math.floor(now() / 1000);
    const signingInput = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
      JSON.stringify({ iss: clientEmail, scope:SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }),
    )}`;
    let assertion: string;
    try {
      assertion = `${signingInput}.${b64url(crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey))}`;
    } catch {
      throw new Error('Google Sheets credentials could not sign a token');
    }
    const res = await doFetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Google Sheets request failed: ${res.status}`);
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('Google Sheets request failed: no token');
    token = { value: body.access_token, expiresAt: now() + (body.expires_in ?? 3600) * 1000 };
    return token.value;
  }

  async function api<T>(spreadsheetId: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const res = await doFetch(`${API_BASE}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 403 || res.status === 404) throw new SheetAccessError(res.status, spreadsheetId);
    if (!res.ok) throw new Error(`Google Sheets request failed: ${res.status}`);
    return (await res.json()) as T;
  }

  const quote = (title: string) => `'${title.replace(/'/g, "''")}'`;

  return {
    clientEmail,
    async taskTemplate(grid){
      const id=encodeURIComponent(grid.spreadsheetId);
      const last=grid.values.length;
      const range=encodeURIComponent(quote(grid.title)+'!A'+Math.max(2,last-40)+':Z'+last);
      const fields='sheets(data(rowData(values(userEnteredFormat))))';
      type Format=import('./projectRows').Template[number];
      const info=await api<{sheets:{data:{rowData?:{values?:{userEnteredFormat?:Format}[]}[]}[]}[]}>(id,id+'?ranges='+range+'&fields='+fields);
      const rows=info.sheets[0]?.data[0]?.rowData?.reverse()??[];
      return Array.from({length:26},(_,i)=>rows.find(row=>row.values?.[i]?.userEnteredFormat?.textFormat?.fontSize)?.values?.[i].userEnteredFormat??{});
    },
    async readTaskSheet(spreadsheetId) {
      const id = encodeURIComponent(spreadsheetId);
      const meta = await api<{
        sheets?: { properties: { sheetId: number; title: string }; merges?: GridRange[] }[];
      }>(spreadsheetId, `${id}?fields=${encodeURIComponent('sheets(properties(sheetId,title),merges)')}`);
      const sheets = meta.sheets ?? [];
      const headers = await api<{ valueRanges?: { values?: unknown[][] }[] }>(
        spreadsheetId,
        `${id}/values:batchGet?${sheets.map((s) => `ranges=${encodeURIComponent(`${quote(s.properties.title)}!A1:Z1`)}`).join('&')}&valueRenderOption=UNFORMATTED_VALUE`,
      );
      const index = sheets.findIndex((_, i) => {
        const row = (headers.valueRanges?.[i]?.values?.[0] ?? []).map((c) => String(c).trim());
        return REQUIRED_HEADERS.every((h) => row.includes(h));
      });
      if (index < 0) throw new Error('Google Sheets task worksheet not found');
      const { sheetId, title } = sheets[index].properties;
      const data = await api<{ values?: unknown[][] }>(
        spreadsheetId,
        `${id}/values/${encodeURIComponent(`${quote(title)}!A1:Z`)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
      );
      return { spreadsheetId, sheetId, title, values: data.values ?? [], merges: sheets[index].merges ?? [] };
    },
    async batchUpdate(spreadsheetId, requests) {
      await api(spreadsheetId, `${encodeURIComponent(spreadsheetId)}:batchUpdate`, { method: 'POST', body: { requests } });
    },
  };
}
