import { glob, rm } from 'node:fs/promises';
import { join } from 'node:path';

for await (const packageDir of glob([
  'node_modules/effect',
  'node_modules/@effect/*',
  'node_modules/**/node_modules/effect',
  'node_modules/**/node_modules/@effect/*',
])) {
  await Promise.all(['src', 'ai-docs'].map((dir) => rm(join(packageDir, dir), { recursive: true, force: true })));
}
