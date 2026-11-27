import { spawn } from 'node:child_process';

const server = spawn('node', ['server/index.mjs'], { stdio: 'inherit' });
const client = spawn('npx', ['vite'], { stdio: 'inherit', shell: process.platform === 'win32' });

const shutdown = () => {
  server.kill();
  client.kill();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
