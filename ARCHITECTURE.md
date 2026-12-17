# Salesforce CLI Architecture

## Plugin Architecture

The Salesforce CLI is built using [oclif](https://oclif.io/), which is an open source CLI framework owned and maintained by Salesforce. The primary benefit of using oclif is that it allows us to develop CLI plugins for specific feature areas. Some plugins are bundled with every CLI installation, while others can be installed if and when a user chooses.

This architecture allows us to empower internal teams and external contributors (aka plugin providers) to own and maintain their CLI commands, without having to create an entirely new CLI. It also allows plugin providers to keep their changes isolated from other plugins and it allows customers to preview features and fixes by manually installing a plugin before it's shipped in the CLI.

We write most of our business logic inside of NPM libraries that plugins can consume. This allows the commands in a plugin to be a light wrapper around the library and also enables other consumers to use the exact same functionality - for example, both [@salesforce/plugin-deploy-retrieve](https://github.com/salesforcecli/plugin-deploy-retrieve) and the [Salesforce Extension pack for VsCode](https://developer.salesforce.com/tools/vscode) use the [source-deploy-retrieve](https://github.com/forcedotcom/source-deploy-retrieve/) library to interact with Salesforce metadata.

![sf plugins and dependencies](images/sf-plugins-and-deps.jpg 'Salesforce CLI Plugins and Dependencies')

### Opt in to bundling during CLI packaging

A core plugin opts in by publishing a `scripts.bundle:sf` entry and its recipe in its npm package. `sf` discovers recipes from installed packages in `oclif.plugins`, not from plugin repositories or from the JIT, user, or development plugin lists. The plugin's own npm package remains runnable without bundling.

For example, `@salesforce/plugin-templates` can publish `"bundle:sf": "node ./scripts/bundle-sf.mjs"` and include `/scripts/bundle-sf.mjs` in `files`. Its recipe can inline `@salesforce/templates` and Effect, but must still ship the generator assets at the paths used at runtime. Keep externally loaded packages as runtime dependencies. Preserve license notices, command paths, hooks, exports, and messages.

The CLI runs `npm run --silent bundle:sf` from the installed plugin in the staging tree and passes `SF_ESBUILD_PATH`, the absolute path to its build-time esbuild module. The recipe updates the staged plugin's files and writes only `{"inlinedDependencies":["@salesforce/templates"]}` (or an empty list) to stdout. Send logs to stderr. Report only direct runtime dependencies fully replaced by the output; leave package manifests and `node_modules` to the CLI. The CLI drops those dependency declarations from the staged manifest and only prunes installed packages that no remaining runtime dependency uses. The recipe doesn't need a compiler or development dependencies from the plugin.

For standalone builds, this runs in `pretarball` after oclif installs the production tree from `yarn.lock` and `sf-release` removes non-runtime files. This order preserves generated-project assets like `.d.ts` files when a recipe copies them from `@salesforce/templates` into the plugin. For npm builds, `yarn pack:npm <directory>` uses the aligned tree already included by `npm pack`, stages it separately, and writes the final `.tgz` to `<directory>`. Neither path rewrites the checkout's installed plugin.

Use the `.tgz` from `pack:npm` to test npm installs. The npm release workflow publishes that same artifact. Packaging runs without npm publishing credentials; only the publish job has access to the GitHub OIDC token for npm trusted publishing.

#### Compare and test packaged plugins

Use the exact same pinned plugin versions, CLI commit, lockfile, OS/architecture, Node, and packaging commands for both builds. Set `SF_SKIP_PLUGIN_BUNDLING=1` only for the baseline. Compare compressed bytes for each artifact format and unpacked file bytes; check that the inlined packages are absent only when no other package uses them. For npm, install the local `.tgz` into a clean prefix. For standalone, extract the tarball and run its own `bin/sf`.

In the matching plugin checkout, set `TESTKIT_EXECUTABLE_PATH` to the packaged `sf` and put its directory first on `PATH` for tests that invoke `sf` directly. Set `SF_REDIRECTED=1` so the standalone launcher doesn't redirect to an existing updated CLI. Verify `sf plugins --core` shows the expected version before running `yarn test:nuts` against each artifact. Don't link or install the plugin into those CLIs. Record artifact sizes, NUT counts, and any skipped cases.

## Typical Salesforce Plugin

Plugins are npm packages written in Typescript and are hosted in the public npm registry. These are the dependencies that are typical amongst all Salesforce plugins:

### Salesforce plugins

- [plugin-deploy-retrieve](https://github.com/salesforcecli/plugin-deploy-retrieve)
- [plugin-generate](https://github.com/salesforcecli/plugin-generate)
- [plugin-login](https://github.com/salesforcecli/plugin-login)
- [plugin-settings](https://github.com/salesforcecli/plugin-settings)
- [plugin-telemetry](https://github.com/salesforcecli/plugin-telemetry)
- [plugin-info](https://github.com/salesforcecli/plugin-info)
- [plugin-sobject](https://github.com/salesforcecli/plugin-sobject)

### oclif plugins

- [plugin-autocomplete](https://github.com/oclif/plugin-autocomplete)
- [plugin-commands](https://github.com/oclif/plugin-commands)
- [plugin-help](https://github.com/oclif/plugin-help)
- [plugin-not-found](https://github.com/oclif/plugin-not-found)
- [plugin-plugins](https://github.com/oclif/plugin-plugins)
- [plugin-update](https://github.com/oclif/plugin-update)
- [plugin-warn-if-update-available](https://github.com/oclif/plugin-warn-if-update-available)
- [plugin-which](https://github.com/oclif/plugin-which)
- [plugin-version](https://github.com/oclif/plugin-version)

### dependencies

- [@oclif/core](https://github.com/oclif/core)
- [@salesforce/kit](https://github.com/forcedotcom/kit)
- [@salesforce/core](https://github.com/forcedotcom/sfdx-core/tree/v3)
- [@salesforce/ts-types](https://github.com/forcedotcom/ts-types)
- [@salesforce/sf-plugins-core](https://github.com/salesforcecli/sf-plugins-core)
- [@salesforce/source-deploy-retrieve](https://github.com/forcedotcom/source-deploy-retrieve)
- [@salesforce/source-tracking](https://github.com/forcedotcom/source-tracking)

### dev dependencies

- [@salesforce/cli-plugins-testkit](https://github.com/salesforcecli/cli-plugins-testkit)
- [@salesforce/dev-config](https://github.com/forcedotcom/dev-config)
- [@salesforce/dev-scripts](https://github.com/forcedotcom/dev-scripts)
- [@salesforce/prettier-config](https://github.com/forcedotcom/prettier-config)
- [@salesforce/ts-sinon](https://github.com/forcedotcom/ts-sinon)
- [eslint-config-salesforce](https://github.com/forcedotcom/eslint-config-salesforce)
- [eslint-config-salesforce-license](https://github.com/forcedotcom/eslint-config-salesforce-license)
- [eslint-config-salesforce-typescript](https://github.com/forcedotcom/eslint-config-salesforce-typescript)

![sf typical plugin](images/sf-typical-plugin.jpg 'Salesforce CLI Typical Plugin')

## Command Execution

Below is a diagram that outlines at a high level the process that occurs every time a user executes a CLI command.

![command execution flow](images/command-execution-flow.jpg 'Command Execution Flow')
