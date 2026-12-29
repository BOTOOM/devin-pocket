import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const release = JSON.parse(readFileSync(new URL('release.json', import.meta.url)));
const repo = 'BOTOOM/devin-pocket';
const data = {
  event: 'workflow_call',
  repo,
  tag: release.tagName,
  release_name: release.name,
  release_url: release.url,
  release_notes: release.body,
  config_path: '.release-video.yml',
};
const secret = randomBytes(32).toString('hex');
const received = new Set();
const receiver = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/demo') return res.writeHead(404).end();
  if (req.headers['x-webhook-secret'] !== secret) return res.writeHead(401).end();
  let payload;
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const piece of req) {
      body += piece;
      if (body.length > 65536) return res.writeHead(413).end();
    }
    payload = JSON.parse(body);
  } catch {
    return res.writeHead(400).end();
  }
  if (payload?.repo !== repo || payload.tag !== release.tagName) return res.writeHead(422).end();
  const key = `${payload.repo}:${payload.tag}`;
  if (received.has(key)) return res.writeHead(409).end();
  received.add(key);
  res.writeHead(202).end();
});
receiver.listen(0, '127.0.0.1');
await once(receiver, 'listening');
try {
  console.log('POST  /demo  ·  127.0.0.1');
  console.log(`${repo}  ${data.tag}`);
  for (const [headers, status, line] of [
    [{ Authorization: `Bearer ${secret}` }, 401, 'Bearer rechazado'],
    [{ 'X-Webhook-Secret': secret }, 202, 'Evento aceptado'],
    [{ 'X-Webhook-Secret': secret }, 409, 'Duplicado omitido'],
  ]) {
    const reply = await fetch(`http://127.0.0.1:${receiver.address().port}/demo`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    await reply.arrayBuffer();
    assert.equal(reply.status, status);
    console.log(`${reply.status}  ${line}`);
  }
  assert.equal(received.size, 1);
} finally {
  receiver.close();
}
