/** Controlled loopback API for the browser-only translation acceptance fixture. */
import { createServer } from 'node:http';
const requests = [];
const server = createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
  if (request.url === '/state') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ count: requests.length })); return; }
  if (request.method !== 'POST' || request.url !== '/v1/chat/completions') { response.writeHead(404); response.end(); return; }
  let input = '';
  request.on('data', part => { input += part; });
  request.on('end', () => {
    try { const body = JSON.parse(input); if (!Array.isArray(body.messages)) throw new Error('messages missing'); requests.push(body); }
    catch { response.writeHead(400); response.end('invalid fixture request'); return; }
    response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    response.write('data: {"choices":[{"delta":{"reasoning_content":"fixture-only"}}]}\r\n\r\n');
    setTimeout(() => {
      if (response.destroyed) return;
      response.write('data: {"choices":[{"delta":{"content":"Hello 🌙"}}]}\r\n\r\n');
      // Last event intentionally has no newline or DONE marker.
      response.end('data: {"choices":[{"delta":{"content":"\\nNext paragraph."}}]}');
    }, 600);
  });
});
server.listen(9013, '127.0.0.1', () => process.stdout.write('Translation acceptance API at http://127.0.0.1:9013\n'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.closeAllConnections(); server.close(); });
