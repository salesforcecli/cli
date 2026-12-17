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
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'chai';

const run = (script: string, cwd: string, args: string[] = []): string =>
  execFileSync(process.execPath, [fileURLToPath(new URL(`../scripts/${script}`, import.meta.url)), ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SF_SKIP_PLUGIN_BUNDLING: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

describe('packaged core plugin bundling', () => {
  let stage: string;
  const recipe = {
    'bundle:sf': 'node recipe.cjs',
  };

  const writePackage = async (dir: string, name: string, fields: Record<string, unknown> = {}): Promise<void> => {
    const path = join(stage, dir);
    await mkdir(path, { recursive: true });
    await writeFile(join(path, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...fields }));
  };

  beforeEach(async () => {
    stage = await mkdtemp(join(tmpdir(), 'sf-core-plugin-test-'));
    await writePackage('.', 'sf-fixture', {
      oclif: { plugins: ['@fixture/plugin', '@fixture/consumer'], jitPlugins: { '@fixture/jit': '1.0.0' } },
      dependencies: { '@fixture/plugin': '1.0.0', '@fixture/consumer': '1.0.0', '@fixture/jit': '1.0.0' },
      bundleDependencies: ['@fixture/plugin', '@fixture/consumer', '@fixture/jit'],
    });
    await writePackage('node_modules/@fixture/plugin', '@fixture/plugin', {
      scripts: recipe,
      dependencies: { '@fixture/library': '1.0.0', shared: '2.0.0' },
    });
    await writeFile(
      join(stage, 'node_modules/@fixture/plugin/recipe.cjs'),
      `const fs = require('node:fs');
       require(process.env.SF_ESBUILD_PATH);
       fs.writeFileSync('output.js', 'module.exports = ' + JSON.stringify(require('@fixture/library')));
       console.log(JSON.stringify({ inlinedDependencies: ['@fixture/library', 'shared'] }));`
    );
    await writePackage('node_modules/@fixture/library', '@fixture/library', {
      dependencies: { effect: '1.0.0', shared: '1.0.0' },
    });
    await writeFile(
      join(stage, 'node_modules/@fixture/library/index.js'),
      "module.exports = require('effect') + ' and assets';"
    );
    await writePackage('node_modules/effect', 'effect');
    await writeFile(join(stage, 'node_modules/effect/index.js'), "module.exports = 'bundled effect';");
    await writePackage('node_modules/shared', 'shared');
    await writePackage('node_modules/@fixture/plugin/node_modules/shared', 'shared', { version: '2.0.0' });
    await writePackage('node_modules/@fixture/consumer', '@fixture/consumer', {
      peerDependencies: { shared: '1.0.0' },
    });
    // This script would fail if packages outside oclif.plugins were run.
    await writePackage('node_modules/@fixture/jit', '@fixture/jit', { scripts: recipe });
  });

  afterEach(async () => rm(stage, { recursive: true, force: true }));

  it('runs the installed core recipe and prunes the orphaned closure, not a shared peer', async () => {
    expect(run('bundle-core-plugins.js', stage)).to.contain('Pruned 3 packages');
    expect(await readFile(join(stage, 'node_modules/@fixture/plugin/output.js'), 'utf8')).to.equal(
      'module.exports = "bundled effect and assets"'
    );
    expect(existsSync(join(stage, 'node_modules/@fixture/library'))).to.equal(false);
    expect(existsSync(join(stage, 'node_modules/effect'))).to.equal(false);
    expect(existsSync(join(stage, 'node_modules/@fixture/plugin/node_modules/shared'))).to.equal(false);
    expect(existsSync(join(stage, 'node_modules/shared'))).to.equal(true);
  });

  it('rejects a report naming a dependency the plugin does not declare', async () => {
    await writeFile(
      join(stage, 'node_modules/@fixture/plugin/recipe.cjs'),
      `console.log(JSON.stringify({ inlinedDependencies: ['effect'] }));`
    );
    expect(() => run('bundle-core-plugins.js', stage)).to.throw('Not a removable direct runtime dependency');
    expect(existsSync(join(stage, 'node_modules/effect'))).to.equal(true);
  });

  it('ships the staged files and pruned manifest in an npm install without modifying the input tree', function () {
    this.timeout(15_000);
    const output = join(stage, 'output');
    expect(run('pack-npm.js', stage, [output])).to.contain('Pruned 3 packages');
    const destination = join(stage, 'consumer');
    execSync('npm install --offline --no-audit --no-fund ./output/sf-fixture-1.0.0.tgz --prefix consumer', {
      cwd: stage,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const installed = join(destination, 'node_modules/sf-fixture/node_modules');
    expect(existsSync(join(installed, '@fixture/plugin/output.js'))).to.equal(true);
    expect(existsSync(join(installed, 'effect'))).to.equal(false);
    expect(existsSync(join(stage, 'node_modules/effect'))).to.equal(true);
    expect(existsSync(join(stage, 'node_modules/@fixture/plugin/output.js'))).to.equal(false);
  });
});
