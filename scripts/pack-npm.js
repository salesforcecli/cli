/*
 * Copyright 2026, Salesforce, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { execFileSync, execSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bundleCorePlugins } from './bundle-core-plugins.js';

const pack = (cwd, destination, ignoreScripts = false) => {
  execSync(`npm pack --loglevel=error${ignoreScripts ? ' --ignore-scripts' : ''}`, {
    cwd,
    env: { ...process.env, npm_config_pack_destination: destination },
    stdio: 'inherit',
  });
};

const destination = resolve(process.argv[2] ?? '.');
const tmp = await mkdtemp(join(tmpdir(), 'sf-npm-pack-'));
try {
  // npm pack already selects the aligned bundled dependencies from the build checkout.
  pack(process.cwd(), tmp);
  const [filename] = await readdir(tmp);
  const original = join(tmp, filename);
  execFileSync('tar', ['-xzf', original, '-C', tmp]);
  await mkdir(destination, { recursive: true });
  const stage = join(tmp, 'package');
  if (await bundleCorePlugins(stage)) {
    pack(stage, destination, true);
  } else {
    await copyFile(original, join(destination, filename));
  }
  console.log(join(destination, filename));
} finally {
  await rm(tmp, { force: true, recursive: true });
}
