/** Controlled original /correct API for browser acceptance; never contacts a provider. */
import { createServer } from 'node:http';
let count = 0;
const server = createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*'); response.setHeader('Access-Control-Allow-Headers', 'Content-Type'); response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
  if (request.url === '/state') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ count })); return; }
  if (request.method !== 'POST' || request.url !== '/correct') { response.writeHead(404); response.end(); return; }
  let input = ''; request.on('data', part => { input += String(part); }); request.on('end', () => {
    let body; try { body = JSON.parse(input); if (!Array.isArray(body.texts)) throw new Error('missing texts'); } catch { response.writeHead(400); response.end(); return; }
    count++;
    setTimeout(() => {
      if (response.destroyed) return;
      response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ corrections: body.texts.map((source, index) => ({ index, source, target: source.replace('附进', '附近'), errors: source.includes('附进') ? [['附进', '附近', source.indexOf('附进'), 0.95]] : [] })) }));
    }, 600);
  });
});
server.listen(9014, '127.0.0.1', () => process.stdout.write('Typo acceptance API at http://127.0.0.1:9014\n'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.closeAllConnections(); server.close(); });
