import type { Connect, Plugin } from 'vite';

const MAX_BYTES = 10 * 1024 * 1024;

class SheetDownloadError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function downloadXlsx(link: URL, google: boolean): Promise<{ data: Buffer; encodedName?: string }> {
  let url = link;
  let response: Response | undefined;
  for (let redirects = 0; redirects < 6; redirects++) {
    response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
    if (response.status < 300 || response.status >= 400) break;
    const location = response.headers.get('location');
    if (!location) throw new Error('redirect');
    url = new URL(location, url);
    const host = url.hostname.toLowerCase();
    const allowed = google ? host === 'docs.google.com' || host.endsWith('.googleusercontent.com') : ['1drv.ms', 'onedrive.live.com', 'api.onedrive.com'].includes(host) || host.endsWith('.1drv.com') || host.endsWith('.sharepoint.com');
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowed) throw new Error('redirect');
  }
  if (!response?.ok) throw new SheetDownloadError(502, `ดึงไฟล์จาก ${google ? 'Google Sheets' : 'OneDrive'} ไม่สำเร็จ (HTTP ${response?.status ?? 'unknown'}) สาเหตุอาจเกี่ยวกับการเชื่อมต่อหรือการยืนยันตัวตน`);
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('text/html') || type.includes('application/json')) throw new SheetDownloadError(502, 'ลิงก์เปิดหน้าเว็บแทนไฟล์ Excel จึงยังนำเข้าไม่ได้');
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new SheetDownloadError(413, 'ไฟล์มีขนาดเกิน 10 MB');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('empty');
  const chunks: Buffer[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel(); throw new SheetDownloadError(413, 'ไฟล์มีขนาดเกิน 10 MB'); }
    chunks.push(Buffer.from(value));
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  return { data: Buffer.concat(chunks), encodedName };
}

/** Downloads a Google Sheets spreadsheet as xlsx (same export URL, redirect allow-list and size cap as the import endpoint). */
export async function downloadSheetXlsx(sheetUrl: string): Promise<ArrayBuffer> {
  const link = new URL(sheetUrl);
  const match = /^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/.exec(link.pathname);
  if (link.protocol !== 'https:' || link.hostname !== 'docs.google.com' || !match) throw new Error('Invalid Google Sheets link');
  const { data } = await downloadXlsx(new URL(`https://docs.google.com/spreadsheets/d/${match[1]}/export?format=xlsx`), true);
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

export function oneDriveImport(): Plugin {
  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/onedrive-import') return next();
    const fail = (status: number, message: string) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: message }));
    };
    const address = req.socket.remoteAddress ?? '';
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
    // Compose binds the app port to localhost, but forwards requests through its bridge.
    const dockerForwarded = process.env.TASKFLOW_DOCKER_LOCAL === '1' &&
      /^(?:::ffff:)?(?:172\.(?:1[6-9]|2\d|3[01])|192\.168|10)\./.test(address);
    const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '');
    const sameOrigin = !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;
    if ((!loopback && !dockerForwarded) || !localHost || !sameOrigin || req.headers['sec-fetch-site'] === 'cross-site') return fail(403, 'อนุญาตเฉพาะการใช้งานบนเครื่องนี้');
    if (req.method !== 'POST') return fail(405, 'วิธีเรียกไม่ถูกต้อง');
    let link: URL;
    let google = false;
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 8192) return fail(413, 'ลิงก์ยาวเกินไป');
      }
      link = new URL(JSON.parse(body).url);
      if (link.protocol !== 'https:' || link.username || link.password || link.port) throw new Error();
      if (link.hostname === 'docs.google.com') {
        const match = /^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/.exec(link.pathname);
        if (!match) throw new Error();
        google = true;
        link = new URL(`https://docs.google.com/spreadsheets/d/${match[1]}/export?format=xlsx`);
      } else if (link.hostname === '1drv.ms') link.searchParams.set('download', '1');
      else throw new Error();
    } catch { return fail(400, 'กรุณาใส่ลิงก์ Google Sheets หรือ OneDrive ที่ถูกต้อง'); }
    try {
      const { data, encodedName } = await downloadXlsx(link, google);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', ...(encodedName ? { 'X-Sheet-Name': encodedName } : {}) });
      res.end(data);
    } catch (error) {
      if (error instanceof SheetDownloadError) return fail(error.status, error.message);
      return fail(502, `เชื่อมต่อ ${google ? 'Google Sheets' : 'OneDrive'} ไม่สำเร็จ กรุณาลองอีกครั้ง`);
    }
  };
  return { name: 'local-onedrive-import', configureServer(server) { server.middlewares.use(middleware); }, configurePreviewServer(server) { server.middlewares.use(middleware); } };
}
