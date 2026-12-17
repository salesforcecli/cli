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

const unusedBuilds = [
  'xml2js/lib/xml2js.bc.js',
  'csv-parse/dist/umd',
  'csv-parse/dist/iife',
  'csv-stringify/dist/umd',
  'csv-stringify/dist/iife',
  'isomorphic-git/index.umd.min.js',
];

for await (const path of glob(
  unusedBuilds.flatMap((build) => [`node_modules/${build}`, `node_modules/**/node_modules/${build}`])
)) {
  await rm(path, { recursive: true, force: true });
}
