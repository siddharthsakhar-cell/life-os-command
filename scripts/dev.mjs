import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = path.join(rootDir, 'server');
const clientDir = path.join(rootDir, 'client');

const tsxCli = path.join(serverDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const viteCli = path.join(clientDir, 'node_modules', 'vite', 'bin', 'vite.js');

const children = [
  spawn(process.execPath, [tsxCli, 'watch', 'src/index.ts'], {
    cwd: serverDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  }),
  spawn(process.execPath, [viteCli], {
    cwd: clientDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  }),
];

const labels = ['[server]', '[client]'];
children.forEach((child, idx) => {
  child.stdout?.on('data', (chunk) => process.stdout.write(`${labels[idx]} ${chunk}`));
  child.stderr?.on('data', (chunk) => process.stderr.write(`${labels[idx]} ${chunk}`));
  child.on('error', (err) => console.error(`${labels[idx]} spawn error:`, err));
  child.on('exit', (code, signal) => {
    console.log(`${labels[idx]} exited (code=${code}, signal=${signal})`);
    if (code && code !== 0) {
      shutdown('SIGTERM');
      process.exit(code);
    }
  });
});

function shutdown(signal) {
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
  process.exit(0);
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
  process.exit(0);
});
