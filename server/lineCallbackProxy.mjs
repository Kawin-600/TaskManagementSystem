// Expose only the LINE OAuth callback through the temporary tunnel.
import http from 'node:http';

const callback = '/api/task-notifications/line/callback';
const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (req.method !== 'GET' || url.pathname !== callback) {
    res.writeHead(404, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const upstream = http.request({ hostname: 'localhost', port: 5173, path: url.pathname + url.search,
    method: 'GET', headers: { host: 'localhost:5173' } }, (response) => {
    res.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('Start TaskFlow on localhost:5173.'); });
  upstream.end();
});
server.listen(4178, '127.0.0.1', () => console.log('LINE callback proxy listening on localhost:4178'));
