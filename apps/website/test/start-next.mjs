import { spawn } from 'node:child_process';
import { cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const websiteRoot = fileURLToPath(new URL('..', import.meta.url));
const standaloneRoot = path.join(websiteRoot, '.next', 'standalone');

await cp(path.join(websiteRoot, '.next', 'static'), path.join(standaloneRoot, '.next', 'static'), {
  recursive: true,
  force: true,
});
await cp(path.join(websiteRoot, 'public'), path.join(standaloneRoot, 'public'), {
  recursive: true,
  force: true,
});

const server = spawn(process.execPath, ['.next/standalone/server.js'], {
  cwd: websiteRoot,
  env: {
    ...process.env,
    HOSTNAME: '127.0.0.1',
    PORT: '3101',
  },
  stdio: 'inherit',
});

const stop = () => {
  if (!server.killed) server.kill('SIGTERM');
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', (code) => process.exit(code ?? 1));
