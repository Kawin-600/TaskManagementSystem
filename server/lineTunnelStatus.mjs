import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const file = '/status/LINE-URL.txt';
const writeStatus = (value) => writeFileSync(file, value, 'utf8');
writeStatus('LINE tunnel is starting. Please wait and reopen this file.\n');
const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', 'http://line-callback:4178']);
let buffer = '';
function onData(chunk) {
  const value = chunk.toString();
  process.stdout.write(value);
  buffer = (buffer + value).slice(-8192);
  const matches = [...buffer.matchAll(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g)];
  if (matches.length) {
    const callback = `${matches.at(-1)[0]}/api/task-notifications/line/callback`;
    writeStatus(`LINE Callback URL:\n${callback}\n\nRegister this URL in LINE Developers Console and set LINE_LOGIN_CALLBACK_URL in .env.local to the same URL. Recreate the app container to load the change.\n`);
  }
}
tunnel.stdout.on('data', onData);
tunnel.stderr.on('data', onData);
tunnel.on('error', () => { writeStatus('LINE tunnel failed to start. Check docker compose logs line-tunnel.\n'); process.exitCode = 1; });
tunnel.on('exit', (code) => {
  writeStatus('LINE tunnel stopped. Start Docker and check this file again.\n');
  process.exitCode = code || 1;
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => tunnel.kill(signal));
