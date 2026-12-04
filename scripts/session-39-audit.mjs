import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
const audit = spawnSync(process.execPath, [resolve(new URL('.', import.meta.url).pathname, 'advertising-audit.mjs')], { stdio: 'inherit' });
if (audit.status !== 0) process.exitCode = audit.status ?? 1;
