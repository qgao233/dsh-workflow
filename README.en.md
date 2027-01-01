<div align="center">

<img src="./docs/images/banner.png" alt="DSH Workflow — Visual workflows for DeepSeek Harness" width="100%">

[English](./README.en.md) · [简体中文](./README.md)

### A visual, executable node-based workflow canvas for DeepSeek Harness

Compose triggers, sub-agents, ESM JS scripts, conditional branches, loops, schedules, and listens with drag-and-drop nodes; workflow definitions, instances, automations, and run history all live in one panel.

[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](./LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178c6.svg)
![React Flow](https://img.shields.io/badge/React%20Flow-12-7c3aed.svg)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

</div>

![Node palette and workflow canvas](./docs/images/node-palette.png)

<p align="center"><sub>Open the node palette on the workflow canvas and add nodes by dragging or clicking</sub></p>

## Overview

DSH Workflow is a visual workflow plugin for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness). It turns sub-agent calls, ESM JS scripts, conditions, loops, and scheduled or listened triggers into an executable flow diagram, and surrounds it with workflow definitions, instances, automations, and run history.

Once installed, DSH shows a **DSH Workflow** entry in the sidebar; clicking it opens the plugin panel in the middle column.

## Panel layout

| Module | Purpose |
| --- | --- |
| **Workflows** | Workflow definitions: a list plus the canvas designer for editing node graphs and saving, importing, exporting them |
| **Instances** | Instances created from definitions: create, run / reset / stop / delete, import / export, states and events |
| **Automations** | Schedule and listen nodes across all instances, seen node by node, with filters and batch run / stop |
| **Runs** | Per-run results and node details, with archiving, filters, and canvas replay |
| **Presets** | Reserved entry; preset and template library management arrives in a later stage |

The top bar hosts the global workspace selector and the usage guide entry; the guide documents the execution model, node fields, connection rules, and complete examples as currently implemented.

## Workflows (definitions)

- **List**: search (name / ID / description), source filter (all / user / built-in), pagination, multi-select batch delete; every row shows source, node and edge counts, and creation / update time; clicking a row opens the right-hand preview (↑ / ↓ to move), with actions to enter the canvas, rename, copy, and delete.
- **Canvas**: click **Add Node** to open the node palette (grouped into triggers / processing / logic / notes) and drag nodes or connect handles; fields are edited inline on the node card, and selecting a node shows a read-only summary on the right; the toolbar offers New, Save, Save As, Import, Export, expand / collapse all node content, Trial Run, Create Instance, plus fullscreen and fit-view controls for the canvas.
- **Built-in examples**: `examples/*.json` ship with the package, are marked as built-in examples and are read-only — editing one and pressing Save stores a new user workflow through Save As instead of touching the packed file.

### Node types

| Node | Purpose |
| --- | --- |
| **Trigger** | Starts the workflow and passes its content downstream. |
| **Schedule** | Runs the complete workflow on a cron expression. |
| **Listen** | Keeps an ESM JS process resident (host Node runtime); one stdout line fires one run. |
| **Agent** | Calls a DSH sub-agent using the inherited model or a selected model route. |
| **Chat** | Workbench node bound to workspace sessions, with multiple conversations, a node-level blueprint and stage catalog. |
| **Review** | Quality gate: agent pre-review + human confirmation; pass goes downstream, revise injects feedback into the upstream chat node. |
| **Code** (script) | Runs ESM JS on the host Node runtime, reads upstream input (`DSH_INPUT`) and returns stdout. |
| **If** | Routes the workflow to `true` or `false` based on a truthy condition. |
| **Switch** | Matches a value against cases and falls back to `default`. |
| **Loop** | Iterates over an array or repeats N times, optionally collecting each result. |
| **While** | Repeats while a condition remains true, guarded by `maxIters`. |
| **Output** | Renders the upstream value using a `{{result}}` template. |
| **Note** | Adds a canvas annotation and is not executed. |

### Node summary

Select a node and the right-hand panel shows its read-only summary: type, status, language (ESM JS), code, timeout and failure policy; fields are edited inline on the node card.

![Node summary panel](./docs/images/node-inspector.png)

### Script node (ESM JS)

Script nodes run on the host as `node --input-type=module -e <code>`, using the host process's own Node runtime (`process.execPath`); no extra interpreter needs to be installed. The upstream value arrives in the `DSH_INPUT` environment variable (non-string input is JSON-encoded first), and **stdout, with surrounding whitespace trimmed, is the node result**:

```js
const raw = process.env.DSH_INPUT ?? ''          // output of the upstream node
console.log(JSON.stringify({ length: raw.length }))
```

- Scripts run as ESM modules: `import` and top-level `await` work, CommonJS `require` does not.
- A node fails only when the process exits non-zero or times out; the error text comes from stderr (a zero exit ignores stderr entirely).
- The node's `timeout` (seconds) bounds a run; a 600-second hard cap applies on top, and captured output is capped at 10 MB.
- The `language` field currently accepts only `esm-js` (the default); execution does not branch on it and always uses the host Node runtime.

Script and agent nodes also support a failure policy: timeout, retry count and delay (0–5 attempts / 0–10000 ms), and either stopping the branch or continuing with an empty value.

## Instances

- **Creating**: from the instance list's **Create Instance** button or from the workflow canvas; pick the workflow definition (its current definition is snapshotted) and the execution workspace (fixed afterwards), optionally a name (blank becomes "untitled", duplicates get `_1`) and initial input. One definition can own many instances; the snapshot is frozen at creation time, so later edits to the definition do not affect existing instances.
- **States**: idle, running, waiting, succeeded, failed, cancelled. New instances are idle and start only when **Run** is pressed inside the instance canvas — every trigger source (manual creation, schedule, listen) only creates idle instances and never auto-runs them.
- **Instance canvas**: shows node states, highlighted execution paths, and the event log, with expand / collapse all node content; the header actions are Reset, Run, and Stop / Delete in that order, and the right panel gives the selected node's read-only summary; supports import / export of the definition, the instance data, or both.
- **Run**: re-runs directly, keeping already-entered data and regenerating results; refused while running or waiting.
- **Reset**: re-reads the latest version of the owning workflow definition, clears manual input and run data, and returns the instance to idle (keeping its name and workspace).
- **Stop / Cancel**: available while running or waiting; stops the instance and removes it from the schedule / listen runtime. **Delete**: permanently deletes the instance file without touching the definition; running or waiting instances cannot be deleted.
- **Import / Export**: importing a definition requires an idle instance without data; importing instance data requires a matching definition fingerprint; both can also be imported as a full overwrite (name and workspace stay unchanged).
- **List**: search (name / definition / current node), state filter, trigger source filter (manual / schedule / listen), start and end dates, pagination, multi-select; batch run and batch delete; run / stop / delete buttons are mutually exclusive by state, and instances containing schedule / listen nodes carry a visible badge.

## Chat / Review nodes and the review gate

- **Nodes**: the palette's Process group ships Chat and Review nodes. A workflow can hold any number of them and mix them with script, sub-agent, If/Switch, Loop/While and Output nodes. Chat and Review nodes pause the automatic walk until a session or human action occurs.
- **Presets**: nodes select the `developer-mode` preset and may override its declared overridable defaults (system prompt, prompt append, skills, tools, allowed templates/end options, default resources, selection rules, stage prompts). Host-composition overrides are registered as a derived preset `developer-mode~<hash8>` and applied to newly created sessions; existing instances keep the `effectivePresetConfig` frozen at creation. Preset edits apply to new sessions only.
- **Stage catalog**: the developer-mode preset ships triage/prd/design/scaffold/tech/dev/qa/acceptance stages. Nodes reference them by `stageKey`; prompts, artifact contracts, checklists, evidence requirements and rework policy are edited on the **Presets & Templates** page.
- **Blueprints**: the chat workbench writes blueprints through `confirm_project_blueprint`. Without confirmation evidence the blueprint is `pending_confirmation`; it freezes only after the user confirms in the workbench or explicitly in chat (`confirmation: { kind: 'user-reply', evidence }`). Changes require re-confirmation and create a new revision; earlier versions stay in history. Custom blueprints are off by default (`allowCustomTemplate=false`) and enabling them on the presets page asks for confirmation.
- **Review**: the approval node runs an agent pre-review (fixed JSON: verdict/summary/issues/missingResources/blueprintRevision). Only the human-confirmed pass/revise drives the flow. Revise injects structured feedback into the upstream chat session (nearest upstream chat by default, configurable via `revertTargetNodeId`) and is bounded by `maxRounds` (empty falls back to the stage's `rework.maxRounds`). Rounds store the pre-review, confirmation, blueprint revision/snapshot, feedback and timestamps.
- **Resources**: structured mode configures criteria and a resource list. The workbench fills them per item (secrets are stored as references only); by default the approval node requires the upstream frozen blueprint's resources. Missing entries are reported in `preReview.missingResources`.
- **Workbench**: multiple conversations (new, attach existing, set active, include/exclude from summary, remove). Attaching an existing session validates both workspace and preset: a base-preset session on a node with host-composition overrides prompts either to create a new session with the overrides or to keep the session and record `presetApplied: 'base-only'`. The instance inspector also shows the effective preset snapshot, derived preset, automatic-node output and events.
- **Pending attention**: the **Instances** nav item carries a badge counting approvals waiting for human confirmation, blueprints pending confirmation, and rework / failed nodes; it refreshes every 30 seconds.
- **Preset editor**: the **Presets & Templates** page edits templates, end options, resource lists, stage catalog, defaults, common policies and mode policy, persisted to `presets.json`, with a one-click restore to built-in defaults.
- **Template**: `examples/example-review-gate.json` is a read-only Trigger → Chat → Review → Output example.

## Automations

The automations page lists schedule and listen nodes from every instance together with their workflow, instance, and run state.

![Automations panel](./docs/images/scheduled-tasks.png)

- **Data source**: it walks the frozen definition snapshot of every instance and enumerates its schedule / listen nodes — several instances of the same definition are listed independently.
- **List**: a segmented control switches between schedules and listens; search by node / workflow / instance, and filter by workflow, instance, instance state, node state, and run state; pagination and multi-select; the right-hand workbench shows node configuration (schedule: cron, task text, time zone; listen: minimum trigger interval and process state) plus the owning workflow and instance ids and timestamps, with actions to open, run, or stop the instance; batch run / stop applies to the instances involved.
- **Schedule nodes**: cron expressions accept six fields (second minute hour day month weekday, second precision) and stay compatible with five fields (minute hour day month weekday); syntax covers `*`, `N`, `a-b`, `*/n`, `a-b/n`, and comma lists, matched in the host's local time zone.
- **Listen nodes**: a resident ESM JS process (host Node runtime) where every stdout line is an event; lines starting with `[ready]` only record state and never fire; events within `minIntervalMs` (default 500 ms) collapse onto the newest one, the queue holds at most 5 entries, and events run strictly one at a time.
- **Resident runtime**: when a running instance's snapshot contains schedule / listen nodes, the instance stays running and starts those nodes' resident runtime (timers and listener subprocesses) until someone presses **Stop**. A host restart interrupts it and leftover running instances are marked failed. The runtime registry lives in process memory, so the panel shows "runtime started" or "instance running (node not active)" based on that registry.

## Runs

- **Recorded content**: workflow name, state, source, start time, duration, node count with per-node status / output / error, and the final output; kept for 30 days / 200 records on disk.
- **Source and kind**: the source distinguishes schedule, listen, and manual; records also distinguish a trial run from an instance run.
- **List**: search by workflow name / run ID / instance ID, filter by source, run kind, and archive state (unarchived / archived / all), paginate and multi-select; batch archive, batch unarchive, and batch delete; clicking a row shows its details on the right (↑ / ↓ to move).
- **Replay**: any run can be replayed on the canvas, restoring node states and results from its frozen graph snapshot without overwriting the graph being edited.

## Execution workspace and runner session

- The **Workspace** selector in the top bar decides which workspace a run belongs to; the choice is stored in the definition's `executionWorkspaceId`, so export, import, and instance runs all share it (an instance fixes it at creation time).
- Each workspace owns one **DSH Workflow runner session** (titled `DSH 工作流运行会话 · <workspace>`): it is created on the first sub-agent run in that workspace and reused afterwards; if it is archived or can no longer be revived, a fresh one is created.
- Creation sends one one-off bootstrap message, because the sidebar does not render a session that has no messages and a runner session never produces any on its own.
- Agent nodes execute as children of that session, so they inherit the workspace's directory and sandbox write boundary (the host ignores `startActivation`'s `cwd` argument, which makes this inheritance the only way to direct a child).

## Data and storage

Everything lives under `$DSH_HOME/dsh-workflow/` (`~/.dsh` when `DSH_HOME` is unset):

| Path | Content |
| --- | --- |
| `workflows/<id>.json` | Saved workflow definitions |
| `instances/<id>.json` | Workflow instances (frozen definition snapshot, node states, events, input) |
| `runs/<runId>.json` | One run record (graph snapshot, per-node results, final output) |
| `settings.json` | Workspace and runner-session bindings, default workspace |
| `health.json` | Host capability snapshot: route list, script runtime, model providers, workspaces, instance stats, and a real JS self-test |
| `presets.json` | User overrides for the developer-mode preset (templates, end options, stage catalog, defaults, allowCustomTemplate) |
| `requests.json` | Recent route decisions (useful for diagnosing 403s) |
| `listeners.json` / `schedules.json` / `runs.json` | Legacy archives for workflow-level trigger sources |

## Quick start

### Compatibility

This version targets **DSH 0.2.x** (`engines.dsh` in `package.json` requires `>=0.2.0-rc.2`). The host half relies on:

| Capability | Uses | Note |
| --- | --- | --- |
| Script nodes | a host Node subprocess (`node --input-type=module -e`) | upstream input arrives in `DSH_INPUT`, stdout is the node result; no extra interpreter needs to be installed |
| Sub-agent nodes | `ctx.subagents.startActivation` | `subagents.start()` was removed; the child's result comes back with `delivery: 'caller'` |
| Model dropdown | `ctx.llm.listProviders()` / `listModels()` | `listProviders()` is synchronous in 0.2.x |
| Sidebar entry and canvas | the `main` + `sidebar.panellist` slots | no shell DOM or class names are read |

### Installation

Install from npm, a local directory, or Git (package name `@qgao233/dsh-workflow`):

```sh
dsh plugin --profile <profile> add @qgao233/dsh-workflow
dsh plugin --profile <profile> add /path/to/dsh-workflow
dsh plugin --profile <profile> add git+https://github.com/qgao233/dsh-workflow.git
```

When running DSH from a DeepSeek Harness source checkout, prefix the command with `pnpm`, for example `pnpm dsh plugin --profile <profile> add @qgao233/dsh-workflow`. Restart the Web UI after installation (`dsh web`; `pnpm dsh web` for a source checkout).

### Diagnostics

On activation the plugin writes a capability snapshot to `$DSH_HOME/dsh-workflow/health.json`: `selfTest.ok` records whether a real **ESM JS** execution succeeded (`selfTest.value.node` carries the host Node version), `services.script` records the script runtime and its hard timeout, and `revision` is the loaded plugin build. The same report is served by `GET /dsh-workflow/health`; check it first when a script node reports an error.

## Local development

```sh
npm install
npm run dev       # Start the standalone Vite preview
npm run build     # TypeScript checks + client bundle + demo build
```

Built-in examples are plain workflow documents in `examples/*.json`: editing one is live with no regeneration, and adding an example means adding a JSON file. `lib/` holds build output and is committed together with the source.

### Releasing (maintainers)

Releases are driven by git tags through GitHub Actions (`.github/workflows/release.yml`) and published with npm Trusted Publishing (OIDC); no npm token is stored in the repository.

1. bump `version` in `package.json` (e.g. `0.1.1`) and `BUILD_REVISION` in `src/index.ts` when the host half changed, run `pnpm build`, commit;
2. create and push an annotated tag: `git tag -a v0.1.1 -m "v0.1.1"` and `git push origin main v0.1.1`;
3. the workflow checks the npm CLI version and that the tag matches `package.json`, installs and builds, runs `npm publish` (OIDC, provenance is attached automatically), and creates the GitHub Release.

Prerequisite: on the npm package page, Settings → Trusted publishing, add a GitHub Actions trusted publisher (Organization or user `qgao233`, Repository `dsh-workflow`, Workflow filename `release.yml`, Environment left empty, Allow npm publish enabled). A trusted publisher attaches to an existing package, so the first version is published once manually by a maintainer to create the package record; from then on OIDC publishes take over.

## License

Released under the [MIT License](./LICENSE).
