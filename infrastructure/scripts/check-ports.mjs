import { createServer } from 'node:net';
import { loadEnvFile } from 'node:process';

try { loadEnvFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const ports = [3400, Number(process.env.API_PORT || 3401), 3402, 3403, 3404];
if (new Set(ports).size !== ports.length) throw new Error('API_PORT overlaps with a frontend port.');
for (const port of ports) {
  await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', (error) => reject(new Error('Cannot bind to 127.0.0.1:' + port, { cause: error })));
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}
