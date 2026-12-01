// Expose only the LINE OAuth callback and signed LINE webhook through the tunnel.
import http from 'node:http';

const callback = '/api/task-notifications/line/callback';
const upstreamHost = process.env.LINE_PROXY_UPSTREAM_HOST || 'localhost';
const upstreamPort = Number(process.env.LINE_PROXY_UPSTREAM_PORT || 5173);
const listenHost = process.env.LINE_PROXY_LISTEN_HOST || '127.0.0.1';
const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const isCallback = req.method === 'GET' && url.pathname === callback;
  const isWebhook = req.method === 'POST' && url.pathname === '/api/line/webhook';
  if (!isCallback && !isWebhook) {
    res.writeHead(404, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const upstream = http.request({ hostname: upstreamHost, port: upstreamPort, path: url.pathname + url.search,
    method: req.method, headers: { ...req.headers, host: `localhost:${upstreamPort}` } }, (response) => {
    res.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('TaskFlow is unavailable.'); });
  req.pipe(upstream);
});
server.listen(4178, listenHost, () => console.log(`LINE callback proxy listening on ${listenHost}:4178`));
