/** Controlled original OpenAI-compatible protocol; only synthetic names, no external provider. */
import { createServer } from 'node:http';
let count = 0;
const server = createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*'); response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
  if (request.url === '/state') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ count })); return; }
  if (request.method !== 'POST' || request.url !== '/v1/chat/completions') { response.writeHead(404); response.end(); return; }
  let input = ''; request.on('data', part => { input += String(part); }); request.on('end', () => {
    try { const body = JSON.parse(input); if (!Array.isArray(body.messages)) throw new Error('missing messages'); } catch { response.writeHead(400); response.end(); return; }
    count++;
    setTimeout(() => { if (response.destroyed) return; response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ choices: [{ message: { content: 'Synthetic Late Name' } }] })); }, 12000);
  });
});
server.listen(9014, '127.0.0.1', () => process.stdout.write('Lookup acceptance API at http://127.0.0.1:9014\n'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.closeAllConnections(); server.close(); });
