#!/usr/bin/env node
/** Demo web (port 3200) on the production build, talking to the demo API (vantor_demo, port 4100). */
import { spawn } from 'node:child_process';

const env = { ...process.env, API_ORIGIN: process.env.DEMO_API_ORIGIN ?? 'http://localhost:4100' };
const child = spawn('pnpm', ['exec', 'next', 'start', '--port', process.env.DEMO_WEB_PORT ?? '3200'], { stdio: 'inherit', env, shell: process.platform === 'win32', cwd: import.meta.dirname });
child.on('exit', (code) => process.exit(code ?? 1));
