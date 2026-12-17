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

import { execSync } from 'node:child_process';
import { readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

// Traverse the installed tree, not ranges from a new install. Include peers and optional dependencies.
const reachable = (root, inlined = new Map()) => {
  const visited = new Set([root]);
  for (const node of visited) {
    for (const edge of node.edgesOut.values()) {
      if (edge.to && !edge.dev && !inlined.get(node)?.has(edge.name)) visited.add(edge.to);
    }
  }
  return visited;
};

export const bundleCorePlugins = async (stage) => {
  if (process.env.SF_SKIP_PLUGIN_BUNDLING === '1') return false;
  const cli = await readJson(join(stage, 'package.json'));
  const plugins = await Promise.all(
    cli.oclif.plugins.map(async (name) => {
      const dir = join(stage, 'node_modules', name);
      return { name, dir, pjson: await readJson(join(dir, 'package.json')) };
    })
  );
  const recipes = plugins.filter(({ pjson }) => pjson.scripts?.['bundle:sf']);
  if (!recipes.length) return false;

  const require = createRequire(import.meta.url);
  const esbuild = require.resolve('esbuild');
  const Arborist = require('@npmcli/arborist');
  // Arborist treats a stage reached through a symlink (e.g. /var on macOS) as a link with no dependency edges.
  const tree = await new Arborist({ path: await realpath(stage) }).loadActual({ forceActual: true });
  const inlined = new Map();
  for (const { name, dir, pjson } of recipes) {
    console.log(`Bundling ${name}@${pjson.version}`);
    try {
      const stdout = execSync('npm run --silent bundle:sf', {
        cwd: dir,
        env: { ...process.env, SF_ESBUILD_PATH: esbuild },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const { inlinedDependencies } = JSON.parse(stdout);
      if (!Array.isArray(inlinedDependencies)) throw new Error('Expected an inlinedDependencies array');
      const dependencies = new Set(inlinedDependencies);
      for (const dep of dependencies) {
        if (
          typeof dep !== 'string' ||
          !(Object.hasOwn(pjson.dependencies ?? {}, dep) || Object.hasOwn(pjson.optionalDependencies ?? {}, dep)) ||
          Object.hasOwn(pjson.peerDependencies ?? {}, dep)
        ) {
          throw new Error(`Not a removable direct runtime dependency: ${JSON.stringify(dep)}`);
        }
        delete pjson.dependencies?.[dep];
        delete pjson.optionalDependencies?.[dep];
      }
      const bundled = pjson.bundleDependencies ?? pjson.bundledDependencies;
      if (Array.isArray(bundled)) {
        const key = pjson.bundleDependencies ? 'bundleDependencies' : 'bundledDependencies';
        pjson[key] = bundled.filter((dep) => !dependencies.has(dep));
      }
      inlined.set(tree.children.get(name), dependencies);
      await writeFile(join(dir, 'package.json'), `${JSON.stringify(pjson, null, 2)}\n`);
    } catch (cause) {
      throw new Error(`Failed to bundle ${name}@${pjson.version}`, { cause });
    }
  }

  // Delete only nodes that became unreachable because of these recipes. Keep physical parents of live nodes too.
  const retained = reachable(tree, inlined);
  for (const node of retained) {
    if (node.parent) retained.add(node.parent);
  }
  const pruned = [...reachable(tree)].filter((node) => !retained.has(node));
  await Promise.all(
    pruned.filter((node) => retained.has(node.parent)).map((node) => rm(node.path, { force: true, recursive: true }))
  );
  console.log(`Pruned ${pruned.length} packages after bundling`);
  return true;
};

if (import.meta.main) await bundleCorePlugins(process.cwd());
