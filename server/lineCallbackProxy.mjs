// Permit only the draft page, compiled assets, session-protected draft API and chat integrations.
// Never add settings or admin paths: the proxy makes every request look local to the app.
import http from 'node:http';

const callback = '/api/task-notifications/line/callback';
const upstreamHost = process.env.LINE_PROXY_UPSTREAM_HOST || 'localhost';
const upstreamPort = Number(process.env.LINE_PROXY_UPSTREAM_PORT || 5173);
const listenHost = process.env.LINE_PROXY_LISTEN_HOST || '127.0.0.1';
const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const isCallback = req.method === 'GET' && url.pathname === callback;
  const isWebhook = (req.method === 'POST' && url.pathname === '/api/line/webhook') ||
    ((req.method === 'POST' || req.method === 'GET') && url.pathname === '/api/facebook/webhook');
  const draft = (req.method==='GET' && (url.pathname==='/drafts'||/^\/assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(url.pathname))) ||
    (req.method==='POST' && url.pathname==='/api/draft-editor');
  if (!isCallback && !isWebhook && !draft) {
    res.writeHead(404, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const upstream = http.request({ hostname: upstreamHost, port: upstreamPort, path: draft ? url.pathname : url.pathname + url.search,
    method: req.method, headers: { ...req.headers, host: `localhost:${upstreamPort}` } }, (response) => {
    if(draft){
      response.headers['referrer-policy']='no-referrer';
      response.headers['x-frame-options']='DENY';
      response.headers['cache-control']='no-store';
    }
    res.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('TaskFlow is unavailable.'); });
  req.pipe(upstream);
});
server.listen(4178, listenHost, () => console.log(`LINE callback proxy listening on ${listenHost}:4178`));
