// npm run demo: starts the planted-bug demo site and lets qa-anything loose on it.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuggySite } from './buggy-site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = createBuggySite({ fixed: process.argv.includes('--fixed') });
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  const child = spawn(process.execPath, [path.join(root, 'bin', 'qa-anything.js'), url, '-o', 'qa-report', '--fail-on', 'critical'], { stdio: 'inherit' });
  child.on('close', (code) => { server.close(); process.exitCode = code; });
});
