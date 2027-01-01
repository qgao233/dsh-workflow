/**
 * DSH plugin entry for dsh-workflow.
 *
 * Registers same-origin HTTP routes so canvas nodes can really execute on the
 * host, plus a scheduled-task engine (cron → host graph walker).
 *
 * - `/dsh-workflow/run` — execute a script node with the host JS runtime
 *   (`node --input-type=module -e <code>`); the flow input arrives in `DSH_INPUT`.
 * - `/dsh-workflow/run-agent` — delegate an agent node to a DSH
 *   subagent via `ctx.subagents.startActivation`, parented on a live root agent.
 * - `/dsh-workflow/{schedule,schedules,runs,models}` — schedule/list/runs
 *   management and the agent model dropdown.
 * - `/dsh-workflow/health` — capability report + a real runtime self-test,
 *   also written to `$DSH_HOME/dsh-workflow/health.json` on activation.
 *
 * The host half waits for `webServer` (the standard `inject` property) so the
 * routes always mount on the live server. Optional services are re-read at
 * call time, so a late provider still works; without a service a route returns
 * a clear JSON error instead of failing the canvas.
 *
 * @module dsh-workflow
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isExampleId, listExamples, readExample } from './examples.js';
import { isReviewToolHandlerInstalled, setReviewToolHandler } from './reviewRuntime.js';
import { allowedEndOptions, allowedTemplates, buildFeedbackText, buildPreReviewPrompt, normalizeProvidedResources, parseReviewResult, resolvePreset, resolveRevertTargetNodeId, reviewRequiredResources, stageOfPreset, upstreamChatCandidates, validateBlueprintInput, } from './review.js';
import { clearPresetEdit, derivedPresetIds, disposeDerivedPresets, ensureDerivedPreset, ensureDerivedPresetFromEffective, loadPresetById, loadPresetCatalog, savePresetEdit, } from './presets.js';
import { appendEvent, cloneDefinitionSnapshot, computeStructureFingerprint, countActiveInstances, deleteInstanceRecord, initialNodeStates, instanceStats, instanceSummary, isTerminalStatus, listInstanceRecords, newInstanceId, nextInstanceName, pruneInstances, readInstance, withInstanceLock, writeInstance, } from './instance.js';
export const name = 'dsh-workflow';
export const inject = ['webServer'];
/**
 * Build marker written into `health.json`. Bump it when the host half changes
 * so a stale module generation (a host that has not reloaded the plugin yet)
 * is visible in the report instead of being guessed at.
 */
const BUILD_REVISION = '2027-01-01.5';
/**
 * Wall-clock ceiling for one script node. The per-node `timeout` (seconds)
 * aborts earlier through the node's AbortSignal; this value only guarantees a
 * runaway program cannot outlive the run.
 */
const SCRIPT_HARD_TIMEOUT_MS = 600_000;
/** Host names that mean "this machine"; the desktop shell may use any of them. */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);
function isLoopbackHostname(hostname) {
    const h = hostname.toLowerCase();
    return LOOPBACK_HOSTNAMES.has(h) || h.endsWith('.localhost');
}
/**
 * Local fallback for a host without `ctx.connection`: the request Origin must
 * name the same authority as its Host header, treating loopback aliases
 * (`localhost` / `127.0.0.1` / `[::1]`) as the same machine — the desktop
 * shell does not always spell them the same way in both headers.
 */
function sameOrigin(request) {
    const origin = request.headers.origin;
    const host = request.headers.host;
    if (!origin || !host)
        return false;
    try {
        const originUrl = new URL(origin);
        const hostUrl = new URL(`http://${host}`);
        const originPort = originUrl.port || (originUrl.protocol === 'https:' ? '443' : '80');
        const hostPort = hostUrl.port || '80';
        if (originPort !== hostPort)
            return false;
        if (originUrl.hostname === hostUrl.hostname)
            return true;
        return isLoopbackHostname(originUrl.hostname) && isLoopbackHostname(hostUrl.hostname);
    }
    catch {
        return false;
    }
}
/**
 * Browser-enforced proof that the request comes from a page on this very
 * loopback origin: `Sec-Fetch-Site` is set by the user agent (a foreign page
 * cannot claim `same-origin`), and the Host must be a loopback authority.
 * The desktop shell loads the app under an authority its Host header does not
 * always spell identically, which an Origin comparison alone cannot see.
 */
function localSameOriginProof(request) {
    const site = request.headers['sec-fetch-site'];
    if (typeof site !== 'string')
        return false;
    if (site !== 'same-origin' && site !== 'none')
        return false;
    const host = request.headers.host;
    if (!host)
        return false;
    try {
        return isLoopbackHostname(new URL(`http://${host}`).hostname);
    }
    catch {
        return false;
    }
}
/**
 * Persist a few route decisions so a rejected canvas call can be explained
 * without reproducing it (the canvas only surfaces the status text).
 */
function recordDecision(request, decision) {
    const file = join(dataDir(), 'requests.json');
    const previous = readJson(file, []);
    previous.unshift(decision);
    writeJson(file, previous.slice(0, 20));
}
/**
 * The WebServer now owns Host/Origin and credential admission and passes the
 * admitted Peer to the handler. Handlers keep the old call site as a no-op so
 * they do not re-check the removed `connection.requestRejection` API.
 */
function routeRejection(_ctx, _request) {
    return undefined;
}
/** Reject a route call with the trust gate's status and a readable reason. */
function rejectUntrusted(response, status) {
    sendJson(response, status, {
        error: status === 401
            ? 'authentication required: reopen the DSH page from the URL printed by dsh web'
            : 'untrusted origin: this route only serves the DSH page',
    });
}
/** Read a JSON request body with a size cap; rejects oversized payloads. */
async function readJsonBody(request, maxBytes) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        const buf = chunk instanceof Uint8Array ? chunk : new TextEncoder().encode(String(chunk));
        size += buf.byteLength;
        if (size > maxBytes)
            throw new Error('request body too large');
        chunks.push(buf);
    }
    if (chunks.length === 0)
        return undefined;
    const total = chunks.reduce((n, c) => n + c.byteLength, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(merged));
}
function sendJson(response, status, payload) {
    response.writeHead(status, {
        'cache-control': 'no-store',
        'content-type': 'application/json; charset=utf-8',
    });
    response.end(JSON.stringify(payload));
}
/**
 * WebServer admission already checked the Host/Origin and credentials and
 * passes the admitted Peer to the handler. Keep every plugin route
 * authenticated and require the owner principal here instead of calling the
 * removed `connection.requestRejection` API.
 */
function registerSecuredRoute(webServer, route) {
    return webServer.register({
        ...route,
        auth: 'required',
        handler: (request, response, peer) => {
            if (peer === undefined || peer.principal.kind !== 'owner') {
                return sendJson(response, 403, { error: 'owner access required' });
            }
            return route.handler(request, response, peer);
        },
    });
}
/** Map a subagent stop reason to an error message; `undefined` means completed cleanly. */
function stopReasonError(result) {
    switch (result.stopReason) {
        case 'completed':
            return undefined;
        case 'aborted':
            return 'subagent run was cancelled';
        case 'error':
            return 'subagent run failed';
        case 'max-tokens':
            return 'subagent run hit its token limit before finishing';
        case 'refusal':
            return 'subagent declined the task';
        default:
            return `subagent run ended abnormally (${String(result.stopReason)})`;
    }
}
/** Join the text blocks of a subagent result output. */
function outputText(result) {
    return result.output
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('');
}
/**
 * Pick a subagent provider: prefer the known in-process names, else the first
 * registered one. The provider object is returned because its `capabilities`
 * decide whether a per-node model route can be honored.
 */
function pickSubagentProvider(subagents) {
    for (const name of ['spawn', 'fork', 'acp']) {
        const provider = subagents.getProvider(name);
        if (provider !== undefined)
            return provider;
    }
    for (const name of subagentProviderNames(subagents)) {
        const provider = subagents.getProvider(name);
        if (provider !== undefined)
            return provider;
    }
    return undefined;
}
/** Provider names where the registry no longer exposes a list() method. */
function subagentProviderNames(subagents) {
    if (typeof subagents.list === 'function') {
        try {
            return subagents.list();
        }
        catch {
            /* fall through to the built-in names */
        }
    }
    return ['spawn', 'fork', 'acp'].filter((name) => subagents.getProvider(name) !== undefined);
}
/**
 * Delegate one prompt to a child agent through the 0.2.x activation seam.
 *
 * `delivery: 'caller'` keeps the child's final text for this caller instead of
 * appending it to the parent agent's conversation: a workflow run is not a
 * turn in the user's chat. `subagents.startActivation` is the successor of the
 * removed `subagents.start(name, request)`.
 */
async function delegateToSubagent(subagents, parent, prompt, label, agentOptions, signal) {
    const provider = pickSubagentProvider(subagents);
    if (provider === undefined)
        return { output: '', error: 'no subagent provider registered' };
    if (agentOptions !== undefined && provider.capabilities?.agentOptions === false) {
        return {
            output: '',
            error: `subagent provider '${provider.name}' cannot honor a per-node model route`,
        };
    }
    // Mirror the depth policy the built-in delegation tools use; a host without
    // `resolveMaxDepth` keeps its own default.
    let maxDepth;
    try {
        if (typeof subagents.resolveMaxDepth === 'function')
            maxDepth = subagents.resolveMaxDepth();
    }
    catch {
        maxDepth = undefined;
    }
    const activation = await subagents.startActivation({
        provider: provider.name,
        label: label || 'workflow-agent',
        prompt: [{ type: 'text', text: prompt }],
        parent,
        ...(agentOptions === undefined ? {} : { agentOptions }),
        ...(maxDepth === undefined ? {} : { maxDepth }),
        signal,
        delivery: 'caller',
    });
    let result;
    try {
        result = await activation.result;
    }
    finally {
        void activation.dispose().catch(() => { });
    }
    return { output: outputText(result), error: stopReasonError(result) };
}
/**
 * Execute a script node with the host JS runtime (ESM). The script reads its
 * flow input from `DSH_INPUT` and writes its result to stdout via console.log
 * (captured as the node value). A non-zero exit or stderr becomes the error.
 */
function runScriptCode(code, input, signal) {
    const inputStr = typeof input === 'string'
        ? input
        : input === undefined || input === null
            ? ''
            : JSON.stringify(input);
    return new Promise((resolve) => {
        const env = { ...process.env, DSH_INPUT: inputStr };
        execFile(process.execPath, ['--input-type=module', '-e', code], { env, timeout: SCRIPT_HARD_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024, signal }, (error, stdout, stderr) => {
            if (error) {
                const aborted = error.name === 'AbortError';
                const detail = aborted ? '运行超时' : (stderr || error.message || '').trim();
                resolve({
                    logs: stdout ? [stdout.trim()] : [],
                    error: {
                        kind: aborted ? 'abort' : 'exception',
                        message: detail || `script exited with code ${error.code ?? '?'}`,
                    },
                });
                return;
            }
            const out = stdout.trim();
            resolve({ value: out, logs: out ? out.split('\n').filter((l) => l.trim().length > 0) : [] });
        });
    });
}
/** Guard `request.method !== 'POST'` with a 405 and a boolean signal to skip. */
function rejectNonPost(request, response) {
    if (request.method !== 'POST') {
        response.writeHead(405, { allow: 'POST' });
        response.end();
        return true;
    }
    return false;
}
/**
 * Create a run signal that aborts after `timeoutSec` seconds (0 / NaN / empty =
 * no timeout). `isTimeout()` distinguishes a timeout abort from a caller
 * disconnect, so handlers can report "运行超时" specifically.
 */
function makeTimeoutSignal(timeoutSec) {
    const controller = new AbortController();
    let timedOut = false;
    const sec = Math.max(0, Math.floor(Number(timeoutSec)) || 0);
    const timer = sec > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, sec * 1000) : undefined;
    return {
        signal: controller.signal,
        seconds: sec,
        isTimeout: () => timedOut,
        clear: () => {
            if (timer)
                clearTimeout(timer);
        },
    };
}
/** Run history retention, mirroring the built-in scheduler's own defaults. */
const RUN_RETENTION_DAYS = 30;
const RUN_RETENTION_RECORDS = 200;
function dshHome() {
    return process.env.DSH_HOME || join(homedir(), '.dsh');
}
function dataDir() {
    return join(dshHome(), 'dsh-workflow');
}
function schedulesFile() {
    return join(dataDir(), 'schedules.json');
}
function runsFile() {
    return join(dataDir(), 'runs.json');
}
function readJson(file, fallback) {
    try {
        if (!existsSync(file))
            return fallback;
        return JSON.parse(readFileSync(file, 'utf8'));
    }
    catch {
        return fallback;
    }
}
function writeJson(file, data) {
    try {
        mkdirSync(dataDir(), { recursive: true });
        writeFileSync(file, JSON.stringify(data, null, 2));
    }
    catch {
        /* persistence is best-effort */
    }
}
function loadSchedules() {
    return readJson(schedulesFile(), []);
}
function saveSchedules(list) {
    writeJson(schedulesFile(), list);
}
/** What the board needs about one task without shipping its whole document. */
function scheduleSummary(record) {
    const active = record.status !== 'ended';
    // The durable anchor is the truth; a record without one only exists mid-
    // migration, and falling back keeps the board honest in that window.
    const anchor = record.nextFireAt ?? (active ? (nextCronFire(record.cron, new Date())?.toISOString() ?? null) : null);
    const overdue = active && anchor !== null && Date.parse(anchor) <= Date.now();
    return {
        id: record.id,
        name: record.name,
        cron: record.cron,
        input: record.input ?? '',
        status: active ? 'active' : 'ended',
        workflowKey: workflowKeyOf(record.name),
        hasWorkflow: record.doc !== undefined,
        ...(record.lastFired === undefined ? {} : { lastFired: record.lastFired }),
        ...(active && anchor !== null ? { nextFire: anchor } : {}),
        ...(overdue ? { overdue: true } : {}),
        ...(record.maxConcurrent === undefined ? {} : { maxConcurrent: record.maxConcurrent }),
        ...(listInstanceRecords().some((i) => i.sourceRef?.scheduleId === record.id && (i.status === 'running' || i.status === 'waiting'))
            ? { running: true }
            : {}),
    };
}
function loadRuns() {
    return readJson(runsFile(), []);
}
function saveRuns(runs) {
    writeJson(runsFile(), runs.slice(0, 50));
}
/* ------------------------- immutable run history ------------------------- */
function runsDir() {
    return join(dataDir(), 'runs');
}
/** Group runs of the same workflow: its normalized name, else `untitled`. */
function workflowKeyOf(name) {
    const key = name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return key.length > 0 ? key.slice(0, 80) : 'untitled';
}
/** A sortable, unique run id: time first so directory order is chronological. */
function newRunId(now = Date.now()) {
    const suffix = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
    return `run-${now.toString(36).padStart(9, '0')}-${suffix}`;
}
/* ---------------------------- workflow files ---------------------------- */
/** `$DSH_HOME/dsh-workflow/workflows` — one JSON document per saved workflow. */
function workflowsDir() {
    const dir = join(dataDir(), 'workflows');
    mkdirSync(dir, { recursive: true });
    return dir;
}
/** Ids become file names, so keep them to a conservative character set. */
const WORKFLOW_ID_PATTERN = /^[A-Za-z0-9._-]{1,80}$/;
function workflowPath(id) {
    return WORKFLOW_ID_PATTERN.test(id) ? join(workflowsDir(), `${id}.json`) : undefined;
}
function newWorkflowId() {
    return `wf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
/** Structural metadata for one workflow row (node/edge counts + description). */
function workflowDocSummary(doc) {
    return {
        ...(typeof doc.description === 'string' ? { description: doc.description } : {}),
        nodeCount: Array.isArray(doc.nodes) ? doc.nodes.length : 0,
        edgeCount: Array.isArray(doc.edges) ? doc.edges.length : 0,
    };
}
/**
 * Rows for the workflow library: the user's saved files first (newest first),
 * then the templates shipped in `examples/`. A saved file whose id matches a
 * template shadows it — the user has a copy under that name.
 */
function listWorkflows() {
    const dir = workflowsDir();
    const out = [];
    for (const entry of readdirSync(dir)) {
        if (!entry.endsWith('.json'))
            continue;
        const id = entry.slice(0, -'.json'.length);
        if (!WORKFLOW_ID_PATTERN.test(id))
            continue;
        try {
            const file = join(dir, entry);
            const doc = JSON.parse(readFileSync(file, 'utf8'));
            let createdAt = typeof doc.createdAt === 'string' && doc.createdAt !== '' ? doc.createdAt : undefined;
            let mtime;
            try {
                const stat = statSync(file);
                if (createdAt === undefined) {
                    const birth = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.ctimeMs;
                    if (Number.isFinite(birth) && birth > 0)
                        createdAt = new Date(birth).toISOString();
                }
                mtime = stat.mtime.toISOString();
            }
            catch {
                /* keep whatever createdAt we already resolved */
            }
            const updatedAt = typeof doc.updatedAt === 'string' && doc.updatedAt !== '' ? doc.updatedAt : mtime;
            out.push({
                id,
                name: typeof doc.name === 'string' && doc.name.trim() ? doc.name : id,
                ...workflowDocSummary(doc),
                ...(createdAt === undefined ? {} : { createdAt }),
                ...(updatedAt === undefined ? {} : { updatedAt }),
                source: 'user',
            });
        }
        catch {
            /* a malformed file is skipped, not fatal */
        }
    }
    const saved = new Set(out.map((row) => row.id));
    for (const example of listExamples()) {
        if (saved.has(example.id))
            continue;
        const doc = readExample(example.id);
        out.push({
            id: example.id,
            name: example.name,
            ...(doc === undefined
                ? { description: example.description, nodeCount: example.nodeCount, edgeCount: 0 }
                : workflowDocSummary(doc)),
            source: 'template',
        });
    }
    return out.sort((a, b) => {
        if (a.source !== b.source)
            return a.source === 'template' ? 1 : -1;
        return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.name.localeCompare(b.name);
    });
}
function readWorkflow(id) {
    const path = workflowPath(id);
    if (path === undefined || !existsSync(path))
        return undefined;
    try {
        const doc = JSON.parse(readFileSync(path, 'utf8'));
        if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges))
            return undefined;
        return { ...doc, id };
    }
    catch {
        return undefined;
    }
}
/**
 * Keep library names distinct, because the list is the only way to tell two
 * workflows apart. `name`, `name (2)`, `name (3)`… — the file id never changes,
 * so this is purely the display title stored inside the document.
 */
function uniqueWorkflowName(desired, exceptId) {
    const base = (typeof desired === 'string' ? desired.trim() : '') || 'Untitled workflow';
    const owner = new Map(listWorkflows().map((w) => [w.name.trim().toLowerCase(), w.id]));
    const held = (candidate) => {
        const id = owner.get(candidate.trim().toLowerCase());
        return id !== undefined && id !== exceptId;
    };
    if (!held(base))
        return base;
    for (let i = 2; i < 1000; i += 1) {
        const candidate = `${base} (${i})`;
        if (!held(candidate))
            return candidate;
    }
    return `${base} (${Date.now().toString(36)})`;
}
/**
 * Resolve the durable creation time of an existing workflow file. Prefers the
 * explicit `createdAt` field; older files fall back to filesystem birth/ctime.
 */
function existingWorkflowCreatedAt(path) {
    try {
        const raw = JSON.parse(readFileSync(path, 'utf8'));
        if (typeof raw.createdAt === 'string' && raw.createdAt !== '')
            return raw.createdAt;
        const stat = statSync(path);
        const birth = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.ctimeMs;
        if (Number.isFinite(birth) && birth > 0)
            return new Date(birth).toISOString();
        if (typeof raw.updatedAt === 'string' && raw.updatedAt !== '')
            return raw.updatedAt;
    }
    catch {
        /* ignore malformed existing file; overwrite will repair it */
    }
    return undefined;
}
/** Write through a temp file + rename so a crash never leaves half a workflow. */
function writeWorkflow(id, doc) {
    const path = workflowPath(id);
    if (path === undefined)
        throw new Error('invalid workflow id');
    const now = new Date().toISOString();
    // First save of a new workflow creates createdAt; updates (save/rename/copy overwrite)
    // keep the existing value.
    const createdAt = existsSync(path) ? (existingWorkflowCreatedAt(path) ?? now) : now;
    const payload = { ...doc, id, createdAt, updatedAt: now };
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
    renameSync(tmp, path);
    return { createdAt, updatedAt: now };
}
const LISTENER_QUEUE_LIMIT = 5;
const LISTENER_LOG_LINES = 200;
const listenerRuntimes = new Map();
/** Set on activation so a fire can run the graph without threading ctx everywhere. */
let listenerCtx;
function listenersFile() {
    return join(dataDir(), 'listeners.json');
}
function listenerKey(workflowId, nodeId) {
    return `${workflowId}::${nodeId}`;
}
function listenerStates() {
    return [...listenerRuntimes.values()].map((rt) => rt.state);
}
function persistListeners() {
    try {
        writeJson(listenersFile(), listenerStates());
    }
    catch {
        /* diagnostics only */
    }
}
function loadPersistedListeners() {
    const raw = readJson(listenersFile(), []);
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const entry of raw) {
        const e = entry;
        if (typeof e.workflowId !== 'string' || typeof e.nodeId !== 'string')
            continue;
        out.push({
            workflowId: e.workflowId,
            nodeId: e.nodeId,
            label: typeof e.label === 'string' ? e.label : e.nodeId,
            enabled: e.enabled === true,
            status: e.status === 'error' ? 'error' : 'stopped',
            fireCount: Number.isFinite(e.fireCount) ? Number(e.fireCount) : 0,
            droppedCount: Number.isFinite(e.droppedCount) ? Number(e.droppedCount) : 0,
            queued: 0,
            minIntervalMs: Number.isFinite(e.minIntervalMs) ? Number(e.minIntervalMs) : 500,
            ...(typeof e.startedAt === 'string' ? { startedAt: e.startedAt } : {}),
            ...(typeof e.lastEventAt === 'string' ? { lastEventAt: e.lastEventAt } : {}),
            ...(typeof e.readyLine === 'string' ? { readyLine: e.readyLine } : {}),
            ...(typeof e.lastError === 'string' ? { lastError: e.lastError } : {}),
        });
    }
    return out;
}
/** Working directory for a listener script: its workflow's workspace, else host cwd. */
function listenerCwd(ctx, doc) {
    const registry = ctx.get('workspaceRegistry');
    const id = doc.executionWorkspaceId;
    if (registry !== undefined && typeof id === 'string') {
        const workspace = registry.list().find((w) => w.id === id);
        if (workspace?.path)
            return workspace.path;
    }
    return process.cwd();
}
/**
 * Spawn the listener program with the host JS runtime (ESM).
 * stdout lines go to `onLine`, stderr lines to `onLog`.
 */
function spawnScriptProgram(code, cwd, onLine, onLog) {
    const env = { ...process.env };
    return new Promise((resolve, reject) => {
        const attempt = () => {
            const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd, env, windowsHide: true });
            let settled = false;
            child.once('spawn', () => {
                settled = true;
                let outBuffer = '';
                child.stdout?.on('data', (chunk) => {
                    outBuffer += chunk.toString();
                    let newline = outBuffer.indexOf('\n');
                    while (newline >= 0) {
                        onLine(outBuffer.slice(0, newline).replace(/\r$/, ''));
                        outBuffer = outBuffer.slice(newline + 1);
                        newline = outBuffer.indexOf('\n');
                    }
                });
                let errBuffer = '';
                child.stderr?.on('data', (chunk) => {
                    errBuffer += chunk.toString();
                    let newline = errBuffer.indexOf('\n');
                    while (newline >= 0) {
                        onLog(errBuffer.slice(0, newline).replace(/\r$/, ''));
                        errBuffer = errBuffer.slice(newline + 1);
                        newline = errBuffer.indexOf('\n');
                    }
                });
                resolve(child);
            });
            child.once('error', (error) => {
                if (settled)
                    return;
                reject(error);
            });
        };
        attempt();
    });
}
function killProcessTree(pid) {
    try {
        if (process.platform === 'win32') {
            const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
            killer.on('error', () => {
                /* best effort */
            });
            return;
        }
        process.kill(-pid, 'SIGTERM');
    }
    catch {
        /* best effort */
    }
}
function pushListenerLog(rt, line) {
    const text = line.trimEnd();
    if (text === '')
        return;
    rt.logs.push(text.slice(0, 2000));
    if (rt.logs.length > LISTENER_LOG_LINES)
        rt.logs.splice(0, rt.logs.length - LISTENER_LOG_LINES);
}
/** One stdout line: `[ready] …` is a status line, anything else is an event. */
function enqueueListenerEvent(rt, line) {
    // Once stop/delete has started the process is being killed: lines still in
    // flight must not start another run.
    if (rt.stopping)
        return;
    const text = line.trim();
    if (text === '')
        return;
    if (text.startsWith('[ready]')) {
        rt.state.readyLine = text.slice('[ready]'.length).trim();
        persistListeners();
        return;
    }
    const now = Date.now();
    // Bursts inside minIntervalMs collapse onto the newest event.
    if (rt.state.minIntervalMs > 0 && now - rt.lastEnqueueAt < rt.state.minIntervalMs && rt.queue.length > 0) {
        rt.queue[rt.queue.length - 1] = text;
        rt.lastEnqueueAt = now;
        persistListeners();
        return;
    }
    rt.lastEnqueueAt = now;
    if (rt.queue.length >= LISTENER_QUEUE_LIMIT) {
        rt.queue.shift();
        rt.state.droppedCount += 1;
    }
    rt.queue.push(text);
    rt.state.queued = rt.queue.length;
    rt.events.push(text.slice(0, 2000));
    if (rt.events.length > 20)
        rt.events.shift();
    persistListeners();
    drainListener(rt);
}
/** Run queued events one at a time; a fire never starts while another runs. */
function drainListener(rt) {
    if (rt.inflight)
        return;
    const ctx = listenerCtx;
    if (ctx === undefined)
        return;
    const next = rt.queue.shift();
    rt.state.queued = rt.queue.length;
    if (next === undefined)
        return;
    rt.inflight = true;
    void (async () => {
        try {
            if (rt.doc === undefined)
                throw new Error('监听工作流快照缺失');
            const node = rt.doc.nodes.find((n) => n.id === rt.state.nodeId);
            const limitRaw = node?.data.maxConcurrent ?? '';
            const limit = Math.max(0, Math.floor(Number(limitRaw)) || 0);
            if (limit > 0 &&
                countActiveInstances((i) => i.trigger === 'listen' && i.sourceRef?.listenerNodeId === rt.state.nodeId) >= limit) {
                pushListenerLog(rt, `实例并发已达上限（${limit}），跳过本次事件`);
                rt.state.droppedCount += 1;
                return;
            }
            createInstanceRecord({
                doc: rt.doc,
                workflowId: rt.state.workflowId,
                trigger: 'listen',
                sourceRef: { listenerNodeId: rt.state.nodeId, event: next },
                workspaceId: rt.doc.executionWorkspaceId ?? null,
                input: next,
            });
            rt.state.fireCount += 1;
            rt.state.lastEventAt = new Date().toISOString();
        }
        catch (err) {
            rt.state.lastError = err instanceof Error ? err.message : String(err);
        }
        finally {
            rt.inflight = false;
            persistListeners();
            drainListener(rt);
        }
    })();
}
function onListenerExit(rt, code, signal) {
    const wasStopping = rt.stopping;
    rt.child = undefined;
    rt.state.pid = undefined;
    rt.queue = [];
    rt.state.queued = 0;
    rt.state.lastExitCode = code;
    if (wasStopping) {
        rt.state.status = 'stopped';
    }
    else {
        rt.state.status = 'error';
        rt.state.enabled = false;
        rt.state.lastError = code === 0 ? '监听进程已退出' : `监听进程异常退出（码 ${code ?? signal ?? '?'}）`;
        console.info(`[dsh-workflow] listener "${rt.state.label}" exited (${String(code ?? signal)})`);
    }
    persistListeners();
}
async function startListener(ctx, workflowId, nodeId) {
    const key = listenerKey(workflowId, nodeId);
    const current = listenerRuntimes.get(key);
    if (current?.child !== undefined)
        return current.state;
    const doc = readWorkflow(workflowId);
    if (doc === undefined)
        throw new Error('工作流文件不存在，请先保存工作流');
    const node = doc.nodes.find((n) => n.id === nodeId && n.data.kind === 'listen');
    if (node === undefined)
        throw new Error('工作流文件里找不到这个监听节点，请先保存');
    const code = typeof node.data.code === 'string' ? node.data.code : '';
    if (code.trim() === '')
        throw new Error('监听代码是空的');
    const rawInterval = parseInt(String(node.data.minIntervalMs ?? '500'), 10);
    const minIntervalMs = Math.min(60_000, Math.max(0, Number.isFinite(rawInterval) ? rawInterval : 500));
    const state = {
        workflowId,
        nodeId,
        label: node.data.label,
        enabled: true,
        status: 'running',
        startedAt: new Date().toISOString(),
        fireCount: current?.state.fireCount ?? 0,
        droppedCount: current?.state.droppedCount ?? 0,
        queued: 0,
        minIntervalMs,
    };
    const rt = {
        state,
        doc,
        logs: [],
        events: [],
        queue: [],
        inflight: false,
        lastEnqueueAt: 0,
        stopping: false,
    };
    listenerRuntimes.set(key, rt);
    listenerCtx = ctx;
    try {
        const child = await spawnScriptProgram(code, listenerCwd(ctx, doc), (line) => enqueueListenerEvent(rt, line), (line) => pushListenerLog(rt, line));
        rt.child = child;
        state.pid = child.pid;
        child.on('exit', (exitCode, signal) => onListenerExit(rt, exitCode, signal));
        persistListeners();
        console.info(`[dsh-workflow] listener "${state.label}" started (pid ${String(state.pid)})`);
        return state;
    }
    catch (error) {
        state.status = 'error';
        state.enabled = false;
        state.lastError = error instanceof Error ? error.message : String(error);
        persistListeners();
        throw error;
    }
}
function stopListener(workflowId, nodeId, options = {}) {
    const rt = listenerRuntimes.get(listenerKey(workflowId, nodeId));
    if (rt === undefined)
        return undefined;
    rt.stopping = true;
    rt.queue = [];
    rt.state.queued = 0;
    const child = rt.child;
    const pid = child?.pid;
    rt.child = undefined;
    if (pid !== undefined)
        killProcessTree(pid);
    rt.state.status = 'stopped';
    rt.state.pid = undefined;
    rt.state.readyLine = undefined;
    if (options.keepEnabled !== true)
        rt.state.enabled = false;
    persistListeners();
    return rt.state;
}
/**
 * Forget a listener entirely: stop it (if running) and drop its record so the
 * board no longer lists it. The workflow node itself is untouched.
 */
function deleteListener(workflowId, nodeId) {
    const key = listenerKey(workflowId, nodeId);
    if (!listenerRuntimes.has(key))
        return false;
    stopListener(workflowId, nodeId);
    listenerRuntimes.delete(key);
    persistListeners();
    return true;
}
/**
 * Delete every stored run that belongs to this listener (workflow + node).
 * Only that listener's history is touched — schedules and manual runs keep
 * theirs. The legacy `runs.json` list is pruned in step.
 */
function clearListenerRuns(workflowId, nodeId) {
    let names;
    try {
        names = readdirSync(runsDir()).filter((name) => name.startsWith('run-') && name.endsWith('.json'));
    }
    catch {
        return 0;
    }
    const removed = new Set();
    for (const name of names) {
        const file = join(runsDir(), name);
        const run = readJson(file, undefined);
        if (run === undefined || run === null || typeof run !== 'object')
            continue;
        if (run.workflowId !== workflowId || run.nodeId !== nodeId)
            continue;
        try {
            rmSync(file, { force: true });
            removed.add(run.runId);
        }
        catch {
            /* a run that cannot be deleted is not worth failing the request */
        }
    }
    if (removed.size > 0) {
        saveRuns(loadRuns().filter((entry) => !removed.has(entry.id)));
    }
    return removed.size;
}
/** Re-arm the listeners that were enabled when the host last stopped. */
function restoreListeners(ctx) {
    for (const state of loadPersistedListeners()) {
        listenerRuntimes.set(listenerKey(state.workflowId, state.nodeId), {
            state,
            logs: [],
            events: [],
            queue: [],
            inflight: false,
            lastEnqueueAt: 0,
            stopping: false,
        });
    }
    for (const rt of [...listenerRuntimes.values()]) {
        if (!rt.state.enabled)
            continue;
        void startListener(ctx, rt.state.workflowId, rt.state.nodeId).catch((error) => {
            rt.state.status = 'error';
            rt.state.enabled = false;
            rt.state.lastError = error instanceof Error ? error.message : String(error);
            persistListeners();
        });
    }
}
/** Host shutdown: kill every listener process but keep `enabled` for next time. */
function stopAllListeners() {
    for (const rt of listenerRuntimes.values()) {
        const pid = rt.child?.pid;
        rt.stopping = true;
        rt.child = undefined;
        if (pid !== undefined)
            killProcessTree(pid);
        rt.state.status = 'stopped';
        rt.state.pid = undefined;
        rt.queue = [];
        rt.state.queued = 0;
    }
    persistListeners();
}
/**
 * Persist one run as its own file, then prune history.
 *
 * `runs.json` (the legacy 50-entry list the old board read) is kept in sync
 * while both shapes exist, so nothing that still reads it goes blind.
 */
function persistRun(run) {
    try {
        mkdirSync(runsDir(), { recursive: true });
        writeFileSync(join(runsDir(), `${run.runId}.json`), JSON.stringify(run, null, 2));
    }
    catch {
        return;
    }
    pruneRuns();
    const legacy = loadRuns();
    legacy.unshift({
        id: run.runId,
        ...(run.scheduleId === undefined ? {} : { scheduleId: run.scheduleId }),
        name: run.workflowName,
        startedAt: run.startedAt,
        nodeCount: run.nodes.length,
        status: run.status,
        failed: run.failed,
        ...(run.output === undefined ? {} : { value: run.output }),
        nodes: run.nodes.map((node) => ({
            id: node.id,
            kind: node.kind,
            status: node.status,
            ms: node.ms,
            ...(node.output === undefined ? {} : { output: node.output }),
            ...(node.error === undefined ? {} : { error: node.error }),
            ...(node.logs === undefined ? {} : { logs: node.logs }),
            ...(node.attempts === undefined ? {} : { attempts: node.attempts }),
        })),
    });
    saveRuns(legacy);
}
/** Drop runs past the retention window, newest first (both caps). */
function pruneRuns(now = Date.now()) {
    let names;
    try {
        names = readdirSync(runsDir()).filter((name) => name.startsWith('run-') && name.endsWith('.json'));
    }
    catch {
        return;
    }
    names.sort().reverse();
    const cutoff = now - RUN_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    names.forEach((name, index) => {
        const file = join(runsDir(), name);
        let stale = index >= RUN_RETENTION_RECORDS;
        if (!stale) {
            try {
                stale = statSync(file).mtimeMs < cutoff;
            }
            catch {
                stale = false;
            }
        }
        if (!stale)
            return;
        try {
            rmSync(file, { force: true });
        }
        catch {
            /* a run that cannot be pruned is not worth failing a run over */
        }
    });
}
function runMeta(run) {
    return {
        runId: run.runId,
        workflowName: run.workflowName,
        workflowKey: run.workflowKey,
        ...(run.workflowId === undefined ? {} : { workflowId: run.workflowId }),
        ...(run.nodeId === undefined ? {} : { nodeId: run.nodeId }),
        ...(run.scheduleId === undefined ? {} : { scheduleId: run.scheduleId }),
        ...(run.instanceId === undefined ? {} : { instanceId: run.instanceId }),
        runKind: run.runKind === 'trial' || run.runKind === 'instance'
            ? run.runKind
            : run.instanceId !== undefined
                ? 'instance'
                : 'workflow',
        archived: run.archived === true,
        trigger: run.trigger,
        startedAt: run.startedAt,
        durationMs: run.durationMs,
        status: run.status,
        failed: run.failed,
        nodeCount: run.nodes.length,
    };
}
function loadRun(runId) {
    if (!/^run-[a-z0-9-]+$/i.test(runId))
        return undefined;
    const file = join(runsDir(), `${runId}.json`);
    const run = readJson(file, undefined);
    if (run === undefined || typeof run !== 'object' || run === null)
        return undefined;
    return run;
}
/**
 * Every run's metadata, newest first, with the list filters applied. Broken
 * files are skipped rather than failing the whole list.
 */
function listRuns(filter) {
    let names;
    try {
        names = readdirSync(runsDir()).filter((name) => name.startsWith('run-') && name.endsWith('.json'));
    }
    catch {
        return [];
    }
    names.sort().reverse();
    const limit = Math.max(1, Math.min(500, Math.floor(Number(filter.limit)) || 100));
    const search = typeof filter.search === 'string' ? filter.search.trim().toLowerCase() : '';
    const out = [];
    for (const name of names) {
        if (out.length >= limit)
            break;
        const run = readJson(join(runsDir(), name), undefined);
        if (run === undefined || typeof run !== 'object' || run === null)
            continue;
        const meta = runMeta(run);
        if (filter.workflowKey !== undefined && meta.workflowKey !== filter.workflowKey)
            continue;
        if (filter.workflowId !== undefined && meta.workflowId !== filter.workflowId)
            continue;
        if (filter.nodeId !== undefined && meta.nodeId !== filter.nodeId)
            continue;
        if (filter.scheduleId !== undefined && meta.scheduleId !== filter.scheduleId)
            continue;
        if (filter.instanceId !== undefined && meta.instanceId !== filter.instanceId)
            continue;
        if (search.length > 0) {
            const haystack = `${meta.workflowName} ${meta.status} ${meta.trigger} ${meta.startedAt}`.toLowerCase();
            const inNodes = run.nodes.some((node) => (typeof node.output === 'string' && node.output.toLowerCase().includes(search)) ||
                (typeof node.error === 'string' && node.error.toLowerCase().includes(search)));
            if (!haystack.includes(search) && !inNodes)
                continue;
        }
        out.push(meta);
    }
    return out;
}
/** Map a host graph-walker record onto the immutable run shape. */
function runFileFromRecord(record, doc, trigger, durationMs) {
    const kinds = new Map(doc.nodes.map((node) => [node.id, node]));
    return {
        runId: newRunId(),
        workflowName: record.name || doc.name || 'Untitled workflow',
        workflowKey: workflowKeyOf(record.name || doc.name || ''),
        ...(record.scheduleId === undefined ? {} : { scheduleId: record.scheduleId }),
        trigger,
        startedAt: record.startedAt,
        durationMs,
        status: record.status === 'error' ? 'error' : 'ok',
        failed: record.failed,
        doc,
        nodes: record.nodes.map((node) => ({
            id: node.id,
            kind: node.kind,
            ...(kinds.get(node.id)?.data.label === undefined ? {} : { label: kinds.get(node.id).data.label }),
            status: node.status === 'error' ? 'error' : 'ok',
            ms: node.ms,
            ...(node.output === undefined ? {} : { output: node.output }),
            ...(node.error === undefined ? {} : { error: node.error }),
            ...(node.logs === undefined ? {} : { logs: node.logs }),
        })),
        ...(record.value === undefined ? {} : { output: record.value }),
    };
}
/**
 * Outcome of the most recent runner-session bootstrap prompt. Recorded because
 * a swallowed failure there is indistinguishable from success: the session is
 * created and usable, it just never becomes visible in the sidebar.
 */
let lastBootstrap = null;
function settingsFile() {
    return join(dataDir(), 'settings.json');
}
function loadSettings() {
    const raw = readJson(settingsFile(), {});
    return {
        bindings: raw.bindings !== null && typeof raw.bindings === 'object' ? raw.bindings : {},
        ...(typeof raw.lastWorkspaceId === 'string' ? { lastWorkspaceId: raw.lastWorkspaceId } : {}),
        ...(typeof raw.defaultWorkspaceId === 'string' ? { defaultWorkspaceId: raw.defaultWorkspaceId } : {}),
    };
}
function saveSettings(settings) {
    writeJson(settingsFile(), settings);
}
/* ------------------------- default workspace ------------------------- */
/** Plugin-owned default workspace directory (inside plugin data, like DS-Bot's team workspace). */
function defaultWorkspaceDir() {
    return join(dataDir(), 'workspace');
}
function sameWorkspacePath(a, b) {
    const norm = (p) => {
        const trimmed = p.replace(/[\\/]+$/, '');
        return process.platform === 'win32' ? trimmed.replace(/\//g, '\\').toLowerCase() : trimmed;
    };
    return norm(a) === norm(b);
}
let defaultWorkspaceInFlight = null;
/**
 * Ensure the plugin-owned default workspace exists on disk and is registered in
 * the host's workspace registry (which makes it show in the DSH conversation
 * sidebar). Idempotent and safe to call concurrently.
 */
function ensureDefaultWorkspace(ctx) {
    if (defaultWorkspaceInFlight !== null)
        return defaultWorkspaceInFlight;
    const pending = (async () => {
        const registry = ctx.get('workspaceRegistry');
        if (registry === undefined)
            return undefined;
        const dir = defaultWorkspaceDir();
        try {
            mkdirSync(dir, { recursive: true });
        }
        catch {
            return undefined;
        }
        const settings = loadSettings();
        // Fast path: the remembered default workspace is still registered.
        if (settings.defaultWorkspaceId !== undefined) {
            const existing = registry.get(settings.defaultWorkspaceId);
            if (existing !== undefined) {
                try {
                    mkdirSync(existing.path ?? dir, { recursive: true });
                }
                catch {
                    /* keep the registered workspace even if mkdir fails */
                }
                return existing;
            }
        }
        let workspace;
        if (typeof registry.resolveByPath === 'function') {
            try {
                workspace = await registry.resolveByPath(dir);
            }
            catch {
                workspace = undefined;
            }
        }
        if (workspace === undefined) {
            let list = [];
            try {
                list = registry.list();
            }
            catch {
                list = [];
            }
            workspace = list.find((w) => typeof w.path === 'string' && sameWorkspacePath(w.path, dir));
        }
        if (workspace === undefined) {
            if (typeof registry.create !== 'function')
                return undefined;
            workspace = await registry.create(dir, 'DSH 工作流');
        }
        if (workspace !== undefined) {
            const next = loadSettings();
            if (next.defaultWorkspaceId !== workspace.id) {
                next.defaultWorkspaceId = workspace.id;
                if (next.lastWorkspaceId === undefined)
                    next.lastWorkspaceId = workspace.id;
                saveSettings(next);
            }
        }
        return workspace;
    })()
        .catch((error) => {
        console.info(`[dsh-workflow] default workspace unavailable: ${String(error)}`);
        return undefined;
    });
    defaultWorkspaceInFlight = pending;
    void pending.then(() => {
        if (defaultWorkspaceInFlight === pending)
            defaultWorkspaceInFlight = null;
    });
    return pending;
}
/** Display name of a Workspace's runner session; also its sidebar row title. */
function runnerTitle(workspace) {
    return `DSH 工作流运行会话 · ${workspace.title}`;
}
/**
 * Resolve which Workspace a run belongs to: the request's own choice, else the
 * last one used, else the first registered Workspace (reported as a fallback so
 * the caller can show it). Never invents a Workspace that does not exist.
 */
function resolveWorkspace(ctx, requested) {
    const registry = ctx.get('workspaceRegistry');
    if (registry === undefined)
        throw new Error('workspaceRegistry unavailable on this host');
    const list = registry.list();
    if (list.length === 0)
        throw new Error('no Workspace registered: add one in the sidebar first');
    const requestedId = typeof requested === 'string' && requested.length > 0 ? requested : undefined;
    if (requestedId !== undefined) {
        const found = list.find((w) => w.id === requestedId);
        if (found === undefined)
            throw new Error(`Workspace not found: ${requestedId}`);
        return { workspace: found, usedFallback: false };
    }
    const settings = loadSettings();
    if (settings.defaultWorkspaceId !== undefined) {
        const defaultWs = list.find((w) => w.id === settings.defaultWorkspaceId);
        if (defaultWs !== undefined)
            return { workspace: defaultWs, usedFallback: true };
    }
    const lastId = settings.lastWorkspaceId;
    const remembered = lastId === undefined ? undefined : list.find((w) => w.id === lastId);
    if (remembered !== undefined)
        return { workspace: remembered, usedFallback: true };
    return { workspace: list[0], usedFallback: true };
}
/**
 * Sessions the user archived.
 *
 * There is no read-only accessor for this on the public workspace surface: the
 * only calls that return the set are the archive/unarchive MUTATIONS, the
 * `workspaceController.follow()` stream that publishes it does not drive from a
 * host plugin context, and `sessionController.list` does NOT filter archived
 * rows (measured: archived sids still appear there). The durable storage unit
 * holds it as plain JSON, so the canvas reads that — read-only, and `undefined`
 * when the file is missing or shaped differently, which callers treat as
 * "unknown, keep the binding" rather than "archived".
 */
function archivedSessionIds() {
    const file = join(dshHome(), 'storages', 'workspace.json');
    const raw = readJson(file, {});
    const ids = raw?.global?.archivedSessionIds;
    if (!Array.isArray(ids))
        return undefined;
    return new Set(ids.map((id) => String(id)));
}
async function runnerState(ctx, workspace) {
    const binding = loadSettings().bindings[workspace.id];
    if (binding === undefined)
        return { workspace, live: false };
    const agents = ctx.get('agents');
    const live = agents?.get(binding.sessionId) !== undefined;
    const archived = archivedSessionIds()?.has(binding.sessionId) === true;
    return { workspace, binding, live, archived };
}
/**
 * Ensure the Workspace has a usable runner session, creating one when there is
 * none, when the user archived it, or when its agent can no longer be revived.
 *
 * The session is created through `sessionController.create({ workspaceId })`,
 * the only API that ACCOUNTS it to the Workspace (and therefore lists it in the
 * sidebar); `agents.resume` revives it after a host restart. A live agent is
 * reused as-is: the delegation seam requires the exact live parent instance.
 */
async function ensureRunner(ctx, requestedWorkspaceId) {
    const { workspace, usedFallback } = resolveWorkspace(ctx, requestedWorkspaceId);
    const settings = loadSettings();
    const controller = ctx.get('sessionController');
    const agents = ctx.get('agents');
    if (agents === undefined)
        throw new Error('ctx.agents unavailable on this host');
    const remember = (sessionId, title) => {
        const previous = settings.bindings[workspace.id];
        settings.bindings[workspace.id] = {
            sessionId,
            title,
            // Keep the original creation time when this is the same session, so the
            // binding records when the runner was created, not when it was last used.
            createdAt: previous !== undefined && previous.sessionId === sessionId
                ? previous.createdAt
                : new Date().toISOString(),
        };
        settings.lastWorkspaceId = workspace.id;
        saveSettings(settings);
    };
    const existing = settings.bindings[workspace.id];
    if (existing !== undefined) {
        // An archived runner session is the user asking for a fresh one. The
        // `list()` row cannot tell us that (see `archivedSessionIds`), so the
        // archive set is the signal.
        const archived = archivedSessionIds()?.has(existing.sessionId) === true;
        if (!archived) {
            const live = agents.get(existing.sessionId);
            if (live !== undefined) {
                remember(existing.sessionId, existing.title);
                return { sessionId: existing.sessionId, workspace, agent: live, created: false, usedFallback };
            }
            // `resolveAgent` is the controller's own "live or resume" path, so it
            // keeps one write handle per session; `agents.resume` is the supported
            // fallback on hosts without it (it refuses a session another handle owns).
            try {
                const resolved = await controller?.resolveAgent?.(existing.sessionId);
                if (resolved?.agent !== undefined) {
                    remember(existing.sessionId, existing.title);
                    return {
                        sessionId: existing.sessionId,
                        workspace,
                        agent: resolved.agent,
                        created: false,
                        usedFallback,
                    };
                }
            }
            catch {
                // fall through to the agent registry
            }
            try {
                const handle = await agents.resume({ resumeSessionId: existing.sessionId });
                remember(existing.sessionId, existing.title);
                return { sessionId: existing.sessionId, workspace, agent: handle.agent, created: false, usedFallback };
            }
            catch {
                // Not revivable (deleted, or owned by another live handle): rebuild.
            }
        }
    }
    if (controller === undefined)
        throw new Error('sessionController unavailable on this host');
    const created = await controller.create({ workspaceId: workspace.id });
    const title = runnerTitle(workspace);
    try {
        await controller.rename({ sessionId: created.sessionId, title });
    }
    catch {
        /* the title is cosmetic; the binding does not depend on it */
    }
    remember(created.sessionId, title);
    const agent = agents.get(created.sessionId);
    if (agent === undefined)
        throw new Error(`runner session ${created.sessionId} was created but has no live agent`);
    // A brand-new session has no messages, and a message-less ("blank") session is
    // not rendered by the sidebar's Workspace grouping — the row the user is
    // supposed to see and archive would never appear. One short bootstrap prompt
    // gives it a single tiny turn so the row exists; the pinned title survives,
    // because `rename` supersedes later automatic titling. Fire-and-forget: the
    // workflow run does not wait for it, but the outcome is recorded (see
    // `lastBootstrap`) instead of being swallowed, because a silent failure here
    // looks exactly like success until the user notices the missing row.
    const promptRequest = {
        requestId: `dsh-workflow-runner-${Date.now().toString(36)}`,
        sessionId: created.sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: 'DSH 工作流运行会话已就绪，请只回复：收到。' }],
    };
    if (typeof controller.prompt !== 'function') {
        lastBootstrap = { at: new Date().toISOString(), ok: false, error: 'host has no sessionController.prompt' };
    }
    else {
        void controller
            .prompt(promptRequest, AbortSignal.timeout(120_000))
            .then(() => {
            lastBootstrap = { at: new Date().toISOString(), ok: true };
        })
            .catch((err) => {
            lastBootstrap = {
                at: new Date().toISOString(),
                ok: false,
                error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
            };
        });
    }
    return { sessionId: created.sessionId, workspace, agent, created: true, usedFallback };
}
/** Match one 5-field cron expression against a local date (minute precision). */
function parseCronField(field, min, max) {
    const parts = field.split(',').map((s) => s.trim()).filter(Boolean);
    const checks = [];
    for (const part of parts) {
        const m = part.match(/^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/);
        if (!m)
            continue;
        const star = m[1] === '*';
        const lo = star ? min : parseInt(m[1], 10);
        const hi = m[2] !== undefined ? parseInt(m[2], 10) : (star ? max : parseInt(m[1], 10));
        const step = m[3] !== undefined ? parseInt(m[3], 10) : 1;
        const start = star ? min : lo;
        checks.push((v) => v >= lo && v <= hi && ((v - start) % step) === 0);
    }
    if (checks.length === 0)
        return () => true;
    return (v) => checks.some((c) => c(v));
}
/* --------------- host graph walker (mirrors the client Run loop) --------------- */
function evalExprHost(expr, result) {
    try {
        // eslint-disable-next-line no-new-func
        return new Function('result', `"use strict"; return (${expr});`)(result);
    }
    catch {
        return undefined;
    }
}
function evalConditionHost(expr, result) {
    return Boolean(evalExprHost(expr, result));
}
function renderTemplateHost(template, vars) {
    return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => {
        const v = vars[k];
        return v === undefined ? m : typeof v === 'object' ? JSON.stringify(v) : String(v);
    });
}
/** Parse a node's `"provider|model"` route into subagent `agentOptions`. */
function parseAgentOptions(model) {
    if (!model)
        return undefined;
    const i = model.indexOf('|');
    if (i <= 0)
        return undefined;
    const provider = model.slice(0, i);
    const m = model.slice(i + 1);
    return provider && m ? { provider, model: m } : undefined;
}
/**
 * Execute a full workflow document as a graph (branching + loop/while), so a
 * scheduled run behaves like a manual Run. Returns a {@link RunRecord} with
 * one entry per executed node.
 */
async function runDocumentGraph(ctx, doc, initialInput) {
    const docNodes = Array.isArray(doc?.nodes) ? doc.nodes : [];
    const docEdges = Array.isArray(doc?.edges) ? doc.edges : [];
    const byId = new Map(docNodes.map((n) => [n.id, n]));
    const edgesFrom = (id) => docEdges.filter((e) => e.source === id);
    const records = new Map();
    const visited = new Set();
    let budget = 0;
    let ran = false;
    let lastOutput = typeof initialInput === 'string' ? initialInput : '';
    const recFor = (id) => {
        let r = records.get(id);
        if (!r) {
            r = { id, kind: String(byId.get(id)?.data.kind ?? ''), status: 'skipped', ms: 0 };
            records.set(id, r);
        }
        return r;
    };
    // Run one loop/while body iteration (fresh visited per iteration; `stopAt`
    // ends the sub-walk when control flows back to the loop node).
    const runLoopBody = async (iterateId, loopId, input) => {
        if (!iterateId)
            return input;
        const bodyVisited = new Set(visited);
        return await executeNode(iterateId, input, bodyVisited, loopId);
    };
    const executeNode = async (id, input, ctxVisited, stopAt) => {
        if (!byId.has(id))
            return input;
        if (id === stopAt)
            return input;
        if (ctxVisited.has(id))
            return input;
        ctxVisited.add(id);
        ran = true;
        budget += 1;
        if (budget > 100_000)
            throw new Error('超过运行步数上限（可能死循环）');
        const n = byId.get(id);
        const d = n.data;
        const rec = recFor(id);
        const t0 = Date.now();
        const setRec = (patch) => {
            Object.assign(rec, patch);
            rec.ms = Date.now() - t0;
        };
        const onError = d.onError === 'continue' ? 'continue' : 'stop';
        // Per-node retry: `retries` extra attempts on a node failure (not on a
        // downstream error, and never on the budget guard).
        const parseCount = (raw, max) => {
            const value = Number.parseInt(raw ?? '', 10);
            return Number.isFinite(value) && value > 0 ? Math.min(max, value) : 0;
        };
        const retries = parseCount(d.retries, 5);
        const retryDelayMs = parseCount(d.retryDelayMs, 10_000);
        const attempts = [];
        /** Marks a failure of this node itself, so it can be retried. */
        class NodeFailure extends Error {
        }
        const fanOut = async (value) => {
            let last = value;
            for (const e of edgesFrom(id))
                last = await executeNode(e.target, value, ctxVisited, stopAt);
            return last;
        };
        const attemptOnce = async () => {
            if (d.kind === 'trigger' || d.kind === 'schedule' || d.kind === 'listen') {
                // A listen entry carries the event line that fired it; everything else
                // starts from the node's own text.
                const value = d.kind === 'listen' && typeof initialInput === 'string' && initialInput !== ''
                    ? initialInput
                    : (d.text ?? '');
                setRec({ status: 'ok', output: value });
                return await fanOut(value);
            }
            else if (d.kind === 'code') {
                let nodeError;
                let val = '';
                let logs = [];
                const ts = makeTimeoutSignal(d.timeout);
                try {
                    const scriptResult = await runScriptCode(d.code ?? '', input, ts.signal);
                    val = typeof scriptResult.value === 'string' ? scriptResult.value : '';
                    logs = scriptResult.logs ?? [];
                    nodeError = scriptResult.error?.message;
                }
                catch (err) {
                    nodeError = err instanceof Error ? err.message : String(err);
                }
                finally {
                    ts.clear();
                }
                setRec({ status: nodeError ? 'error' : 'ok', output: val, logs, error: nodeError });
                if (nodeError)
                    throw new NodeFailure(nodeError);
                lastOutput = val || logs.join('\n');
                return await fanOut(val || logs.join('\n'));
            }
            else if (d.kind === 'agent') {
                const received = input;
                const prompt = [received, d.prompt ?? ''].map((s) => s.trim()).filter(Boolean).join('\n\n');
                const agents = ctx.get('agents');
                const subagents = ctx.get('subagents');
                let nodeError;
                let out = '';
                const ts = makeTimeoutSignal(d.timeout);
                try {
                    if (!agents || !subagents)
                        nodeError = 'subagent services unavailable on this host';
                    else {
                        // Scheduled runs have no UI: the workspace comes from the saved
                        // document (or the default/last one used), never from a live root agent.
                        if (typeof doc.executionWorkspaceId !== 'string' || doc.executionWorkspaceId === '') {
                            await ensureDefaultWorkspace(ctx);
                        }
                        const runner = await ensureRunner(ctx, doc.executionWorkspaceId);
                        const delegated = await delegateToSubagent(subagents, runner.agent, prompt, d.label ?? 'workflow-agent', parseAgentOptions(d.model), ts.signal);
                        nodeError = delegated.error;
                        out = delegated.output;
                    }
                }
                catch (err) {
                    nodeError = err instanceof Error ? err.message : String(err);
                }
                finally {
                    ts.clear();
                }
                setRec({ status: nodeError ? 'error' : 'ok', output: out, error: nodeError });
                if (nodeError)
                    throw new NodeFailure(nodeError);
                lastOutput = out;
                return await fanOut(out);
            }
            else if (d.kind === 'output') {
                const template = (d.template ?? '').trim() ? d.template : '{{result}}';
                const rendered = renderTemplateHost(template, { result: input });
                setRec({ status: 'ok', output: rendered });
                lastOutput = rendered;
                return await fanOut(rendered);
            }
            else if (d.kind === 'if') {
                const ok = evalConditionHost(d.condition ?? '', input);
                setRec({ status: 'ok', output: String(ok) });
                const want = ok ? 'true' : 'false';
                const edge = edgesFrom(id).find((e) => (e.sourceHandle ?? 'true') === want);
                if (edge)
                    return await executeNode(edge.target, input, ctxVisited, stopAt);
                return input;
            }
            else if (d.kind === 'switch') {
                const val = evalExprHost(d.condition ?? '', input);
                setRec({ status: 'ok', output: String(val) });
                const cases = (d.cases ?? '').split(',').map((s) => s.trim()).filter(Boolean);
                const sval = String(val);
                let edge = edgesFrom(id).find((e) => e.sourceHandle && cases.includes(e.sourceHandle) && e.sourceHandle === sval);
                if (!edge)
                    edge = edgesFrom(id).find((e) => e.sourceHandle === 'default');
                if (edge)
                    return await executeNode(edge.target, input, ctxVisited, stopAt);
                return input;
            }
            else if (d.kind === 'loop' || d.kind === 'while') {
                const value = await runLoopOrWhile(id, d, input);
                setRec({ status: 'ok', output: value });
                lastOutput = value;
                const doneEdge = edgesFrom(id).find((e) => e.sourceHandle === 'done' || (!e.sourceHandle && e.sourceHandle !== 'iterate'));
                if (doneEdge)
                    return await executeNode(doneEdge.target, value, ctxVisited, stopAt);
                return value;
            }
            return input;
        };
        for (let attempt = 1; attempt <= retries + 1; attempt++) {
            const startedAt = Date.now();
            try {
                const value = await attemptOnce();
                if (attempts.length > 0)
                    setRec({ attempts });
                return value;
            }
            catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                if (!(err instanceof NodeFailure)) {
                    // Downstream or guard errors are not this node's fault: never retried.
                    setRec({ status: 'error', error: message });
                    if (attempts.length > 0)
                        setRec({ attempts });
                    return input;
                }
                attempts.push({ attempt, status: 'error', ms: Date.now() - startedAt, error: message });
                if (attempt <= retries) {
                    if (retryDelayMs > 0)
                        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
                    continue;
                }
                setRec({ attempts });
                if (onError === 'continue')
                    return await fanOut('');
                return input;
            }
        }
        return input;
    };
    const runLoopOrWhile = async (id, d, input) => {
        const loopId = id;
        const iterateEdge = edgesFrom(id).find((e) => e.sourceHandle === 'iterate');
        const maxIters = parseInt(d.maxIters ?? '', 10) || 100;
        const collect = Boolean(d.collect);
        const results = [];
        let count = 0;
        if (d.kind === 'loop') {
            let items = [];
            if ((d.mode ?? 'items') === 'count') {
                const c = parseInt(d.count ?? '', 10) || 0;
                items = Array.from({ length: c }, (_, i) => String(i + 1));
            }
            else {
                const arr = evalExprHost(d.itemsExpr ?? '', input);
                items = Array.isArray(arr) ? arr : [];
            }
            for (const it of items) {
                if (count >= maxIters)
                    break;
                count += 1;
                const item = typeof it === 'string' ? it : JSON.stringify(it);
                const r = await runLoopBody(iterateEdge?.target ?? '', loopId, item);
                if (collect)
                    results.push(r);
            }
            return collect ? JSON.stringify(results) : String(results.length ? results[results.length - 1] : input);
        }
        let cond = input;
        while (true) {
            if (count >= maxIters)
                break;
            const ok = evalConditionHost(d.condition ?? '', cond);
            if (!ok)
                break;
            count += 1;
            const r = await runLoopBody(iterateEdge?.target ?? '', loopId, cond);
            cond = r;
            if (collect)
                results.push(r);
        }
        return collect ? JSON.stringify(results) : String(cond);
    };
    const startIds = docNodes
        .filter((n) => n.data.kind === 'trigger' || n.data.kind === 'schedule' || n.data.kind === 'listen')
        .map((n) => n.id);
    const starts = startIds.length > 0 ? startIds : docNodes.map((n) => n.id);
    for (const sid of starts)
        await executeNode(sid, '', visited);
    if (!ran && records.size === 0) {
        const rec = { id: '', kind: 'none', status: 'ok', output: 'no runnable nodes', ms: 0 };
        records.set('__none__', rec);
    }
    const nodes = [...records.values()];
    const failed = nodes.filter((n) => n.status === 'error').length;
    return {
        id: `run-${Date.now().toString(36)}`,
        name: '',
        startedAt: new Date().toISOString(),
        nodeCount: nodes.length,
        status: failed === 0 ? 'ok' : 'error',
        failed,
        value: lastOutput,
        nodes,
    };
}
/* ------------------------------ workflow instances ------------------------------ */
function runTriggerOf(trigger) {
    if (trigger === 'schedule')
        return 'cron';
    if (trigger === 'listen')
        return 'listen';
    return 'manual';
}
function instanceInputString(input) {
    if (typeof input === 'string')
        return input;
    if (input === undefined || input === null)
        return '';
    try {
        return JSON.stringify(input);
    }
    catch {
        return String(input);
    }
}
/** Build (but do not persist) a fresh idle instance with a frozen definition snapshot. */
function buildInstance(input) {
    const id = newInstanceId();
    const now = new Date().toISOString();
    const workflowName = (input.workflowName ?? '').trim() ||
        (typeof input.doc.name === 'string' && input.doc.name.trim() ? input.doc.name.trim() : 'Untitled workflow');
    const snapshot = cloneDefinitionSnapshot(input.doc);
    const instance = {
        id,
        name: nextInstanceName(input.name),
        ...(input.workflowId === undefined ? {} : { workflowId: input.workflowId }),
        workflowName,
        definitionSnapshot: snapshot,
        trigger: input.trigger,
        ...(input.sourceRef === undefined ? {} : { sourceRef: input.sourceRef }),
        workspaceId: input.workspaceId ?? null,
        ...(input.input === undefined ? {} : { input: input.input }),
        createdBy: input.createdBy ?? 'local-user',
        createdAt: now,
        updatedAt: now,
        revision: 1,
        status: 'idle',
        currentNodeIds: [],
        nodeStates: initialNodeStates(snapshot),
        events: [],
    };
    snapshotReviewGatePresets(instance);
    appendEvent(instance, 'instance/created', {
        data: {
            trigger: instance.trigger,
            ...(instance.sourceRef === undefined ? {} : { sourceRef: instance.sourceRef }),
            ...(instance.workflowId === undefined ? {} : { workflowId: instance.workflowId }),
            workflowName: instance.workflowName,
        },
    });
    return instance;
}
const instanceRuntimes = new Map();
const INSTANCE_LISTENER_QUEUE_LIMIT = 10;
const INSTANCE_LISTENER_LOG_LINES = 80;
function isInstanceRuntimeNode(node) {
    const kind = node.data?.kind;
    return kind === 'schedule' || kind === 'listen';
}
function instanceRuntimeCwd(ctx, instance) {
    const registry = ctx.get('workspaceRegistry');
    const id = instance.workspaceId ?? instance.definitionSnapshot.executionWorkspaceId;
    if (registry !== undefined && typeof id === 'string') {
        const workspace = registry.list().find((w) => w.id === id);
        if (workspace?.path)
            return workspace.path;
    }
    return process.cwd();
}
function stopInstanceRuntime(instanceId) {
    const runtime = instanceRuntimes.get(instanceId);
    if (runtime === undefined)
        return;
    instanceRuntimes.delete(instanceId);
    for (const timer of runtime.timers)
        clearTimeout(timer);
    runtime.timers.clear();
    for (const listener of runtime.listeners.values()) {
        listener.stopping = true;
        listener.queue = [];
        const pid = listener.child?.pid;
        listener.child = undefined;
        if (pid !== undefined)
            killProcessTree(pid);
    }
    runtime.listeners.clear();
}
async function markInstanceRuntimeNodeError(instanceId, nodeId, message) {
    await withInstanceLock(instanceId, async () => {
        const instance = readInstance(instanceId);
        if (instance === undefined || instance.status !== 'running')
            return;
        const prev = instance.nodeStates[nodeId] ?? { status: 'pending' };
        instance.nodeStates[nodeId] = { ...prev, status: 'failed', error: message };
        instance.updatedAt = new Date().toISOString();
        instance.revision += 1;
        appendEvent(instance, 'node/failed', { nodeId, data: { error: message } });
        writeInstance(instance);
    }).catch(() => {
        /* runtime bookkeeping is best-effort */
    });
}
function armInstanceSchedule(runtime, nodeId, cron, text) {
    const scheduleNext = () => {
        if (!instanceRuntimes.has(runtime.instanceId))
            return;
        const next = nextCronFire(cron, new Date());
        if (next === null) {
            void markInstanceRuntimeNodeError(runtime.instanceId, nodeId, `无效的 Cron 表达式：${cron}`);
            return;
        }
        const delay = Math.min(Math.max(0, next.getTime() - Date.now()), MAX_TIMER_DELAY_MS);
        const timer = setTimeout(() => {
            runtime.timers.delete(timer);
            if (!instanceRuntimes.has(runtime.instanceId))
                return;
            void enqueueInstanceRuntimeFire(runtime, nodeId, text, 'schedule');
            scheduleNext();
        }, delay);
        timer.unref?.();
        runtime.timers.add(timer);
    };
    scheduleNext();
}
function enqueueInstanceRuntimeFire(runtime, nodeId, input, trigger) {
    const next = runtime.chain
        .then(() => runInstanceRuntimeEvent(runtime, nodeId, input, trigger))
        .catch((error) => {
        console.info(`[dsh-workflow] instance runtime event failed: ${String(error)}`);
    });
    runtime.chain = next;
    return next;
}
function handleInstanceListenerLine(runtime, listener, line) {
    if (listener.stopping)
        return;
    const text = line.trim();
    if (text === '')
        return;
    const now = Date.now();
    if (listener.minIntervalMs > 0 && now - listener.lastEnqueueAt < listener.minIntervalMs && listener.queue.length > 0) {
        listener.queue[listener.queue.length - 1] = text;
        listener.lastEnqueueAt = now;
        return;
    }
    listener.lastEnqueueAt = now;
    if (listener.queue.length >= INSTANCE_LISTENER_QUEUE_LIMIT)
        listener.queue.shift();
    listener.queue.push(text);
    drainInstanceListener(runtime, listener);
}
function drainInstanceListener(runtime, listener) {
    if (listener.inflight || listener.stopping)
        return;
    const next = listener.queue.shift();
    if (next === undefined)
        return;
    listener.inflight = true;
    void enqueueInstanceRuntimeFire(runtime, listener.nodeId, next, 'listen').finally(() => {
        listener.inflight = false;
        if (!listener.stopping)
            drainInstanceListener(runtime, listener);
    });
}
function onInstanceListenerExit(runtime, listener, code, signal) {
    const wasStopping = listener.stopping;
    listener.child = undefined;
    if (wasStopping)
        return;
    void (async () => {
        runtime.listeners.delete(listener.nodeId);
        let becameDead = false;
        await withInstanceLock(runtime.instanceId, async () => {
            const instance = readInstance(runtime.instanceId);
            if (instance === undefined || instance.status !== 'running')
                return;
            const message = code === 0 ? '监听进程已退出' : `监听进程异常退出（码 ${code ?? signal ?? '?'}）`;
            const prev = instance.nodeStates[listener.nodeId] ?? { status: 'pending' };
            instance.nodeStates[listener.nodeId] = { ...prev, status: 'failed', error: message };
            instance.updatedAt = new Date().toISOString();
            instance.revision += 1;
            appendEvent(instance, 'node/failed', { nodeId: listener.nodeId, data: { error: message } });
            if (runtime.listeners.size === 0 && runtime.timers.size === 0) {
                becameDead = true;
                instance.status = 'failed';
                instance.currentNodeIds = [];
                appendEvent(instance, 'instance/failed', { data: { error: '定时/监听运行时已全部退出' } });
            }
            writeInstance(instance);
        }).catch(() => {
            /* runtime bookkeeping is best-effort */
        });
        if (becameDead)
            stopInstanceRuntime(runtime.instanceId);
    })();
}
async function startInstanceListener(ctx, runtime, instance, node) {
    const code = typeof node.data.code === 'string' ? node.data.code : '';
    if (code.trim() === '')
        throw new Error('监听代码是空的');
    const rawInterval = parseInt(String(node.data.minIntervalMs ?? '500'), 10);
    const minIntervalMs = Math.min(60_000, Math.max(0, Number.isFinite(rawInterval) ? rawInterval : 500));
    const listener = {
        nodeId: node.id,
        label: node.data.label,
        stopping: false,
        queue: [],
        inflight: false,
        minIntervalMs,
        lastEnqueueAt: 0,
        logs: [],
    };
    const child = await spawnScriptProgram(code, instanceRuntimeCwd(ctx, instance), (line) => handleInstanceListenerLine(runtime, listener, line), (line) => {
        const text = line.trimEnd();
        if (text === '')
            return;
        listener.logs.push(text.slice(0, 2000));
        if (listener.logs.length > INSTANCE_LISTENER_LOG_LINES)
            listener.logs.splice(0, listener.logs.length - INSTANCE_LISTENER_LOG_LINES);
    });
    listener.child = child;
    runtime.listeners.set(node.id, listener);
    child.on('exit', (exitCode, signal) => onInstanceListenerExit(runtime, listener, exitCode, signal));
}
async function runInstanceRuntimeEvent(runtime, nodeId, input, trigger) {
    if (!instanceRuntimes.has(runtime.instanceId))
        return;
    await withInstanceLock(runtime.instanceId, async () => {
        const instance = readInstance(runtime.instanceId);
        if (instance === undefined || instance.status !== 'running')
            return;
        const doc = runtime.doc;
        const startedMs = Date.now();
        let record;
        try {
            record = await runDocumentGraph(runtime.ctx, doc, input);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            instance.updatedAt = new Date().toISOString();
            instance.revision += 1;
            appendEvent(instance, 'instance/runtime_error', { nodeId, data: { error: message } });
            writeInstance(instance);
            return;
        }
        const durationMs = Date.now() - startedMs;
        const runFile = runFileFromRecord(record, doc, trigger === 'schedule' ? 'cron' : 'listen', durationMs);
        runFile.instanceId = instance.id;
        runFile.runKind = 'instance';
        if (instance.workflowId !== undefined)
            runFile.workflowId = instance.workflowId;
        runFile.nodeId = nodeId;
        persistRun(runFile);
        const byId = new Map(record.nodes.map((n) => [n.id, n]));
        for (const node of doc.nodes) {
            const prev = instance.nodeStates[node.id] ?? { status: 'pending' };
            const rec = byId.get(node.id);
            if (isInstanceRuntimeNode(node)) {
                const next = { ...prev, status: 'working' };
                if (rec?.status === 'error')
                    next.error = rec.error ?? '运行失败';
                else
                    delete next.error;
                if (rec !== undefined)
                    next.lastRunId = runFile.runId;
                instance.nodeStates[node.id] = next;
                continue;
            }
            if (rec === undefined) {
                const next = { ...prev, status: 'skipped' };
                delete next.error;
                delete next.lastRunId;
                instance.nodeStates[node.id] = next;
                continue;
            }
            if (rec.status === 'error') {
                instance.nodeStates[node.id] = {
                    ...prev,
                    status: 'failed',
                    ...(rec.error === undefined ? {} : { error: rec.error }),
                    lastRunId: runFile.runId,
                };
                appendEvent(instance, 'node/failed', { nodeId: node.id, data: { kind: rec.kind, error: rec.error ?? '' } });
            }
            else {
                const next = { ...prev, status: 'approved', lastRunId: runFile.runId };
                delete next.error;
                instance.nodeStates[node.id] = next;
                appendEvent(instance, 'node/completed', {
                    nodeId: node.id,
                    data: { kind: rec.kind, status: rec.status, ms: rec.ms, runId: runFile.runId },
                });
            }
        }
        instance.currentNodeIds = doc.nodes.filter(isInstanceRuntimeNode).map((n) => n.id);
        instance.status = 'running';
        instance.updatedAt = new Date().toISOString();
        instance.revision += 1;
        appendEvent(instance, 'instance/runtime_event', {
            nodeId,
            data: { trigger, runId: runFile.runId, status: record.status },
        });
        writeInstance(instance);
    });
}
async function startInstanceRuntimeLocked(ctx, instance, runtimeNodes) {
    stopInstanceRuntime(instance.id);
    const doc = instance.definitionSnapshot;
    const runtime = {
        instanceId: instance.id,
        ctx,
        doc,
        timers: new Set(),
        listeners: new Map(),
        chain: Promise.resolve(),
    };
    instanceRuntimes.set(instance.id, runtime);
    instance.status = 'running';
    instance.updatedAt = new Date().toISOString();
    instance.revision += 1;
    instance.currentNodeIds = runtimeNodes.map((n) => n.id);
    for (const node of runtimeNodes) {
        const prev = instance.nodeStates[node.id] ?? { status: 'pending' };
        const next = { ...prev, status: 'working' };
        delete next.error;
        instance.nodeStates[node.id] = next;
    }
    appendEvent(instance, 'instance/runtime_started', {
        data: { nodes: runtimeNodes.map((n) => ({ id: n.id, kind: n.data.kind, label: n.data.label })) },
    });
    const errors = [];
    for (const node of runtimeNodes) {
        try {
            if (node.data.kind === 'schedule') {
                const cron = typeof node.data.cron === 'string' ? node.data.cron.trim() : '';
                if (cron === '')
                    throw new Error('Cron 表达式为空');
                if (nextCronFire(cron, new Date()) === null)
                    throw new Error(`无效的 Cron 表达式：${cron}`);
                armInstanceSchedule(runtime, node.id, cron, typeof node.data.text === 'string' ? node.data.text : '');
            }
            else if (node.data.kind === 'listen') {
                await startInstanceListener(ctx, runtime, instance, node);
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            errors.push(`${node.data.label}: ${message}`);
            const prev = instance.nodeStates[node.id] ?? { status: 'pending' };
            instance.nodeStates[node.id] = { ...prev, status: 'failed', error: message };
            appendEvent(instance, 'node/failed', { nodeId: node.id, data: { error: message } });
        }
    }
    if (runtime.listeners.size === 0 && runtime.timers.size === 0) {
        stopInstanceRuntime(instance.id);
        instance.status = 'failed';
        instance.currentNodeIds = [];
        instance.updatedAt = new Date().toISOString();
        instance.revision += 1;
        appendEvent(instance, 'instance/failed', {
            data: { error: errors.length > 0 ? errors.join('；') : '没有可用的定时/监听运行时' },
        });
        writeInstance(instance);
        pruneInstances();
        return instance;
    }
    writeInstance(instance);
    return instance;
}
/**
 * Advance one instance inside its lock. When the frozen definition contains a
 * schedule or listen node it enters a long-running runtime instead of a
 * one-shot graph walk: schedules are armed and listener processes started
 * against this instance, and the instance stays `running` until stopped.
 */
async function advanceInstanceLocked(ctx, instance) {
    if (instance.status === 'running' || instance.status === 'waiting')
        return instance;
    const doc = instance.definitionSnapshot;
    const runtimeNodes = doc.nodes.filter(isInstanceRuntimeNode);
    if (runtimeNodes.length > 0)
        return startInstanceRuntimeLocked(ctx, instance, runtimeNodes);
    if (doc.nodes.some(isReviewGateNode))
        return startReviewGateLocked(ctx, instance);
    instance.status = 'running';
    instance.updatedAt = new Date().toISOString();
    instance.revision += 1;
    // Root/frontier: entry nodes by the existing graph convention (triggers, or all nodes).
    const rootNodes = doc.nodes.filter((n) => n.data.kind === 'trigger' || n.data.kind === 'schedule' || n.data.kind === 'listen');
    const entryIds = rootNodes.length > 0 ? rootNodes.map((n) => n.id) : doc.nodes.map((n) => n.id);
    instance.currentNodeIds = entryIds;
    writeInstance(instance);
    const startedMs = Date.now();
    let record;
    try {
        record = await runDocumentGraph(ctx, doc, instanceInputString(instance.input));
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        instance.status = 'failed';
        instance.currentNodeIds = [];
        instance.updatedAt = new Date().toISOString();
        instance.revision += 1;
        appendEvent(instance, 'instance/failed', { data: { error: message } });
        writeInstance(instance);
        pruneInstances();
        return instance;
    }
    const durationMs = Date.now() - startedMs;
    const runFile = runFileFromRecord(record, doc, runTriggerOf(instance.trigger), durationMs);
    runFile.instanceId = instance.id;
    runFile.runKind = 'instance';
    if (instance.workflowId !== undefined)
        runFile.workflowId = instance.workflowId;
    if (instance.sourceRef?.scheduleId !== undefined)
        runFile.scheduleId = instance.sourceRef.scheduleId;
    if (instance.sourceRef?.listenerNodeId !== undefined)
        runFile.nodeId = instance.sourceRef.listenerNodeId;
    persistRun(runFile);
    const byId = new Map(record.nodes.map((n) => [n.id, n]));
    for (const node of doc.nodes) {
        const prev = instance.nodeStates[node.id] ?? { status: 'pending' };
        const rec = byId.get(node.id);
        if (rec === undefined) {
            const next = { ...prev, status: 'skipped' };
            delete next.error;
            delete next.lastRunId;
            instance.nodeStates[node.id] = next;
            continue;
        }
        if (rec.status === 'error') {
            instance.nodeStates[node.id] = { ...prev, status: 'failed', ...(rec.error === undefined ? {} : { error: rec.error }), lastRunId: runFile.runId };
            appendEvent(instance, 'node/failed', {
                nodeId: node.id,
                data: { kind: rec.kind, error: rec.error ?? '' },
            });
        }
        else {
            const next = { ...prev, status: 'approved', lastRunId: runFile.runId };
            delete next.error;
            instance.nodeStates[node.id] = next;
            appendEvent(instance, 'node/completed', {
                nodeId: node.id,
                data: { kind: rec.kind, status: rec.status, ms: rec.ms, runId: runFile.runId },
            });
        }
    }
    instance.currentNodeIds = [];
    instance.status = record.status === 'error' ? 'failed' : 'succeeded';
    instance.updatedAt = new Date().toISOString();
    instance.revision += 1;
    if (instance.status === 'failed') {
        appendEvent(instance, 'instance/failed', {
            data: { error: `${record.failed} node(s) failed`, runId: runFile.runId },
        });
    }
    else {
        appendEvent(instance, 'instance/succeeded', { data: { runId: runFile.runId } });
    }
    writeInstance(instance);
    pruneInstances();
    return instance;
}
/** Create + persist one idle instance (never auto-runs; user starts it explicitly). */
function createInstanceRecord(input) {
    const instance = buildInstance(input);
    writeInstance(instance);
    return instance;
}
/**
 * Startup recovery: waiting instances stay resumable; an instance left
 * `running` by a dead host is marked failed (no automatic retry to avoid
 * duplicated side effects).
 */
function recoverInstances() {
    for (const instance of listInstanceRecords()) {
        if (instance.status !== 'running')
            continue;
        stopInstanceRuntime(instance.id);
        const message = '宿主重启导致执行或常驻运行时中断，请重新发起实例';
        for (const state of Object.values(instance.nodeStates)) {
            if (state.status === 'working') {
                state.status = 'failed';
                state.error = message;
            }
        }
        instance.status = 'failed';
        instance.currentNodeIds = [];
        instance.updatedAt = new Date().toISOString();
        instance.revision += 1;
        appendEvent(instance, 'instance/failed', { data: { error: message } });
        writeInstance(instance);
    }
    pruneInstances();
}
const INSTANCE_BUSINESS_ACTIONS = new Set([
    'submit-review',
    'confirm-review',
    'confirm-blueprint',
    'provide-resources',
]);
const IMPORT_NODE_STATUSES = new Set([
    'pending',
    'working',
    'in_review',
    'changes_requested',
    'approved',
    'failed',
    'skipped',
]);
const IMPORT_INSTANCE_STATUSES = new Set(['idle', 'waiting', 'succeeded', 'failed', 'cancelled']);
/** Restore an instance to its just-created runtime state (keeps name/structure/workspace/input). */
function resetInstanceRuntime(instance) {
    instance.status = 'idle';
    instance.currentNodeIds = [];
    instance.nodeStates = initialNodeStates(instance.definitionSnapshot);
    const created = instance.events.find((event) => event.type === 'instance/created');
    instance.events = created
        ? [{ ...created, seq: 1 }]
        : [
            {
                seq: 1,
                at: instance.createdAt,
                type: 'instance/created',
                data: {
                    trigger: instance.trigger,
                    ...(instance.sourceRef === undefined ? {} : { sourceRef: instance.sourceRef }),
                    ...(instance.workflowId === undefined ? {} : { workflowId: instance.workflowId }),
                    workflowName: instance.workflowName,
                },
            },
        ];
    snapshotReviewGatePresets(instance);
}
/** Parse and validate an exported instance-data payload. */
function parseImportData(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return { ok: false, error: '实例数据格式无效' };
    const source = raw;
    const status = source.status;
    if (typeof status !== 'string' || !IMPORT_INSTANCE_STATUSES.has(status)) {
        return { ok: false, error: `实例状态无效（${String(status)}）；running 状态的数据不能直接导入` };
    }
    if (!Array.isArray(source.currentNodeIds) || source.currentNodeIds.some((id) => typeof id !== 'string')) {
        return { ok: false, error: 'currentNodeIds 必须为字符串数组' };
    }
    if (source.nodeStates === null || typeof source.nodeStates !== 'object' || Array.isArray(source.nodeStates)) {
        return { ok: false, error: 'nodeStates 必须为对象' };
    }
    const nodeStates = {};
    for (const [nodeId, value] of Object.entries(source.nodeStates)) {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
            return { ok: false, error: `节点状态无效：${nodeId}` };
        }
        const state = value;
        if (typeof state.status !== 'string' || !IMPORT_NODE_STATUSES.has(state.status)) {
            return { ok: false, error: `节点状态无效：${nodeId}` };
        }
        nodeStates[nodeId] = JSON.parse(JSON.stringify(value));
    }
    if (!Array.isArray(source.events))
        return { ok: false, error: 'events 必须为数组' };
    const events = [];
    for (let index = 0; index < source.events.length; index += 1) {
        const rawEvent = source.events[index];
        if (rawEvent === null || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) {
            return { ok: false, error: '事件格式无效' };
        }
        const event = rawEvent;
        if (typeof event.type !== 'string' || event.type === '')
            return { ok: false, error: '事件 type 无效' };
        events.push({
            seq: index + 1,
            at: typeof event.at === 'string' ? event.at : new Date().toISOString(),
            type: event.type,
            ...(typeof event.nodeId === 'string' ? { nodeId: event.nodeId } : {}),
            ...(event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
                ? { data: event.data }
                : {}),
        });
    }
    const hasInput = 'input' in source;
    return {
        ok: true,
        data: {
            status: status,
            currentNodeIds: source.currentNodeIds,
            nodeStates,
            events,
            hasInput,
            ...(hasInput ? { input: source.input } : {}),
        },
    };
}
function applyRuntimeData(instance, data) {
    instance.status = data.status;
    const validIds = new Set(instance.definitionSnapshot.nodes.map((node) => node.id));
    instance.currentNodeIds = data.currentNodeIds.filter((id) => validIds.has(id));
    const nodeStates = {};
    for (const node of instance.definitionSnapshot.nodes) {
        nodeStates[node.id] = data.nodeStates[node.id] ?? { status: 'pending' };
    }
    instance.nodeStates = nodeStates;
    instance.events = data.events;
    if (data.hasInput)
        instance.input = data.input;
    else
        delete instance.input;
}
function isWorkflowDocumentLike(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        return false;
    const doc = value;
    return Array.isArray(doc.nodes) && Array.isArray(doc.edges);
}
/** Import instance structure / data / bundle into one existing instance (overwrite). */
async function applyInstanceImport(body) {
    const instanceId = typeof body.instanceId === 'string' ? body.instanceId : '';
    if (instanceId === '')
        return { status: 400, body: { error: 'instanceId is required' } };
    const mode = typeof body.mode === 'string' ? body.mode : '';
    if (mode !== 'structure' && mode !== 'data' && mode !== 'bundle') {
        return { status: 400, body: { error: `unknown import mode: ${mode}` } };
    }
    return withInstanceLock(instanceId, () => {
        const instance = readInstance(instanceId);
        if (instance === undefined)
            return { status: 404, body: { error: 'instance not found' } };
        if (typeof body.expectedRevision === 'number' && body.expectedRevision !== instance.revision) {
            return { status: 409, body: { error: 'revision_conflict', instance } };
        }
        if (instance.status === 'running')
            return { status: 409, body: { error: '实例正在运行，无法导入', instance } };
        const payload = body.payload;
        if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
            return { status: 400, body: { error: '导入内容不是有效的 JSON 对象' } };
        }
        const wrapper = payload;
        const now = new Date().toISOString();
        if (mode === 'structure') {
            if (!isWorkflowDocumentLike(payload))
                return { status: 400, body: { error: '流程定义文件无效（缺少 nodes/edges）' } };
            const blank = instance.status === 'idle' && Object.values(instance.nodeStates).every((state) => state.status === 'pending');
            if (!blank) {
                return { status: 409, body: { error: '实例已有运行数据，请先重置后再导入流程定义', instance } };
            }
            const snapshot = cloneDefinitionSnapshot(payload);
            instance.definitionSnapshot = snapshot;
            instance.workflowName =
                typeof snapshot.name === 'string' && snapshot.name.trim() !== '' ? snapshot.name.trim() : instance.workflowName;
            instance.nodeStates = initialNodeStates(snapshot);
            instance.currentNodeIds = [];
            instance.status = 'idle';
            const created = instance.events.find((event) => event.type === 'instance/created');
            instance.events = created ? [{ ...created, seq: 1 }] : [];
            appendEvent(instance, 'instance/structure_imported', { data: { workflowName: instance.workflowName } });
            instance.updatedAt = now;
            instance.revision += 1;
            writeInstance(instance);
            return {
                status: 200,
                body: {
                    ok: true,
                    instance,
                    structureFingerprint: computeStructureFingerprint(instance.definitionSnapshot),
                },
            };
        }
        let importedData;
        let importedStructure;
        if (mode === 'data') {
            if (typeof wrapper.structureFingerprint !== 'string' || wrapper.structureFingerprint === '') {
                return { status: 400, body: { error: '实例数据文件缺少 structureFingerprint' } };
            }
            const currentFingerprint = computeStructureFingerprint(instance.definitionSnapshot);
            if (wrapper.structureFingerprint !== currentFingerprint) {
                return { status: 409, body: { error: '导入数据与当前实例流程定义不一致，无法导入' } };
            }
            const parsed = parseImportData(wrapper.data);
            if (!parsed.ok)
                return { status: 400, body: { error: parsed.error } };
            importedData = parsed.data;
        }
        else {
            if (typeof wrapper.structureFingerprint !== 'string' || wrapper.structureFingerprint === '') {
                return { status: 400, body: { error: '流程定义和数据文件缺少 structureFingerprint' } };
            }
            if (!isWorkflowDocumentLike(wrapper.structure)) {
                return { status: 400, body: { error: '导入文件缺少有效的流程定义' } };
            }
            const fingerprint = computeStructureFingerprint(wrapper.structure);
            if (fingerprint !== wrapper.structureFingerprint) {
                return { status: 400, body: { error: '导入文件的流程定义指纹不匹配' } };
            }
            const parsed = parseImportData(wrapper.data);
            if (!parsed.ok)
                return { status: 400, body: { error: parsed.error } };
            importedStructure = wrapper.structure;
            importedData = parsed.data;
        }
        if (importedStructure !== undefined) {
            const snapshot = cloneDefinitionSnapshot(importedStructure);
            instance.definitionSnapshot = snapshot;
            instance.workflowName =
                typeof snapshot.name === 'string' && snapshot.name.trim() !== '' ? snapshot.name.trim() : instance.workflowName;
        }
        applyRuntimeData(instance, importedData);
        appendEvent(instance, 'instance/data_imported', {
            data: { mode, ...(importedStructure === undefined ? {} : { workflowName: instance.workflowName }) },
        });
        instance.updatedAt = now;
        instance.revision += 1;
        writeInstance(instance);
        pruneInstances();
        return {
            status: 200,
            body: {
                ok: true,
                instance,
                structureFingerprint: computeStructureFingerprint(instance.definitionSnapshot),
            },
        };
    });
}
/** Apply one generic action under the per-instance lock (idempotent by requestId). */
/* ------------------------------ review-gate engine ------------------------------ */
const REVIEW_ACTIVE_STATUSES = new Set(['working', 'in_review', 'changes_requested']);
function isReviewGateNode(node) {
    const kind = node.data?.kind;
    return kind === 'chat' || kind === 'review';
}
function planNodeById(instance, nodeId) {
    return instance.definitionSnapshot.nodes.find((node) => node.id === nodeId);
}
function nodeStateOf(instance, nodeId) {
    return instance.nodeStates[nodeId] ?? { status: 'pending' };
}
function patchNodeState(instance, nodeId, patch) {
    const next = { ...nodeStateOf(instance, nodeId), ...patch };
    instance.nodeStates[nodeId] = next;
    return next;
}
/** Resolve a chat/review node's effective preset from the current catalog. */
function resolveNodePreset(node) {
    const requested = typeof node.data?.presetId === 'string' && node.data.presetId.trim() !== '' ? node.data.presetId.trim() : undefined;
    const loaded = loadPresetById(requested);
    const stageKey = typeof node.data?.stageKey === 'string' ? node.data.stageKey : undefined;
    if (loaded.preset === undefined) {
        const fallback = resolvePreset(undefined, node.data?.presetOverrides, stageKey);
        return {
            resolution: {
                ...fallback,
                ok: false,
                errors: [loaded.error ?? `预设不可用：${requested ?? ''}`, ...fallback.errors],
            },
        };
    }
    return { preset: loaded.preset, resolution: resolvePreset(loaded.preset, node.data?.presetOverrides, stageKey) };
}
/** Validate chat/review node configuration before a workflow definition is saved or run. */
function validateReviewGateDocument(doc) {
    const errors = [];
    const graph = {
        nodes: doc.nodes.map((item) => ({ id: item.id, data: { kind: item.data?.kind, label: item.data?.label } })),
        edges: doc.edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
    };
    for (const node of doc.nodes) {
        if (!isReviewGateNode(node))
            continue;
        const label = node.data?.label ?? node.id;
        const { resolution } = resolveNodePreset(node);
        if (!resolution.ok)
            errors.push(`节点「${label}」：${resolution.errors.join('；')}`);
        if (node.data?.kind !== 'review')
            continue;
        const revert = resolveRevertTargetNodeId(graph, node.id, typeof node.data.revertTargetNodeId === 'string' ? node.data.revertTargetNodeId : null);
        if (!revert.ok)
            errors.push(`节点「${label}」：${revert.error}`);
        const rawRounds = typeof node.data.maxRounds === 'string' ? node.data.maxRounds.trim() : '';
        if (rawRounds !== '') {
            const parsed = Number(rawRounds);
            if (!Number.isFinite(parsed) || parsed < 0)
                errors.push(`节点「${label}」：maxRounds 必须是非负整数`);
        }
    }
    return errors;
}
/**
 * Freeze the node's effective preset config into its instance node state.
 * Called at instance creation and lazily for old instances.
 */
function storeNodePresetSnapshot(instance, node) {
    const { resolution } = resolveNodePreset(node);
    const current = nodeStateOf(instance, node.id);
    if (resolution.ok) {
        const next = {
            ...current,
            effectivePresetConfig: resolution.effective,
        };
        if (resolution.derivedPresetId === undefined)
            delete next.derivedPresetId;
        else
            next.derivedPresetId = resolution.derivedPresetId;
        instance.nodeStates[node.id] = next;
    }
    return resolution;
}
function snapshotReviewGatePresets(instance) {
    for (const node of instance.definitionSnapshot.nodes) {
        if (isReviewGateNode(node))
            storeNodePresetSnapshot(instance, node);
    }
}
/** Effective preset snapshot of an instance node (falls back to resolving the frozen node). */
function effectivePresetOf(instance, node) {
    const state = nodeStateOf(instance, node.id);
    if (state.effectivePresetConfig !== undefined && state.effectivePresetConfig !== null) {
        return state.effectivePresetConfig;
    }
    const resolution = storeNodePresetSnapshot(instance, node);
    return resolution.ok ? resolution.effective : undefined;
}
/**
 * Effective preset for an instance node: the frozen snapshot recorded at
 * instance creation/run wins over the current preset catalog, so later preset
 * edits never silently change an existing instance.
 */
function resolutionForInstanceNode(instance, node) {
    const state = nodeStateOf(instance, node.id);
    const snapshot = state.effectivePresetConfig;
    if (snapshot !== undefined && snapshot !== null && typeof snapshot === 'object' && typeof snapshot.presetId === 'string') {
        const loaded = loadPresetById(snapshot.presetId);
        return {
            preset: loaded.preset ?? loadPresetById().preset,
            resolution: {
                ok: true,
                errors: [],
                effective: snapshot,
                overriddenKeys: [],
                hostOverrideKeys: [],
                ...(state.derivedPresetId === undefined ? {} : { derivedPresetId: state.derivedPresetId }),
            },
        };
    }
    return resolveNodePreset(node);
}
/** Node literal maxRounds, else the stage catalog's rework policy (0 = unlimited). */
function effectiveMaxRounds(node, effective) {
    const raw = typeof node.data?.maxRounds === 'string' ? node.data.maxRounds.trim() : '';
    if (raw !== '') {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= 0)
            return Math.floor(parsed);
    }
    const stage = effective === undefined
        ? undefined
        : stageOfPreset(effective, typeof node.data?.stageKey === 'string' ? node.data.stageKey : undefined);
    const stageRounds = Number(stage?.rework?.maxRounds ?? 0);
    return Number.isFinite(stageRounds) && stageRounds > 0 ? Math.floor(stageRounds) : 0;
}
/** Content fingerprint of a blueprint draft (ignores confirmation/revision metadata). */
function blueprintComparable(blueprint) {
    return JSON.stringify({
        source: blueprint.source,
        templateId: blueprint.templateId ?? null,
        ends: blueprint.ends.map((end) => ({
            id: end.id,
            role: end.role,
            framework: end.framework,
            language: end.language ?? null,
            toolchain: end.toolchain ?? [],
        })),
        resources: blueprint.resources.map((res) => ({
            key: res.key,
            label: res.label,
            required: res.required ?? null,
            description: res.description ?? null,
            kind: res.kind ?? null,
            options: res.options ?? [],
        })),
    });
}
/** Context message injected into a newly created chat/review session. */
function buildSessionContext(instance, node, effective) {
    const kind = node.data?.kind === 'review' ? '审批' : '对话';
    const lines = [
        '【DSH 工作流节点上下文】',
        `当前节点：${node.data?.label ?? node.id}（${kind}节点）`,
        '以下是本节点生效的预设配置与工作约束；请遵守并在需要时调用可用工具，不要切换到预设之外的方案。',
    ];
    const stage = stageOfPreset(effective, typeof node.data?.stageKey === 'string' ? node.data.stageKey : undefined);
    if (stage !== undefined) {
        lines.push('', `阶段：${stage.label}（角色：${stage.role}）`);
        lines.push(effective.stagePrompt ?? stage.prompt);
        if (stage.artifacts.length > 0) {
            lines.push('阶段产物：' + stage.artifacts.map((art) => `${art.fileName}（${art.required ? '必需' : '可选'}）`).join('、'));
        }
        if (stage.checklist.length > 0)
            lines.push('阶段完成自检：', ...stage.checklist.map((item, index) => `${index + 1}. ${item}`));
        if (stage.evidenceRequired === true)
            lines.push('本阶段必须提供可复核的证据块（实际命令/输出/产物路径/判据）。');
    }
    if ((effective.selectionRules ?? '').trim() !== '') {
        lines.push('', '蓝图选择与确认规则：', effective.selectionRules.trim());
    }
    const templates = allowedTemplates(effective);
    if (templates.length > 0) {
        lines.push('', '可用完整模板（只能从中选择）：');
        for (const template of templates) {
            lines.push(`- ${template.id}：${template.name}；端：${template.ends.map((end) => `${end.role}=${end.framework}`).join('，')}；资源：${template.resources.map((res) => res.key).join(', ') || '无'}`);
        }
    }
    const endOptions = allowedEndOptions(effective);
    if (endOptions.length > 0) {
        lines.push('', '可用端选项池：');
        for (const option of endOptions) {
            lines.push(`- ${option.id}：${option.role} / ${option.framework}；资源：${option.resources.map((res) => res.key).join(', ') || '无'}`);
        }
    }
    if ((effective.defaultResources ?? []).length > 0) {
        lines.push('', '默认资源要求：' + (effective.defaultResources ?? []).map((res) => res.key).join(', '));
    }
    if ((effective.promptAppend ?? '').trim() !== '')
        lines.push('', '追加提示词：', effective.promptAppend.trim());
    // Upstream blueprint is offered as a draft the user/agent may confirm and reuse
    // (never silently inherited).
    if (node.data?.kind === 'chat') {
        const candidates = upstreamChatCandidates({
            nodes: instance.definitionSnapshot.nodes.map((item) => ({ id: item.id, data: { kind: item.data?.kind, label: item.data?.label } })),
            edges: instance.definitionSnapshot.edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
        }, node.id);
        for (const candidate of candidates) {
            const upstreamBp = frozenBlueprintOf(instance, candidate.id);
            if (upstreamBp === undefined)
                continue;
            lines.push('', `上游对话节点「${candidate.label}」已确认蓝图（revision ${upstreamBp.revision}，可作为初稿沿用；若采用仍需用户确认并走 confirm_project_blueprint 流程）：`, JSON.stringify({ templateId: upstreamBp.templateId, source: upstreamBp.source, ends: upstreamBp.ends, resources: upstreamBp.resources.map((res) => res.key) }));
            break;
        }
    }
    const tools = new Set(effective.tools ?? []);
    if (tools.has('confirm_project_blueprint')) {
        lines.push('', '可用工具：confirm_project_blueprint（写入蓝图；不经用户明确确认不得冻结）、provide_approval_resources（仅密钥引用）。');
    }
    lines.push('', '（上下文已注入。请等待用户开始对话或提出需求。）');
    return lines.join('\n');
}
async function pushSessionContext(ctx, sessionId, text) {
    const controller = ctx.get('sessionController');
    if (typeof controller?.prompt !== 'function')
        return;
    try {
        await controller.prompt({
            requestId: `dsh-workflow-context-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            sessionId,
            mode: 'queue',
            content: [{ type: 'text', text }],
        }, AbortSignal.timeout(120_000));
    }
    catch {
        /* context injection is best-effort */
    }
}
function sessionTitleOf(session) {
    try {
        const events = session?.snapshotEvents?.();
        if (events === undefined)
            return undefined;
        for (let index = events.length - 1; index >= 0; index -= 1) {
            const event = events[index];
            if (event?.type === 'session/title' && typeof event.data?.title === 'string' && event.data.title.trim() !== '') {
                return event.data.title.trim();
            }
        }
    }
    catch {
        /* title is cosmetic */
    }
    return undefined;
}
/** The preset a session actually runs under: recorded projection first, then durable header. */
function recordedSessionPreset(ctx, sessionId, session, agents) {
    try {
        const registry = ctx.get('agentPresets');
        if (typeof registry?.presetForSession === 'function' && session !== undefined) {
            const recorded = registry.presetForSession(session);
            if (recorded !== null && recorded !== undefined)
                return recorded;
        }
    }
    catch {
        /* fall through to the durable header */
    }
    return session?.header?.agentPreset ?? agents?.get(sessionId)?.session?.header?.agentPreset ?? null;
}
/** Nearest reachable upstream chat node of a review node. */
function upstreamChatFor(instance, reviewNodeId) {
    const doc = instance.definitionSnapshot;
    const candidates = upstreamChatCandidates({
        nodes: doc.nodes.map((node) => ({ id: node.id, data: { kind: node.data?.kind, label: node.data?.label } })),
        edges: doc.edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
    }, reviewNodeId);
    const first = candidates[0];
    return first === undefined ? undefined : planNodeById(instance, first.id);
}
/** Latest frozen blueprint of a chat node (falls back to history when a new draft is pending). */
function frozenBlueprintOf(instance, chatNodeId) {
    if (chatNodeId === undefined)
        return undefined;
    const state = nodeStateOf(instance, chatNodeId);
    const current = state.blueprint;
    if (current !== undefined && current !== null && current.status === 'frozen')
        return current;
    const history = (state.blueprintHistory ?? []);
    for (let index = history.length - 1; index >= 0; index -= 1) {
        const item = history[index];
        if (item !== undefined && item.status === 'frozen')
            return item;
    }
    return undefined;
}
function reviewResourceDefs(instance, reviewNode) {
    const upstream = upstreamChatFor(instance, reviewNode.id);
    return reviewRequiredResources({ data: reviewNode.data }, frozenBlueprintOf(instance, upstream?.id));
}
function resourceMissingOf(defs, values) {
    return defs
        .filter((def) => def.required === true)
        .filter((def) => {
        const value = values?.[def.key];
        return value === undefined || value.trim() === '' || value === 'secretRef:';
    })
        .map((def) => def.key);
}
/** Collect the upstream summary / blueprint a review node judges. */
function reviewInputsFor(instance, reviewNodeId) {
    const upstream = upstreamChatFor(instance, reviewNodeId);
    const upstreamState = upstream === undefined ? undefined : nodeStateOf(instance, upstream.id);
    const blueprint = frozenBlueprintOf(instance, upstream?.id);
    const lines = [];
    if (upstream !== undefined)
        lines.push(`上游节点：${upstream.data?.label ?? upstream.id}（对话）`);
    const current = upstreamState?.blueprint;
    if (current !== undefined && current !== null)
        lines.push(`上游蓝图状态：${current.status}，revision ${current.revision}`);
    if (blueprint !== undefined) {
        lines.push(`已确认蓝图：revision ${blueprint.revision}，${blueprint.ends.map((end) => `${end.role}:${end.framework}`).join('；')}`);
    }
    else {
        lines.push('上游暂无已确认蓝图。');
    }
    const conversations = (upstreamState?.conversations ?? []).filter((conv) => conv.includeInSummary !== false);
    if (conversations.length > 0)
        lines.push(`参与汇总的会话：${conversations.map((conv) => conv.title || conv.sessionId).join('、')}`);
    if (upstreamState?.feedback !== undefined && upstreamState.feedback.trim() !== '') {
        lines.push(`上一轮返工反馈：${upstreamState.feedback.trim()}`);
    }
    return {
        ...(blueprint === undefined ? {} : { blueprint }),
        summary: lines.join('\n'),
        ...(upstreamState?.feedback === undefined ? {} : { artifact: upstreamState.feedback }),
    };
}
/**
 * Walk nodes reachable from `start` in review-gate mode.
 *
 * Chat / review nodes are activated and STOP the synchronous walk (a gate
 * waits for a human action), while every automatic node kind (trigger, code,
 * agent, if, switch, loop, while, output) executes inline with the same
 * semantics as the legacy graph runner. Returns review node ids that need a
 * pre-review plus the instance, mutated in place.
 */
async function runGateAutomaticNodes(ctx, instance, start, initialInput) {
    const doc = instance.definitionSnapshot;
    const byId = new Map(doc.nodes.map((node) => [node.id, node]));
    const edgesFrom = (id) => doc.edges.filter((edge) => edge.source === id);
    const reviewIds = [];
    const visited = new Set();
    let budget = 0;
    const complete = (id, kind, patch, extra = {}) => {
        const next = patchNodeState(instance, id, { ...patch, ...(patch.status === 'approved' || patch.status === 'skipped' ? {} : { status: 'approved' }) });
        delete next.error;
        appendEvent(instance, 'node/completed', { nodeId: id, data: { kind, ...extra } });
        return next;
    };
    const executeNode = async (id, input, ctxVisited, stopAt) => {
        if (!byId.has(id))
            return input;
        if (id === stopAt)
            return input;
        if (ctxVisited.has(id))
            return input;
        ctxVisited.add(id);
        budget += 1;
        if (budget > 100_000)
            throw new Error('超过运行步数上限（可能死循环）');
        const node = byId.get(id);
        const d = node.data;
        const kind = String(d.kind ?? '');
        const startedAt = Date.now();
        const fanOut = async (value) => {
            let last = value;
            for (const edge of edgesFrom(id))
                last = await executeNode(edge.target, value, ctxVisited, stopAt);
            return last;
        };
        const runLoopBody = async (iterateId, loopId, value) => {
            if (iterateId === '')
                return value;
            return executeNode(iterateId, value, new Set(ctxVisited), loopId);
        };
        if (kind === 'note') {
            patchNodeState(instance, id, { status: 'skipped' });
            return input;
        }
        if (kind === 'chat') {
            const prev = nodeStateOf(instance, id);
            const next = patchNodeState(instance, id, {
                status: prev.status === 'changes_requested' ? 'changes_requested' : 'working',
            });
            delete next.error;
            appendEvent(instance, 'node/activated', { nodeId: id, data: { kind: 'chat' } });
            return input;
        }
        if (kind === 'review') {
            const next = patchNodeState(instance, id, { status: 'in_review' });
            delete next.error;
            delete next.preReview;
            reviewIds.push(id);
            appendEvent(instance, 'node/activated', { nodeId: id, data: { kind: 'review' } });
            return input;
        }
        if (kind === 'trigger' || kind === 'schedule' || kind === 'listen') {
            const value = input !== '' ? input : (typeof d.text === 'string' ? d.text : '');
            complete(id, kind, { output: value });
            return fanOut(value);
        }
        if (kind === 'output') {
            const template = (d.template ?? '').trim() !== '' ? d.template : '{{result}}';
            const rendered = renderTemplateHost(template, { result: input });
            complete(id, kind, { output: rendered });
            return fanOut(rendered);
        }
        if (kind === 'if') {
            const ok = evalConditionHost(d.condition ?? '', input);
            complete(id, kind, { output: String(ok) });
            const want = ok ? 'true' : 'false';
            const edge = edgesFrom(id).find((item) => (item.sourceHandle ?? 'true') === want);
            return edge === undefined ? input : executeNode(edge.target, input, ctxVisited, stopAt);
        }
        if (kind === 'switch') {
            const value = evalExprHost(d.condition ?? '', input);
            complete(id, kind, { output: String(value) });
            const cases = (d.cases ?? '').split(',').map((item) => item.trim()).filter(Boolean);
            const text = String(value);
            let edge = edgesFrom(id).find((item) => typeof item.sourceHandle === 'string' && cases.includes(item.sourceHandle) && item.sourceHandle === text);
            if (edge === undefined)
                edge = edgesFrom(id).find((item) => item.sourceHandle === 'default');
            return edge === undefined ? input : executeNode(edge.target, input, ctxVisited, stopAt);
        }
        if (kind === 'loop' || kind === 'while') {
            const loopId = id;
            const iterateEdge = edgesFrom(id).find((item) => item.sourceHandle === 'iterate');
            const maxIters = parseInt(d.maxIters ?? '', 10) || 100;
            const collect = Boolean(d.collect);
            const results = [];
            let count = 0;
            let value = input;
            if (kind === 'loop') {
                let items = [];
                if ((d.mode ?? 'items') === 'count') {
                    const times = parseInt(d.count ?? '', 10) || 0;
                    items = Array.from({ length: times }, (_, index) => String(index + 1));
                }
                else {
                    const arr = evalExprHost(d.itemsExpr ?? '', input);
                    items = Array.isArray(arr) ? arr : [];
                }
                for (const item of items) {
                    if (count >= maxIters)
                        break;
                    count += 1;
                    const text = typeof item === 'string' ? item : JSON.stringify(item);
                    const result = await runLoopBody(iterateEdge?.target ?? '', loopId, text);
                    if (collect)
                        results.push(result);
                    value = result;
                }
            }
            else {
                let condition = input;
                while (true) {
                    if (count >= maxIters)
                        break;
                    if (!evalConditionHost(d.condition ?? '', condition))
                        break;
                    count += 1;
                    const result = await runLoopBody(iterateEdge?.target ?? '', loopId, condition);
                    condition = result;
                    if (collect)
                        results.push(result);
                    value = condition;
                }
            }
            const finalValue = collect ? JSON.stringify(results) : String(value);
            complete(id, kind, { output: finalValue });
            const doneEdge = edgesFrom(id).find((item) => item.sourceHandle === 'done' || item.sourceHandle === undefined);
            return doneEdge === undefined ? finalValue : executeNode(doneEdge.target, finalValue, ctxVisited, stopAt);
        }
        if (kind === 'code' || kind === 'agent') {
            const onError = d.onError === 'continue' ? 'continue' : 'stop';
            const parseCount = (raw, max) => {
                const value = Number.parseInt(raw ?? '', 10);
                return Number.isFinite(value) && value > 0 ? Math.min(max, value) : 0;
            };
            const retries = parseCount(d.retries, 5);
            const retryDelayMs = parseCount(d.retryDelayMs, 10_000);
            let lastError = '';
            let output = '';
            let logs = [];
            let succeeded = false;
            for (let attempt = 0; attempt <= retries; attempt += 1) {
                if (attempt > 0 && retryDelayMs > 0)
                    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
                if (kind === 'code') {
                    const ts = makeTimeoutSignal(d.timeout);
                    try {
                        const scriptResult = await runScriptCode(d.code ?? '', input, ts.signal);
                        const scriptLogs = scriptResult.logs ?? [];
                        const scriptValue = typeof scriptResult.value === 'string' ? scriptResult.value : '';
                        logs = scriptLogs;
                        if (scriptResult.error !== undefined)
                            throw new Error(scriptResult.error.message);
                        output = scriptValue !== '' ? scriptValue : scriptLogs.join('\n');
                        lastError = '';
                        succeeded = true;
                        break;
                    }
                    catch (error) {
                        lastError = ts.isTimeout() ? '运行超时' : (error instanceof Error ? error.message : String(error));
                    }
                    finally {
                        ts.clear();
                    }
                }
                else {
                    const agents = ctx.get('agents');
                    const subagents = ctx.get('subagents');
                    const ts = makeTimeoutSignal(d.timeout);
                    try {
                        if (agents === undefined || subagents === undefined)
                            throw new Error('agent/subagent services unavailable on this host');
                        const runner = await ensureRunner(ctx, instance.workspaceId ?? instance.definitionSnapshot.executionWorkspaceId ?? null);
                        const prompt = [input.trim(), (d.prompt ?? '').trim()].filter(Boolean).join('\n\n');
                        const delegated = await delegateToSubagent(subagents, runner.agent, prompt, d.label ?? 'workflow-agent', parseAgentOptions(d.model), ts.signal);
                        if (ts.isTimeout())
                            throw new Error('运行超时');
                        if (delegated.error !== undefined && delegated.error !== '')
                            throw new Error(delegated.error);
                        output = delegated.output;
                        lastError = '';
                        succeeded = true;
                        break;
                    }
                    catch (error) {
                        lastError = error instanceof Error ? error.message : String(error);
                    }
                    finally {
                        ts.clear();
                    }
                }
            }
            if (succeeded) {
                patchNodeState(instance, id, {
                    status: 'approved',
                    output,
                    logs,
                    durationMs: Date.now() - startedAt,
                });
                const next = nodeStateOf(instance, id);
                delete next.error;
                appendEvent(instance, 'node/completed', { nodeId: id, data: { kind, durationMs: Date.now() - startedAt } });
                return fanOut(output);
            }
            if (onError === 'continue') {
                patchNodeState(instance, id, {
                    status: 'skipped',
                    output: '',
                    logs,
                    durationMs: Date.now() - startedAt,
                    error: lastError || '节点执行失败',
                });
                appendEvent(instance, 'node/completed', { nodeId: id, data: { kind, continuedAfterError: true, error: lastError } });
                return fanOut('');
            }
            patchNodeState(instance, id, {
                status: 'failed',
                output: '',
                logs,
                durationMs: Date.now() - startedAt,
                error: lastError || '节点执行失败',
            });
            appendEvent(instance, 'node/failed', { nodeId: id, data: { kind, error: lastError || '节点执行失败' } });
            return input;
        }
        patchNodeState(instance, id, { status: 'failed', error: `review-gate 流程暂不支持该节点：${kind || 'unknown'}` });
        appendEvent(instance, 'node/failed', { nodeId: id, data: { kind, error: 'unsupported-in-review-gate' } });
        return input;
    };
    for (const node of start)
        await executeNode(node.id, initialInput, visited);
    return reviewIds;
}
function refreshGateInstanceStatus(instance) {
    const active = [];
    const failed = [];
    for (const node of instance.definitionSnapshot.nodes) {
        const status = nodeStateOf(instance, node.id).status;
        if (REVIEW_ACTIVE_STATUSES.has(status))
            active.push(node.id);
        if (status === 'failed')
            failed.push(node.id);
    }
    instance.currentNodeIds = active;
    instance.updatedAt = new Date().toISOString();
    if (active.length > 0) {
        instance.status = 'waiting';
        return;
    }
    if (failed.length > 0) {
        if (instance.status !== 'failed') {
            instance.status = 'failed';
            appendEvent(instance, 'instance/failed', { data: { error: `${failed.length} node(s) failed`, nodes: failed } });
        }
        return;
    }
    if (instance.status !== 'succeeded') {
        instance.status = 'succeeded';
        appendEvent(instance, 'instance/succeeded', { data: {} });
    }
}
function queueReviewPreReview(ctx, instanceId, nodeId) {
    setTimeout(() => {
        void runReviewPreReview(ctx, instanceId, nodeId).catch((error) => {
            console.warn(`[dsh-workflow] pre-review failed: ${error instanceof Error ? error.message : String(error)}`);
        });
    }, 0);
}
async function startReviewGateLocked(ctx, instance) {
    const doc = instance.definitionSnapshot;
    const previousStates = instance.nodeStates;
    instance.status = 'running';
    instance.nodeStates = initialNodeStates(doc);
    for (const node of doc.nodes) {
        if (!isReviewGateNode(node))
            continue;
        const prior = previousStates[node.id];
        if (prior?.effectivePresetConfig === undefined)
            continue;
        instance.nodeStates[node.id] = {
            ...instance.nodeStates[node.id],
            effectivePresetConfig: prior.effectivePresetConfig,
            ...(prior.derivedPresetId === undefined ? {} : { derivedPresetId: prior.derivedPresetId }),
            ...(prior.conversations === undefined ? {} : { conversations: prior.conversations }),
            ...(prior.activeConversationId === undefined ? {} : { activeConversationId: prior.activeConversationId }),
        };
    }
    for (const node of doc.nodes) {
        if (isReviewGateNode(node) && instance.nodeStates[node.id]?.effectivePresetConfig === undefined) {
            storeNodePresetSnapshot(instance, node);
        }
    }
    instance.currentNodeIds = [];
    instance.updatedAt = new Date().toISOString();
    instance.revision += 1;
    appendEvent(instance, 'instance/runtime_started', { data: { mode: 'review-gate' } });
    const hasIncoming = new Set(doc.edges.map((edge) => edge.target));
    let entries = doc.nodes.filter((node) => !hasIncoming.has(node.id));
    if (entries.length === 0)
        entries = doc.nodes.slice(0, 1);
    const reviewIds = await runGateAutomaticNodes(ctx, instance, entries, instanceInputString(instance.input));
    refreshGateInstanceStatus(instance);
    writeInstance(instance);
    pruneInstances();
    for (const id of reviewIds)
        queueReviewPreReview(ctx, instance.id, id);
    return instance;
}
async function runReviewPreReview(ctx, instanceId, nodeId) {
    const snapshot = await withInstanceLock(instanceId, () => {
        const instance = readInstance(instanceId);
        if (instance === undefined)
            return undefined;
        const node = planNodeById(instance, nodeId);
        if (node === undefined || node.data?.kind !== 'review')
            return undefined;
        const effective = effectivePresetOf(instance, node);
        const state = nodeStateOf(instance, nodeId);
        if (state.status !== 'in_review')
            return undefined;
        const stage = effective === undefined
            ? undefined
            : stageOfPreset(effective, typeof node.data.stageKey === 'string' ? node.data.stageKey : undefined);
        const inputs = reviewInputsFor(instance, nodeId);
        const defs = reviewResourceDefs(instance, node);
        const missing = resourceMissingOf(defs, state.resourceValues);
        const prompt = buildPreReviewPrompt({
            nodePrompt: typeof node.data.prompt === 'string' ? node.data.prompt : '',
            ...(stage === undefined ? {} : { stage }),
            ...(effective?.stagePrompt === undefined ? {} : { stagePrompt: effective.stagePrompt }),
            ...(node.data.useStructuredConfig === true && node.data.criteria !== undefined ? { structuredCriteria: node.data.criteria } : {}),
            ...(defs.length > 0 ? { resources: defs } : {}),
            resourceValues: state.resourceValues ?? {},
            ...(missing.length > 0 ? { missingResources: missing } : {}),
            upstreamSummary: inputs.summary,
            ...(inputs.artifact === undefined ? {} : { upstreamArtifact: inputs.artifact }),
            blueprint: inputs.blueprint ?? null,
        });
        const retries = Number(node.data.retries ?? 0);
        const retryDelayMs = Number(node.data.retryDelayMs ?? 0);
        return {
            prompt,
            label: node.data.label ?? nodeId,
            model: node.data.model,
            timeout: node.data.timeout,
            retries: Number.isFinite(retries) ? Math.max(0, Math.min(5, Math.floor(retries))) : 0,
            retryDelayMs: Number.isFinite(retryDelayMs) ? Math.max(0, Math.min(10_000, Math.floor(retryDelayMs))) : 0,
            workspaceId: instance.workspaceId ?? instance.definitionSnapshot.executionWorkspaceId ?? null,
        };
    });
    if (snapshot === undefined)
        return;
    let result;
    let lastError = '';
    const agents = ctx.get('agents');
    const subagents = ctx.get('subagents');
    for (let attempt = 0; attempt <= snapshot.retries; attempt += 1) {
        if (attempt > 0 && snapshot.retryDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, snapshot.retryDelayMs));
        }
        try {
            if (agents === undefined || subagents === undefined)
                throw new Error('agent/subagent services unavailable on this host');
            const runner = await ensureRunner(ctx, snapshot.workspaceId);
            const ts = makeTimeoutSignal(snapshot.timeout);
            let out;
            try {
                out = await delegateToSubagent(subagents, runner.agent, snapshot.prompt, `workflow-review:${snapshot.label}`, parseAgentOptions(snapshot.model), ts.signal);
            }
            finally {
                ts.clear();
            }
            lastError = ts.isTimeout() ? '预审运行超时' : (out.error ?? '');
            if (lastError !== '')
                throw new Error(lastError);
            const parsed = parseReviewResult(out.output);
            if (!parsed.ok)
                throw new Error(parsed.error);
            result = parsed.result;
            lastError = '';
            break;
        }
        catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
        }
    }
    await withInstanceLock(instanceId, () => {
        const instance = readInstance(instanceId);
        if (instance === undefined)
            return;
        const node = planNodeById(instance, nodeId);
        if (node === undefined)
            return;
        const state = nodeStateOf(instance, nodeId);
        if (state.status !== 'in_review' && state.status !== 'failed')
            return;
        const now = new Date().toISOString();
        if (result !== undefined) {
            patchNodeState(instance, nodeId, { status: 'in_review', preReview: { ...result, at: now } });
            appendEvent(instance, 'review/pre_reviewed', {
                nodeId,
                data: {
                    verdict: result.verdict,
                    summary: result.summary,
                    issueCount: result.issues.length,
                    ...(result.blueprintRevision === undefined ? {} : { blueprintRevision: result.blueprintRevision }),
                },
            });
        }
        else {
            const message = lastError || '预审失败';
            patchNodeState(instance, nodeId, { status: 'failed', error: message, preReview: { error: message, at: now } });
            appendEvent(instance, 'node/failed', { nodeId, data: { kind: 'review', error: message } });
        }
        refreshGateInstanceStatus(instance);
        instance.revision += 1;
        writeInstance(instance);
    });
}
/** Move a chat/review node's success downstream (called before the instance is written). */
async function activateGateSuccessors(ctx, instance, sourceNodeId, output) {
    const doc = instance.definitionSnapshot;
    const byId = new Map(doc.nodes.map((node) => [node.id, node]));
    const next = [];
    for (const edge of doc.edges) {
        if (edge.source !== sourceNodeId)
            continue;
        const target = byId.get(edge.target);
        if (target !== undefined)
            next.push(target);
    }
    const reviewIds = await runGateAutomaticNodes(ctx, instance, next, output);
    refreshGateInstanceStatus(instance);
    for (const id of reviewIds)
        queueReviewPreReview(ctx, instance.id, id);
}
/** Best-effort delivery of review feedback into the target chat node's sessions. */
function queueFeedbackInjection(ctx, instanceId, targetNodeId, feedback) {
    setTimeout(() => {
        void injectFeedbackToTarget(ctx, instanceId, targetNodeId, feedback).catch(() => undefined);
    }, 0);
}
async function injectFeedbackToTarget(ctx, instanceId, targetNodeId, feedback) {
    const snapshot = await withInstanceLock(instanceId, () => {
        const instance = readInstance(instanceId);
        if (instance === undefined)
            return undefined;
        const state = nodeStateOf(instance, targetNodeId);
        const sessions = (state.conversations ?? [])
            .filter((conv) => conv.includeInSummary !== false)
            .map((conv) => conv.sessionId);
        const active = state.activeConversationId ?? undefined;
        return { sessions: active !== undefined && sessions.includes(active) ? [active, ...sessions.filter((s) => s !== active)] : sessions };
    });
    if (snapshot === undefined || snapshot.sessions.length === 0)
        return;
    const controller = ctx.get('sessionController');
    if (typeof controller?.prompt !== 'function')
        return;
    let delivered = 0;
    for (const sessionId of snapshot.sessions) {
        try {
            await controller.prompt({
                requestId: `dsh-workflow-feedback-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                sessionId,
                mode: 'queue',
                content: [{ type: 'text', text: feedback }],
            }, AbortSignal.timeout(120_000));
            delivered += 1;
        }
        catch {
            /* best-effort: a missing session is recorded by the caller's round data */
        }
    }
    await withInstanceLock(instanceId, () => {
        const instance = readInstance(instanceId);
        if (instance === undefined)
            return;
        appendEvent(instance, 'feedback/delivered', { nodeId: targetNodeId, data: { delivered, total: snapshot.sessions.length } });
        instance.updatedAt = new Date().toISOString();
        instance.revision += 1;
        writeInstance(instance);
    });
}
async function applyInstanceAction(ctx, body) {
    const instanceId = typeof body.instanceId === 'string' ? body.instanceId : '';
    if (instanceId === '')
        return { status: 400, body: { error: 'instanceId is required' } };
    const action = typeof body.action === 'string' ? body.action : '';
    const requestId = typeof body.requestId === 'string' ? body.requestId : '';
    return withInstanceLock(instanceId, async () => {
        const instance = readInstance(instanceId);
        if (instance === undefined)
            return { status: 404, body: { error: 'instance not found' } };
        if (requestId !== '') {
            const prior = (instance.recentRequests ?? []).find((rec) => rec.requestId === requestId);
            if (prior !== undefined)
                return { status: 200, body: prior.result };
        }
        if (typeof body.expectedRevision === 'number' && body.expectedRevision !== instance.revision) {
            return { status: 409, body: { error: 'revision_conflict', instance } };
        }
        const remember = (outcome) => {
            if (requestId !== '') {
                const list = instance.recentRequests ?? [];
                list.push({ requestId, at: new Date().toISOString(), result: outcome.body });
                instance.recentRequests = list.slice(-20);
                try {
                    writeInstance(instance);
                }
                catch {
                    /* idempotency bookkeeping is best-effort */
                }
            }
            return outcome;
        };
        const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
        if (action === 'run') {
            if (instance.status === 'running') {
                return remember({ status: 409, body: { error: '实例正在运行，如需重新运行请先停止该实例', instance } });
            }
            if (instance.status === 'waiting') {
                return remember({ status: 409, body: { error: '实例正在等待人工处理，暂不能直接运行', instance } });
            }
            // Re-run directly from idle / succeeded / failed / cancelled without requiring a
            // reset; user-provided input and user-entered node data are left untouched.
            const advanced = await advanceInstanceLocked(ctx, instance);
            return remember({ status: 200, body: { ok: true, instance: advanced } });
        }
        if (action === 'reset') {
            if (instance.status === 'running') {
                return remember({ status: 409, body: { error: '实例正在运行，无法重置', instance } });
            }
            stopInstanceRuntime(instance.id);
            // Reset restores the instance as if it were freshly created from its
            // source workflow definition: pick up the latest saved definition when
            // available, then rebuild node states from that snapshot.
            if (instance.workflowId !== undefined && instance.workflowId !== '') {
                const latest = readWorkflow(instance.workflowId) ?? readExample(instance.workflowId);
                if (latest !== undefined) {
                    instance.definitionSnapshot = cloneDefinitionSnapshot(latest);
                    if (typeof latest.name === 'string' && latest.name.trim() !== '') {
                        instance.workflowName = latest.name.trim();
                    }
                }
            }
            resetInstanceRuntime(instance);
            const created = instance.events[0];
            if (created !== undefined && created.type === 'instance/created') {
                created.data = { ...(created.data ?? {}), workflowName: instance.workflowName };
            }
            // Reset also clears data the user manually entered (initial input); node-level
            // user-entered data is cleared via initialNodeStates above.
            delete instance.input;
            instance.updatedAt = new Date().toISOString();
            instance.revision += 1;
            writeInstance(instance);
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (action === 'rename') {
            const raw = typeof payload.name === 'string' ? payload.name.trim() : '';
            if (raw === '')
                return remember({ status: 400, body: { error: '实例名称不能为空' } });
            if (raw.length > 120)
                return remember({ status: 400, body: { error: '实例名称不能超过 120 个字符' } });
            if (raw !== instance.name) {
                instance.name = raw;
                instance.updatedAt = new Date().toISOString();
                instance.revision += 1;
                appendEvent(instance, 'instance/renamed', { data: { name: raw } });
                writeInstance(instance);
            }
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (action === 'delete') {
            if (instance.status === 'running' || instance.status === 'waiting') {
                return remember({
                    status: 409,
                    body: { error: '实例正在运行或等待人工处理，无法删除', instance },
                });
            }
            stopInstanceRuntime(instance.id);
            if (!deleteInstanceRecord(instance.id)) {
                return { status: 500, body: { error: '删除实例失败' } };
            }
            return { status: 200, body: { ok: true, deleted: true, instanceId: instance.id } };
        }
        if (action === 'cancel' || action === 'cancel-instance') {
            if (isTerminalStatus(instance.status)) {
                return remember({ status: 409, body: { error: 'instance already terminal', instance } });
            }
            const reason = typeof payload.reason === 'string' ? payload.reason : undefined;
            stopInstanceRuntime(instance.id);
            for (const [nodeId, state] of Object.entries(instance.nodeStates)) {
                if (state.status === 'working') {
                    const next = { ...state, status: 'skipped' };
                    delete next.error;
                    instance.nodeStates[nodeId] = next;
                }
            }
            instance.status = 'cancelled';
            instance.currentNodeIds = [];
            instance.updatedAt = new Date().toISOString();
            instance.revision += 1;
            appendEvent(instance, 'instance/cancelled', {
                data: { ...(reason === undefined ? {} : { reason }) },
            });
            writeInstance(instance);
            pruneInstances();
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (action === 'run-pre-review') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || node.data?.kind !== 'review') {
                return remember({ status: 400, body: { error: 'nodeId 必须是审批节点', instance } });
            }
            const next = patchNodeState(instance, nodeId, { status: 'in_review' });
            delete next.error;
            delete next.preReview;
            instance.status = 'waiting';
            instance.currentNodeIds = Array.from(new Set([...instance.currentNodeIds, nodeId]));
            instance.updatedAt = new Date().toISOString();
            instance.revision += 1;
            appendEvent(instance, 'review/requested', { nodeId, data: {} });
            writeInstance(instance);
            queueReviewPreReview(ctx, instance.id, nodeId);
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (action === 'submit-review') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || node.data?.kind !== 'chat') {
                return remember({ status: 400, body: { error: 'nodeId 必须是对话节点', instance } });
            }
            const state = nodeStateOf(instance, nodeId);
            if (state.status !== 'working' && state.status !== 'changes_requested') {
                return remember({ status: 409, body: { error: `当前节点状态（${state.status}）不能提交评审`, instance } });
            }
            const requested = Array.isArray(payload.summarySessionIds)
                ? payload.summarySessionIds.filter((item) => typeof item === 'string')
                : undefined;
            const conversations = (state.conversations ?? []).map((conv) => ({
                ...conv,
                includeInSummary: requested === undefined ? conv.includeInSummary !== false : requested.includes(conv.sessionId),
            }));
            const known = new Set(conversations.map((conv) => conv.sessionId));
            if (requested !== undefined) {
                const unknown = requested.filter((id) => !known.has(id));
                if (unknown.length > 0)
                    return remember({ status: 400, body: { error: `summarySessionIds 含未知会话：${unknown.join(', ')}`, instance } });
            }
            const summarySessionIds = conversations.filter((conv) => conv.includeInSummary !== false).map((conv) => conv.sessionId);
            const note = typeof payload.note === 'string' ? payload.note : undefined;
            const next = patchNodeState(instance, nodeId, { status: 'approved', conversations });
            delete next.error;
            delete next.feedback;
            appendEvent(instance, 'chat/submitted', { nodeId, data: { summarySessionIds, ...(note === undefined ? {} : { note }) } });
            const chatOutput = JSON.stringify({
                nodeId,
                label: node.data?.label ?? nodeId,
                status: 'approved',
                summarySessionIds,
                ...(note === undefined ? {} : { note }),
                blueprint: frozenBlueprintOf(instance, nodeId) ?? null,
                conversations: conversations
                    .filter((conv) => conv.includeInSummary !== false)
                    .map((conv) => ({ sessionId: conv.sessionId, title: conv.title })),
            });
            await activateGateSuccessors(ctx, instance, nodeId, chatOutput);
            instance.revision += 1;
            instance.updatedAt = new Date().toISOString();
            writeInstance(instance);
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (action === 'confirm-review') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || node.data?.kind !== 'review') {
                return remember({ status: 400, body: { error: 'nodeId 必须是审批节点', instance } });
            }
            const state = nodeStateOf(instance, nodeId);
            if (state.status !== 'in_review' && state.status !== 'failed') {
                return remember({ status: 409, body: { error: `当前节点状态（${state.status}）不能确认评审`, instance } });
            }
            const verdict = payload.verdict === 'pass' || payload.verdict === 'revise' ? payload.verdict : undefined;
            if (verdict === undefined)
                return remember({ status: 400, body: { error: 'verdict 必须是 pass 或 revise', instance } });
            const preReview = state.preReview;
            if (preReview === undefined)
                return remember({ status: 409, body: { error: '预审尚未完成，无法确认评审', instance } });
            const comment = typeof payload.comment === 'string' ? payload.comment.trim() : '';
            const extraIssues = Array.isArray(payload.issues) ? payload.issues.filter((item) => typeof item === 'string') : [];
            const now = new Date().toISOString();
            if (verdict === 'revise') {
                const effective = effectivePresetOf(instance, node);
                const maxRounds = effectiveMaxRounds(node, effective);
                const roundCount = (state.rounds ?? []).length;
                if (maxRounds > 0 && roundCount >= maxRounds) {
                    return remember({
                        status: 409,
                        body: {
                            error: `已达最大返工轮数（${maxRounds}），请人工确认通过或终止实例`,
                            code: 'max-rounds',
                            maxRounds,
                            rounds: roundCount,
                            instance,
                        },
                    });
                }
            }
            const confirmation = {
                confirmedBy: 'user',
                confirmedAt: now,
                verdict,
                ...(comment === '' ? {} : { comment }),
                ...(extraIssues.length > 0 ? { issues: extraIssues } : {}),
            };
            patchNodeState(instance, nodeId, { confirmation });
            appendEvent(instance, 'review/confirmed', { nodeId, data: { verdict, confirmedBy: 'user', ...(comment === '' ? {} : { comment }), ...(extraIssues.length > 0 ? { issues: extraIssues } : {}) } });
            if (verdict === 'pass') {
                const next = patchNodeState(instance, nodeId, { status: 'approved' });
                delete next.error;
                const passedInputs = reviewInputsFor(instance, nodeId);
                const reviewOutput = JSON.stringify({
                    nodeId,
                    label: node.data?.label ?? nodeId,
                    status: 'approved',
                    verdict: 'pass',
                    summary: typeof preReview.summary === 'string' ? preReview.summary : '',
                    issues: Array.isArray(preReview.issues) ? preReview.issues : [],
                    blueprint: passedInputs.blueprint ?? null,
                    blueprintRevision: preReview.blueprintRevision ?? passedInputs.blueprint?.revision ?? null,
                });
                await activateGateSuccessors(ctx, instance, nodeId, reviewOutput);
            }
            else {
                const resolved = resolveRevertTargetNodeId({
                    nodes: instance.definitionSnapshot.nodes.map((item) => ({ id: item.id, data: { kind: item.data?.kind, label: item.data?.label } })),
                    edges: instance.definitionSnapshot.edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
                }, nodeId, typeof node.data?.revertTargetNodeId === 'string' ? node.data.revertTargetNodeId : null);
                if (!resolved.ok || resolved.targetId === null) {
                    return remember({ status: 409, body: { error: resolved.ok ? '没有可回退的上游对话节点' : resolved.error, instance } });
                }
                const targetId = resolved.targetId;
                const issues = [
                    ...(Array.isArray(preReview.issues) ? preReview.issues : []),
                    ...extraIssues.map((detail) => ({ severity: 'major', category: 'human-confirm', detail })),
                ];
                const summary = typeof preReview.summary === 'string' ? preReview.summary : (preReview.error ?? '');
                const feedback = buildFeedbackText({
                    reviewLabel: node.data?.label ?? nodeId,
                    verdict: 'revise',
                    summary,
                    issues,
                    ...(Array.isArray(preReview.missingResources) ? { missingResources: preReview.missingResources } : {}),
                    ...(comment === '' ? {} : { comment }),
                    ...(preReview.blueprintRevision === undefined ? {} : { blueprintRevision: preReview.blueprintRevision }),
                });
                patchNodeState(instance, targetId, { status: 'changes_requested', feedback });
                const inputs = reviewInputsFor(instance, nodeId);
                const rounds = [...(state.rounds ?? [])];
                rounds.push({
                    round: rounds.length + 1,
                    reviewNodeId: nodeId,
                    targetNodeId: targetId,
                    inputArtifact: inputs.summary,
                    blueprintRevision: preReview.blueprintRevision ?? inputs.blueprint?.revision ?? null,
                    blueprintSnapshot: inputs.blueprint ?? null,
                    preReview,
                    confirmation,
                    feedback,
                    sessions: (nodeStateOf(instance, targetId).conversations ?? []).map((conv) => conv.sessionId),
                    timestamp: now,
                });
                patchNodeState(instance, nodeId, { status: 'changes_requested', rounds, feedback });
                appendEvent(instance, 'feedback/injected', { nodeId, data: { reviewNodeId: nodeId, targetNodeId: targetId, round: rounds.length, summary } });
                queueFeedbackInjection(ctx, instance.id, targetId, feedback);
            }
            refreshGateInstanceStatus(instance);
            instance.revision += 1;
            instance.updatedAt = new Date().toISOString();
            writeInstance(instance);
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (action === 'confirm-blueprint') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || node.data?.kind !== 'chat') {
                return remember({ status: 400, body: { error: 'nodeId 必须是对话节点', instance } });
            }
            const state = nodeStateOf(instance, nodeId);
            const bp = state.blueprint;
            if (bp === undefined || bp === null)
                return remember({ status: 409, body: { error: '当前节点没有待确认的蓝图', instance } });
            const decision = payload.decision === 'confirm' || payload.decision === 'request-changes' ? payload.decision : undefined;
            if (decision === undefined)
                return remember({ status: 400, body: { error: 'decision 必须是 confirm 或 request-changes', instance } });
            if (typeof payload.blueprintRevision === 'number' && payload.blueprintRevision !== bp.revision) {
                return remember({ status: 409, body: { error: 'blueprint_revision_conflict', instance } });
            }
            if (bp.status === 'frozen') {
                if (decision === 'confirm')
                    return remember({ status: 200, body: { ok: true, instance, idempotent: true } });
                return remember({ status: 409, body: { error: '蓝图已冻结，修改请通过对话重新提交', instance } });
            }
            if (bp.status !== 'pending_confirmation') {
                return remember({ status: 409, body: { error: `蓝图当前状态（${bp.status}）不可确认`, instance } });
            }
            const now = new Date().toISOString();
            const comment = typeof payload.comment === 'string' ? payload.comment.trim() : '';
            if (decision === 'confirm') {
                const frozen = { ...bp, status: 'frozen', confirmedBy: 'user', confirmedAt: now, messageRef: 'workbench', ...(comment === '' ? {} : { changeNote: comment }) };
                const history = [...(state.blueprintHistory ?? []), JSON.parse(JSON.stringify(frozen))];
                patchNodeState(instance, nodeId, { blueprint: frozen, blueprintHistory: history });
                appendEvent(instance, 'blueprint/confirmed', { nodeId, data: { revision: frozen.revision, ...(frozen.templateId === undefined ? {} : { templateId: frozen.templateId }), source: frozen.source, action: 'workbench', messageRef: 'workbench' } });
            }
            else {
                patchNodeState(instance, nodeId, { blueprint: { ...bp, status: 'draft', ...(comment === '' ? {} : { changeNote: comment }) } });
                appendEvent(instance, 'blueprint/changes_requested', { nodeId, data: { revision: bp.revision, ...(comment === '' ? {} : { comment }) } });
            }
            instance.revision += 1;
            instance.updatedAt = now;
            writeInstance(instance);
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (action === 'provide-resources') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || node.data?.kind !== 'review') {
                return remember({ status: 400, body: { error: 'nodeId 必须是审批节点', instance } });
            }
            const values = payload.values;
            if (values === null || typeof values !== 'object' || Array.isArray(values)) {
                return remember({ status: 400, body: { error: 'values 必须是对象', instance } });
            }
            const state = nodeStateOf(instance, nodeId);
            const defs = reviewResourceDefs(instance, node);
            const normalized = normalizeProvidedResources(defs, values, state.resourceValues ?? {});
            if (normalized.errors.length > 0)
                return remember({ status: 400, body: { error: normalized.errors.join('；'), instance } });
            patchNodeState(instance, nodeId, { resourceValues: normalized.updated, resourceMissing: normalized.missing });
            appendEvent(instance, 'resource/provided', { nodeId, data: { keys: Object.keys(values), ...(normalized.missing.length > 0 ? { missing: normalized.missing } : {}) } });
            instance.revision += 1;
            instance.updatedAt = new Date().toISOString();
            writeInstance(instance);
            return remember({ status: 200, body: { ok: true, instance, missing: normalized.missing } });
        }
        if (action === 'list-sessions') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || !isReviewGateNode(node)) {
                return remember({ status: 400, body: { error: 'nodeId 必须是对话或审批节点', instance } });
            }
            const resolved = resolutionForInstanceNode(instance, node);
            if (resolved.preset === undefined || !resolved.resolution.ok) {
                return remember({ status: 400, body: { error: resolved.resolution.errors.join('；'), instance } });
            }
            let workspaceId = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() !== ''
                ? payload.workspaceId.trim()
                : (instance.workspaceId ?? instance.definitionSnapshot.executionWorkspaceId ?? '');
            if (workspaceId === '') {
                const fallback = await ensureDefaultWorkspace(ctx);
                workspaceId = fallback?.id ?? '';
            }
            const registry = ctx.get('workspaceRegistry');
            const workspace = workspaceId === '' ? undefined : registry?.get(workspaceId);
            if (workspace === undefined)
                return remember({ status: 404, body: { error: '执行工作区不存在', instance } });
            const sessionsCtx = ctx.get('sessions');
            const agents = ctx.get('agents');
            const archived = archivedSessionIds();
            const basePresetId = resolved.resolution.effective.presetId;
            const targetPresetId = resolved.resolution.derivedPresetId ?? basePresetId;
            const rows = [];
            for (const raw of workspace.sessionIds ?? []) {
                if (typeof raw !== 'string' || raw === '')
                    continue;
                if (archived !== undefined && archived.has(raw))
                    continue;
                const session = sessionsCtx?.get(raw);
                const presetId = recordedSessionPreset(ctx, raw, session, agents);
                rows.push({ sessionId: raw, title: sessionTitleOf(session) ?? raw, presetId });
            }
            return remember({
                status: 200,
                body: {
                    ok: true,
                    workspaceId,
                    basePresetId,
                    targetPresetId,
                    ...(resolved.resolution.derivedPresetId === undefined ? {} : { derivedPresetId: resolved.resolution.derivedPresetId }),
                    sessions: rows,
                },
            });
        }
        if (action === 'attach-conversation') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || !isReviewGateNode(node)) {
                return remember({ status: 400, body: { error: 'nodeId 必须是对话或审批节点', instance } });
            }
            const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
            if (sessionId === '')
                return remember({ status: 400, body: { error: 'sessionId is required', instance } });
            const resolved = resolutionForInstanceNode(instance, node);
            if (resolved.preset === undefined || !resolved.resolution.ok) {
                return remember({ status: 400, body: { error: resolved.resolution.errors.join('；'), instance } });
            }
            let workspaceId = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() !== ''
                ? payload.workspaceId.trim()
                : (instance.workspaceId ?? instance.definitionSnapshot.executionWorkspaceId ?? '');
            if (workspaceId === '') {
                const fallback = await ensureDefaultWorkspace(ctx);
                workspaceId = fallback?.id ?? '';
            }
            const registry = ctx.get('workspaceRegistry');
            if (registry === undefined)
                return remember({ status: 503, body: { error: 'workspaceRegistry unavailable on this host', instance } });
            const workspace = registry.get(workspaceId);
            if (workspace === undefined)
                return remember({ status: 404, body: { error: '执行工作区不存在', instance } });
            if (Array.isArray(workspace.sessionIds) && !workspace.sessionIds.some((item) => item === sessionId)) {
                return remember({ status: 409, body: { error: '所选会话不属于该节点的执行工作区', code: 'workspace-mismatch', instance } });
            }
            const binding = locateSessionBinding(sessionId);
            if (binding !== undefined && (binding.instanceId !== instance.id || binding.nodeId !== nodeId)) {
                return remember({ status: 409, body: { error: '该会话已绑定到另一个工作流节点，不能重复绑定', code: 'session-already-bound', instance } });
            }
            const state = nodeStateOf(instance, nodeId);
            if ((state.conversations ?? []).some((conv) => conv.sessionId === sessionId)) {
                return remember({ status: 409, body: { error: '该会话已绑定到当前节点', code: 'session-already-attached', instance } });
            }
            const sessionsCtx = ctx.get('sessions');
            const agents = ctx.get('agents');
            const session = sessionsCtx?.get(sessionId);
            const recorded = recordedSessionPreset(ctx, sessionId, session, agents);
            const basePresetId = resolved.resolution.effective.presetId;
            const derivedId = resolved.resolution.derivedPresetId;
            let presetApplied = 'full';
            if (derivedId !== undefined) {
                if (recorded === derivedId) {
                    presetApplied = 'full';
                }
                else if (recorded === basePresetId || recorded === null) {
                    if (payload.allowBaseOnly !== true) {
                        return remember({
                            status: 409,
                            body: {
                                error: '当前会话预设与节点宿主组成覆盖不一致：需新建会话以应用覆盖，或继续使用原会话（不应用宿主组成覆盖）',
                                code: 'preset-mismatch',
                                basePresetId,
                                derivedPresetId: derivedId,
                                canCreateNew: true,
                                instance,
                            },
                        });
                    }
                    presetApplied = 'base-only';
                }
                else {
                    return remember({
                        status: 409,
                        body: {
                            error: '该会话的预设与节点预设不相关：仅可选择节点预设或其派生预设，或先调整节点预设',
                            code: 'preset-unsupported',
                            basePresetId,
                            derivedPresetId: derivedId,
                            instance,
                        },
                    });
                }
            }
            else if (recorded !== null && recorded !== basePresetId) {
                return remember({
                    status: 409,
                    body: {
                        error: '该会话的预设与节点预设不一致：仅可选择节点预设或其派生预设，或先调整节点预设',
                        code: 'preset-unsupported',
                        basePresetId,
                        instance,
                    },
                });
            }
            const title = typeof payload.title === 'string' && payload.title.trim() !== ''
                ? payload.title.trim().slice(0, 80)
                : (sessionTitleOf(session) ?? sessionId);
            const conversation = {
                sessionId,
                title,
                presetId: recorded ?? basePresetId,
                source: 'existing',
                workspaceId,
                includeInSummary: true,
                presetApplied,
            };
            const conversations = [...(state.conversations ?? []), conversation];
            const next = patchNodeState(instance, nodeId, {
                conversations,
                activeConversationId: state.activeConversationId ?? sessionId,
                effectivePresetConfig: resolved.resolution.effective,
                ...(derivedId === undefined ? {} : { derivedPresetId: derivedId }),
            });
            if (node.data?.kind === 'chat' && next.status === 'pending')
                next.status = 'working';
            appendEvent(instance, 'conversation/attached', {
                nodeId,
                data: {
                    sessionId,
                    title,
                    presetId: conversation.presetId,
                    workspaceId,
                    presetApplied,
                    ...(derivedId === undefined ? {} : { derivedPresetId: derivedId, basePresetId }),
                },
            });
            if (instance.status !== 'idle')
                refreshGateInstanceStatus(instance);
            instance.revision += 1;
            instance.updatedAt = new Date().toISOString();
            writeInstance(instance);
            return remember({ status: 200, body: { ok: true, instance, conversation } });
        }
        if (action === 'add-conversation') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || !isReviewGateNode(node)) {
                return remember({ status: 400, body: { error: 'nodeId 必须是对话或审批节点', instance } });
            }
            const state = nodeStateOf(instance, nodeId);
            const resolved = resolutionForInstanceNode(instance, node);
            if (resolved.preset === undefined) {
                return remember({ status: 400, body: { error: resolved.resolution.errors.join('；'), instance } });
            }
            const resolution = resolved.resolution;
            if (!resolution.ok)
                return remember({ status: 400, body: { error: resolution.errors.join('；'), instance } });
            const controller = ctx.get('sessionController');
            if (controller === undefined)
                return remember({ status: 503, body: { error: 'sessionController unavailable on this host', instance } });
            let workspaceId = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() !== ''
                ? payload.workspaceId.trim()
                : (instance.workspaceId ?? instance.definitionSnapshot.executionWorkspaceId ?? '');
            if (workspaceId === '') {
                const fallback = await ensureDefaultWorkspace(ctx);
                workspaceId = fallback?.id ?? '';
            }
            if (workspaceId === '')
                return remember({ status: 400, body: { error: '没有可用的执行工作区', instance } });
            const derived = await ensureDerivedPreset(ctx, resolution, resolved.preset);
            if (!derived.ok)
                return remember({ status: 502, body: { error: derived.error, instance } });
            const sessionPresetId = derived.id;
            let created;
            try {
                created = await controller.create({ workspaceId, agentPreset: sessionPresetId });
            }
            catch (error) {
                return remember({ status: 502, body: { error: `创建会话失败：${error instanceof Error ? error.message : String(error)}`, instance } });
            }
            const conversations = [...(state.conversations ?? [])];
            const title = typeof payload.title === 'string' && payload.title.trim() !== ''
                ? payload.title.trim().slice(0, 80)
                : `${node.data?.label ?? nodeId} · 会话 ${conversations.length + 1}`;
            try {
                await controller.rename({ sessionId: created.sessionId, title });
            }
            catch {
                /* the title is cosmetic */
            }
            const conversation = {
                sessionId: created.sessionId,
                title,
                presetId: created.agentPreset ?? sessionPresetId,
                source: 'created',
                workspaceId,
                includeInSummary: true,
                presetApplied: 'full',
            };
            conversations.push(conversation);
            const next = patchNodeState(instance, nodeId, {
                conversations,
                activeConversationId: state.activeConversationId ?? created.sessionId,
                effectivePresetConfig: resolution.effective,
                ...(resolution.derivedPresetId === undefined ? {} : { derivedPresetId: resolution.derivedPresetId }),
            });
            if (node.data?.kind === 'chat' && next.status === 'pending')
                next.status = 'working';
            appendEvent(instance, 'conversation/created', {
                nodeId,
                data: {
                    sessionId: created.sessionId,
                    title,
                    presetId: conversation.presetId,
                    workspaceId,
                    ...(resolution.derivedPresetId === undefined ? {} : { derivedPresetId: resolution.derivedPresetId, basePresetId: resolution.effective.presetId }),
                    overriddenKeys: resolution.overriddenKeys,
                },
            });
            if (instance.status !== 'idle')
                refreshGateInstanceStatus(instance);
            instance.revision += 1;
            instance.updatedAt = new Date().toISOString();
            writeInstance(instance);
            void pushSessionContext(ctx, created.sessionId, buildSessionContext(instance, node, resolution.effective));
            return remember({ status: 200, body: { ok: true, instance, conversation } });
        }
        if (action === 'select-conversation' || action === 'update-conversation' || action === 'remove-conversation') {
            const nodeId = typeof body.nodeId === 'string' ? body.nodeId : '';
            const node = planNodeById(instance, nodeId);
            if (node === undefined || !isReviewGateNode(node)) {
                return remember({ status: 400, body: { error: 'nodeId 必须是对话或审批节点', instance } });
            }
            const state = nodeStateOf(instance, nodeId);
            const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
            const conversations = state.conversations ?? [];
            if (!conversations.some((conv) => conv.sessionId === sessionId)) {
                return remember({ status: 404, body: { error: `会话不存在：${sessionId}`, instance } });
            }
            if (action === 'select-conversation') {
                patchNodeState(instance, nodeId, { activeConversationId: sessionId });
                appendEvent(instance, 'conversation/selected', { nodeId, data: { sessionId } });
            }
            else if (action === 'update-conversation') {
                const includeInSummary = payload.includeInSummary === true;
                patchNodeState(instance, nodeId, {
                    conversations: conversations.map((conv) => (conv.sessionId === sessionId ? { ...conv, includeInSummary } : conv)),
                });
            }
            else {
                const remaining = conversations.filter((conv) => conv.sessionId !== sessionId);
                patchNodeState(instance, nodeId, {
                    conversations: remaining,
                    activeConversationId: state.activeConversationId === sessionId ? (remaining[0]?.sessionId ?? null) : state.activeConversationId,
                });
                appendEvent(instance, 'conversation/removed', { nodeId, data: { sessionId } });
            }
            instance.revision += 1;
            instance.updatedAt = new Date().toISOString();
            writeInstance(instance);
            return remember({ status: 200, body: { ok: true, instance } });
        }
        if (INSTANCE_BUSINESS_ACTIONS.has(action)) {
            return remember({ status: 400, body: { error: `action "${action}" 需要提供 nodeId / payload` } });
        }
        return { status: 400, body: { error: `unknown instance action: ${action}` } };
    });
}
/**
 * Find the next fire time strictly after `from` (host local time).
 *
 * Supports both classic 5-field cron (`分 时 日 月 周`, fires at second 0) and
 * 6-field cron with seconds precision (`秒 分 时 日 月 周`).
 */
function nextCronFire(cron, from) {
    const f = cron.trim().split(/\s+/);
    if (f.length !== 5 && f.length !== 6)
        return null;
    const hasSeconds = f.length === 6;
    const secP = hasSeconds ? parseCronField(f[0], 0, 59) : (v) => v === 0;
    const minP = parseCronField(f[hasSeconds ? 1 : 0], 0, 59);
    const hrP = parseCronField(f[hasSeconds ? 2 : 1], 0, 23);
    const dayP = parseCronField(f[hasSeconds ? 3 : 2], 1, 31);
    const monP = parseCronField(f[hasSeconds ? 4 : 3], 1, 12);
    const dowP = parseCronField(f[hasSeconds ? 5 : 4], 0, 6);
    const seconds = [];
    const minutes = [];
    const hours = [];
    for (let s = 0; s < 60; s++)
        if (secP(s))
            seconds.push(s);
    for (let m = 0; m < 60; m++)
        if (minP(m))
            minutes.push(m);
    for (let h = 0; h < 24; h++)
        if (hrP(h))
            hours.push(h);
    if (seconds.length === 0 || minutes.length === 0 || hours.length === 0)
        return null;
    // Strictly after `from`, rounded up to the next whole second.
    const startMs = Math.floor(from.getTime() / 1000) * 1000 + 1000;
    const start = new Date(startMs);
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    for (let dayOffset = 0; dayOffset < 366 * 2; dayOffset++) {
        const day = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + dayOffset);
        if (!monP(day.getMonth() + 1))
            continue;
        if (!dayP(day.getDate()))
            continue;
        if (!dowP(day.getDay()))
            continue;
        for (const h of hours) {
            if (dayOffset === 0 && h < start.getHours())
                continue;
            for (const m of minutes) {
                if (dayOffset === 0 && h === start.getHours() && m < start.getMinutes())
                    continue;
                for (const s of seconds) {
                    if (dayOffset === 0 &&
                        h === start.getHours() &&
                        m === start.getMinutes() &&
                        s < start.getSeconds()) {
                        continue;
                    }
                    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, s, 0);
                }
            }
        }
    }
    return null;
}
/**
 * Single-timer scheduler over the durable anchor.
 *
 * The timer only decides WHEN to look; the durable `nextFireAt` decides WHAT is
 * due. Arming for the earliest anchor (clamped below Node's 2^31-1 ms timer
 * ceiling) is enough: any anchor that passes while the process is asleep or
 * stopped is still in the past when the next look happens, so it fires late
 * instead of being skipped.
 */
let scheduleTimer;
const MAX_TIMER_DELAY_MS = 2_147_000_000;
/** Re-arm the single timer for the earliest active anchor; never fires anything. */
function armScheduler(ctx) {
    if (scheduleTimer !== undefined) {
        clearTimeout(scheduleTimer);
        scheduleTimer = undefined;
    }
    let next;
    for (const schedule of loadSchedules()) {
        if (schedule.status === 'ended' || schedule.nextFireAt === undefined)
            continue;
        const at = Date.parse(schedule.nextFireAt);
        if (!Number.isFinite(at))
            continue;
        if (next === undefined || at < next)
            next = at;
    }
    if (next === undefined)
        return;
    const delay = Math.min(Math.max(0, next - Date.now()), MAX_TIMER_DELAY_MS);
    scheduleTimer = setTimeout(() => {
        scheduleTimer = undefined;
        driveSchedules(ctx);
    }, delay);
    // Do not let a pending occurrence keep the host process alive on its own.
    scheduleTimer.unref?.();
}
/**
 * Deliver every occurrence that is due, then re-arm.
 *
 * For each due record the anchor is advanced and persisted BEFORE its workflow
 * runs: a crash mid-run must cost that run, not replay it forever. Several
 * missed occurrences of a daily task deliver ONCE (the anchor jumps to the next
 * future time), which is what a late reminder means.
 */
function driveSchedules(ctx) {
    const now = new Date();
    const nowMs = now.getTime();
    const schedules = loadSchedules();
    const due = schedules.filter((schedule) => {
        if (schedule.status === 'ended' || schedule.nextFireAt === undefined)
            return false;
        const at = Date.parse(schedule.nextFireAt);
        return Number.isFinite(at) && at <= nowMs;
    });
    if (due.length > 0) {
        for (const schedule of due) {
            const next = nextCronFire(schedule.cron, now);
            schedule.nextFireAt = next === null ? undefined : next.toISOString();
            schedule.lastFired = now.toISOString().slice(0, 19);
            const doc = schedule.doc;
            if (doc === undefined) {
                console.info(`[dsh-workflow] schedule "${schedule.name}" has no workflow snapshot; skipping`);
                continue;
            }
            const limit = typeof schedule.maxConcurrent === 'number' && Number.isFinite(schedule.maxConcurrent) && schedule.maxConcurrent > 0
                ? Math.floor(schedule.maxConcurrent)
                : undefined;
            if (limit !== undefined &&
                countActiveInstances((i) => i.trigger === 'schedule' && i.sourceRef?.scheduleId === schedule.id) >= limit) {
                console.info(`[dsh-workflow] schedule "${schedule.name}" hit maxConcurrent ${limit}; this occurrence is skipped`);
                continue;
            }
            try {
                const instance = createInstanceRecord({
                    doc,
                    workflowName: schedule.name,
                    trigger: 'schedule',
                    sourceRef: { scheduleId: schedule.id },
                    workspaceId: doc.executionWorkspaceId ?? null,
                    input: schedule.input ?? '',
                });
                console.info(`[dsh-workflow] scheduled instance "${schedule.name}" created (idle): ${instance.id}`);
            }
            catch (error) {
                console.info(`[dsh-workflow] scheduled instance "${schedule.name}" failed: ${String(error)}`);
            }
        }
        saveSchedules(schedules);
    }
    armScheduler(ctx);
}
/**
 * Give an active record a future anchor.
 *
 * A record without one (written before the anchor existed, or just re-enabled)
 * starts from the next occurrence — no catch-up, because nothing recorded that a
 * fire was owed. A record that HAS an anchor keeps it even when it is in the
 * past, which is exactly the overdue state the catch-up path needs.
 */
function ensureScheduleAnchor(schedule, now = new Date()) {
    if (schedule.status === 'ended')
        return;
    const current = schedule.nextFireAt === undefined ? Number.NaN : Date.parse(schedule.nextFireAt);
    if (Number.isFinite(current))
        return;
    const next = nextCronFire(schedule.cron, now);
    schedule.nextFireAt = next === null ? undefined : next.toISOString();
}
/** One-time migration for records saved by the minute-matching engine. */
function backfillScheduleAnchors(now = new Date()) {
    const schedules = loadSchedules();
    let changed = false;
    for (const schedule of schedules) {
        const before = schedule.nextFireAt;
        ensureScheduleAnchor(schedule, now);
        if (schedule.nextFireAt !== before)
            changed = true;
    }
    if (changed)
        saveSchedules(schedules);
}
/* --------------------------- capability report --------------------------- */
/** Every route this plugin owns; reported by the health probe. */
/** Waiting instances that need a human decision (approval, blueprint confirmation, failed node). */
function instanceAttentionReport() {
    const items = [];
    const now = Date.now();
    for (const instance of listInstanceRecords()) {
        if (instance.status !== 'waiting')
            continue;
        let found = false;
        for (const [nodeId, state] of Object.entries(instance.nodeStates)) {
            const node = planNodeById(instance, nodeId);
            if (node === undefined)
                continue;
            const label = node.data?.label ?? nodeId;
            const kind = node.data?.kind ?? '';
            const blueprint = state.blueprint;
            let reason;
            if (kind === 'review' && state.status === 'in_review' && state.preReview !== undefined && state.confirmation === undefined) {
                const pre = state.preReview;
                if (pre.error === undefined)
                    reason = 'review-pending-confirmation';
            }
            else if (kind === 'chat' && blueprint?.status === 'pending_confirmation') {
                reason = 'blueprint-pending-confirmation';
            }
            else if (state.status === 'changes_requested') {
                reason = 'changes-requested';
            }
            else if (state.status === 'failed') {
                reason = 'node-failed';
            }
            if (reason === undefined)
                continue;
            found = true;
            const updated = Date.parse(instance.updatedAt);
            items.push({
                instanceId: instance.id,
                instanceName: instance.name,
                workflowName: instance.workflowName,
                nodeId,
                label,
                kind,
                reason,
                since: instance.updatedAt,
                ...(Number.isFinite(updated) ? { ageMs: Math.max(0, now - updated) } : {}),
            });
        }
        if (!found && instance.currentNodeIds.length > 0) {
            items.push({
                instanceId: instance.id,
                instanceName: instance.name,
                workflowName: instance.workflowName,
                nodeId: instance.currentNodeIds[0],
                label: instance.currentNodeIds[0],
                kind: '',
                reason: 'waiting',
                since: instance.updatedAt,
            });
        }
    }
    return { items, count: items.length };
}
const ROUTES = [
    '/dsh-workflow/run',
    '/dsh-workflow/run-agent',
    '/dsh-workflow/instances',
    '/dsh-workflow/instances/list',
    '/dsh-workflow/instances/attention',
    '/dsh-workflow/instances/detail',
    '/dsh-workflow/instances/import',
    '/dsh-workflow/instances/action',
    '/dsh-workflow/instances/cancel',
    '/dsh-workflow/models',
    '/dsh-workflow/workspaces',
    '/dsh-workflow/runner',
    '/dsh-workflow/schedule',
    '/dsh-workflow/schedules',
    '/dsh-workflow/workflows',
    '/dsh-workflow/workflow',
    '/dsh-workflow/workflow/rename',
    '/dsh-workflow/workflow/delete',
    '/dsh-workflow/listeners',
    '/dsh-workflow/listener/start',
    '/dsh-workflow/listener/stop',
    '/dsh-workflow/listener/restart',
    '/dsh-workflow/listener/delete',
    '/dsh-workflow/listener/runs/clear',
    '/dsh-workflow/listener/logs',
    '/dsh-workflow/automations',
    '/dsh-workflow/runs',
    '/dsh-workflow/runs/delete',
    '/dsh-workflow/runs/archive',
    '/dsh-workflow/run-detail',
    '/dsh-workflow/record-run',
    '/dsh-workflow/health',
    '/dsh-workflow/presets',
    '/dsh-workflow/presets/detail',
];
/**
 * A real runtime self-test: the same path a Code node takes (a Python program
 * run through the host subprocess), so a missing or broken interpreter shows up
 * as a failed probe instead of an unexplained empty node result.
 */
async function runtimeSelfTest(timeoutMs = 15_000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('self-test timeout')), timeoutMs);
    try {
        const out = await runScriptCode('console.log(JSON.stringify({ ok: true, node: process.version }))', '', controller.signal);
        if (out.error)
            return { ok: false, error: out.error.message, language: 'esm-js' };
        let value = out.value;
        if (typeof value === 'string') {
            try {
                value = JSON.parse(value);
            }
            catch {
                /* plain-text completion is still a successful probe */
            }
        }
        return { ok: true, value, language: 'esm-js' };
    }
    catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
            language: 'esm-js',
        };
    }
    finally {
        clearTimeout(timer);
    }
}
/** Which Workspace each runner session belongs to, and its current state. */
async function runnerReport(ctx) {
    const registry = ctx.get('workspaceRegistry');
    if (registry === undefined)
        return { workspaces: [], lastWorkspaceId: null, defaultWorkspaceId: null };
    const defaultWs = await ensureDefaultWorkspace(ctx);
    const settings = loadSettings();
    const defaultWorkspaceId = defaultWs?.id ?? settings.defaultWorkspaceId ?? null;
    const agents = ctx.get('agents');
    const archived = archivedSessionIds();
    return {
        lastWorkspaceId: settings.lastWorkspaceId ?? null,
        defaultWorkspaceId,
        defaultWorkspaceDir: defaultWorkspaceDir(),
        bootstrap: lastBootstrap,
        workspaces: registry.list().map((workspace) => {
            const binding = settings.bindings[workspace.id];
            return {
                id: workspace.id,
                title: workspace.title,
                path: workspace.path ?? null,
                isDefault: workspace.id === defaultWorkspaceId,
                runner: binding === undefined
                    ? null
                    : {
                        sessionId: binding.sessionId,
                        title: binding.title,
                        createdAt: binding.createdAt,
                        live: agents?.get(binding.sessionId) !== undefined,
                        // `null` means the archive set could not be read at all.
                        archived: archived === undefined ? null : archived.has(binding.sessionId),
                    },
            };
        }),
    };
}
/** Review-gate capability snapshot: preset availability and tool bridge state. */
async function reviewGateReport(ctx) {
    const catalog = loadPresetCatalog();
    const out = {
        defaultPreset: 'developer-mode',
        presetAvailable: false,
        toolsBridge: isReviewToolHandlerInstalled(),
        derivedPresets: derivedPresetIds(),
        presetDiagnostics: catalog.diagnostics,
    };
    try {
        const registry = ctx.get('agentPresets');
        if (typeof registry?.list === 'function') {
            const rows = await registry.list();
            const row = rows.find((item) => item.id === 'developer-mode');
            out.presetAvailable = row !== undefined && row.broken === undefined;
            if (row?.broken !== undefined)
                out.presetBroken = row.broken;
            out.presets = rows.map((item) => item.id);
        }
    }
    catch (error) {
        out.presetError = error instanceof Error ? error.message : String(error);
    }
    const controller = ctx.get('sessionController');
    out.sessionPresetSupported = typeof controller?.create === 'function';
    return out;
}
/** The capability snapshot the health route returns and activation persists. */
async function capabilityReport(ctx) {
    const subagents = ctx.get('subagents');
    const agents = ctx.get('agents');
    const llm = ctx.get('llm');
    const liveAgents = agents === undefined ? null : agents.list();
    let providers = [];
    if (llm) {
        try {
            providers = (await llm.listProviders()).map((p) => p.id);
        }
        catch {
            providers = [];
        }
    }
    return {
        plugin: 'dsh-workflow',
        revision: BUILD_REVISION,
        checkedAt: new Date().toISOString(),
        routes: ROUTES,
        services: {
            webServer: ctx.get('webServer') !== undefined,
            // ESM JS executed by the host Node runtime (`node --input-type=module -e <code>`).
            script: { language: 'ESM JS', runtime: process.version, hardTimeoutMs: SCRIPT_HARD_TIMEOUT_MS },
            agents: liveAgents === null
                ? null
                : {
                    live: liveAgents.length,
                    roots: liveAgents.filter((agent) => agent.session?.header?.parentSession === undefined).length,
                },
            subagents: subagents === undefined ? null : { providers: subagentProviderNames(subagents) },
            llm: llm === undefined ? null : { providers },
        },
        runner: await runnerReport(ctx),
        instances: instanceStats(),
        reviewGate: await reviewGateReport(ctx),
        selfTest: await runtimeSelfTest(),
    };
}
/** Persist the capability snapshot so a failed node can be diagnosed offline. */
async function writeHealthFile(ctx) {
    try {
        writeJson(join(dataDir(), 'health.json'), await capabilityReport(ctx));
    }
    catch {
        /* diagnostics are best-effort */
    }
}
let reviewToolHandlerDispose;
/** Find the instance + node that owns a conversation session. */
function locateSessionBinding(sessionId) {
    for (const instance of listInstanceRecords()) {
        for (const [nodeId, state] of Object.entries(instance.nodeStates)) {
            if ((state.conversations ?? []).some((conv) => conv.sessionId === sessionId))
                return { instanceId: instance.id, nodeId };
        }
    }
    return undefined;
}
/** Install the review-gate tool handler called by `@qgao233/dsh-workflow/tools`. */
function attachReviewToolHandler(ctx) {
    reviewToolHandlerDispose?.();
    reviewToolHandlerDispose = setReviewToolHandler(async (call) => {
        const sessionId = call.sessionId;
        if (sessionId === undefined || sessionId === '') {
            return { ok: false, status: 'error', errors: ['无法确定调用会话（缺少 session 上下文）'] };
        }
        const binding = locateSessionBinding(sessionId);
        if (binding === undefined) {
            return { ok: false, status: 'error', errors: ['当前会话未绑定到任何工作流实例节点'] };
        }
        return withInstanceLock(binding.instanceId, async () => {
            const instance = readInstance(binding.instanceId);
            if (instance === undefined)
                return { ok: false, status: 'error', errors: ['instance not found'] };
            const node = planNodeById(instance, binding.nodeId);
            if (node === undefined)
                return { ok: false, status: 'error', errors: ['node not found'] };
            const state = nodeStateOf(instance, binding.nodeId);
            const now = new Date().toISOString();
            if (call.tool === 'confirm_project_blueprint') {
                if (node.data?.kind !== 'chat') {
                    return { ok: false, status: 'error', errors: ['confirm_project_blueprint 只能在对话节点会话中调用'] };
                }
                const resolved = resolutionForInstanceNode(instance, node);
                const resolution = resolved.resolution;
                if (!resolution.ok)
                    return { ok: false, status: 'error', errors: resolution.errors };
                const rawBlueprint = call.args.blueprint;
                const blueprintInput = rawBlueprint !== null && typeof rawBlueprint === 'object' && !Array.isArray(rawBlueprint)
                    ? rawBlueprint
                    : {};
                const changeNote = typeof call.args.changeNote === 'string' && call.args.changeNote.trim() !== '' ? call.args.changeNote.trim() : undefined;
                const validated = validateBlueprintInput({ templateId: blueprintInput.templateId, source: blueprintInput.source, ends: blueprintInput.ends, resources: blueprintInput.resources }, resolution.effective, changeNote);
                if (!validated.ok || validated.draft === undefined)
                    return { ok: false, status: 'error', errors: validated.errors };
                const prior = state.blueprint;
                const sameContent = prior !== undefined && prior !== null && blueprintComparable(prior) === blueprintComparable(validated.draft);
                if (prior !== undefined && prior !== null && prior.status === 'frozen' && sameContent) {
                    return { ok: true, status: 'frozen', revision: prior.revision, idempotent: true };
                }
                const revision = prior === undefined || prior === null ? 1 : prior.status === 'frozen' ? prior.revision + 1 : prior.revision;
                const confirmationRaw = call.args.confirmation;
                const confirmation = confirmationRaw !== null && typeof confirmationRaw === 'object' && !Array.isArray(confirmationRaw)
                    ? confirmationRaw
                    : undefined;
                const evidence = confirmation?.kind === 'user-reply' && typeof confirmation.evidence === 'string' && confirmation.evidence.trim() !== ''
                    ? confirmation.evidence.trim()
                    : undefined;
                const frozen = evidence !== undefined;
                const blueprint = {
                    ...validated.draft,
                    revision,
                    status: frozen ? 'frozen' : 'pending_confirmation',
                    ...(frozen ? { confirmedBy: 'user', confirmedAt: now, messageRef: evidence } : {}),
                };
                const patch = { blueprint };
                if (frozen) {
                    patch.blueprintHistory = [...(state.blueprintHistory ?? []), JSON.parse(JSON.stringify(blueprint))];
                }
                patchNodeState(instance, binding.nodeId, patch);
                appendEvent(instance, frozen ? 'blueprint/confirmed' : 'blueprint/pending', {
                    nodeId: binding.nodeId,
                    data: {
                        revision,
                        ...(blueprint.templateId === undefined ? {} : { templateId: blueprint.templateId }),
                        source: blueprint.source,
                        action: frozen ? 'user-reply' : 'pending',
                        ...(frozen ? { messageRef: evidence } : {}),
                    },
                });
                instance.revision += 1;
                instance.updatedAt = now;
                writeInstance(instance);
                return { ok: true, status: blueprint.status, revision };
            }
            if (node.data?.kind !== 'review') {
                return { ok: false, status: 'error', errors: ['provide_approval_resources 只能在审批节点会话中调用'] };
            }
            const rawResources = Array.isArray(call.args.resources) ? call.args.resources : [];
            const values = {};
            for (const item of rawResources) {
                if (item === null || typeof item !== 'object' || Array.isArray(item))
                    continue;
                const rec = item;
                const key = typeof rec.key === 'string' ? rec.key : '';
                if (key === '')
                    continue;
                values[key] = rec.secretRef !== undefined ? { secretRef: rec.secretRef } : rec.value;
            }
            const defs = reviewResourceDefs(instance, node);
            const normalized = normalizeProvidedResources(defs, values, state.resourceValues ?? {});
            if (normalized.errors.length > 0)
                return { ok: false, status: 'error', errors: normalized.errors };
            patchNodeState(instance, binding.nodeId, { resourceValues: normalized.updated, resourceMissing: normalized.missing });
            appendEvent(instance, 'resource/provided', {
                nodeId: binding.nodeId,
                data: { keys: Object.keys(values), ...(normalized.missing.length > 0 ? { missing: normalized.missing } : {}) },
            });
            instance.revision += 1;
            instance.updatedAt = now;
            writeInstance(instance);
            return { ok: true, provided: Object.keys(values), missing: normalized.missing };
        });
    });
}
/** Re-register derived presets recorded by waiting instances after a host restart. */
async function rehydrateDerivedPresets(ctx) {
    const seen = new Set();
    for (const instance of listInstanceRecords()) {
        for (const state of Object.values(instance.nodeStates)) {
            const derivedId = state.derivedPresetId;
            const effective = state.effectivePresetConfig;
            if (typeof derivedId !== 'string' || derivedId === '' || effective === undefined || effective === null)
                continue;
            if (seen.has(derivedId))
                continue;
            seen.add(derivedId);
            const ensured = await ensureDerivedPresetFromEffective(ctx, derivedId, effective);
            if (!ensured.ok) {
                console.warn(`[dsh-workflow] failed to rehydrate derived preset ${derivedId}: ${ensured.error}`);
            }
        }
    }
}
export function apply(ctx) {
    // `inject: ['webServer']` guarantees this is present when apply runs.
    const webServer = ctx.webServer;
    attachReviewToolHandler(ctx);
    ctx.effect(() => {
        const disposers = [];
        // --- workflow instances ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/instances',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 4 * 1024 * 1024));
                    let doc;
                    let workflowId;
                    if (body?.doc &&
                        typeof body.doc === 'object' &&
                        Array.isArray(body.doc.nodes) &&
                        Array.isArray(body.doc.edges)) {
                        doc = body.doc;
                        workflowId = typeof body.workflowId === 'string' && body.workflowId !== '' ? body.workflowId : undefined;
                    }
                    else if (typeof body?.workflowId === 'string' && body.workflowId !== '') {
                        const saved = readWorkflow(body.workflowId);
                        const example = saved === undefined ? readExample(body.workflowId) : undefined;
                        doc = saved ?? example;
                        workflowId = body.workflowId;
                        if (doc === undefined)
                            return sendJson(response, 404, { error: 'workflow not found' });
                    }
                    if (doc === undefined)
                        return sendJson(response, 400, { error: 'workflowId or doc is required' });
                    const instanceReviewGateErrors = validateReviewGateDocument(doc);
                    if (instanceReviewGateErrors.length > 0) {
                        return sendJson(response, 400, { error: instanceReviewGateErrors.join('；'), errors: instanceReviewGateErrors });
                    }
                    const requestedTrigger = body?.trigger === 'webhook' ? 'webhook' : 'manual';
                    const requestId = typeof body?.requestId === 'string' && body.requestId !== '' ? body.requestId : undefined;
                    const explicitWorkspaceId = typeof body?.workspaceId === 'string' && body.workspaceId !== '' ? body.workspaceId : undefined;
                    let workspaceId;
                    if (explicitWorkspaceId !== undefined) {
                        workspaceId = explicitWorkspaceId;
                    }
                    else {
                        const defaultWs = await ensureDefaultWorkspace(ctx);
                        workspaceId = defaultWs?.id ?? loadSettings().lastWorkspaceId ?? null;
                    }
                    const instance = createInstanceRecord({
                        doc,
                        ...(workflowId === undefined ? {} : { workflowId }),
                        ...(body?.name === undefined ? {} : { name: body.name }),
                        trigger: requestedTrigger,
                        ...(requestId === undefined ? {} : { sourceRef: { requestId } }),
                        workspaceId,
                        ...(body?.input === undefined ? {} : { input: body.input }),
                    });
                    sendJson(response, 200, { ok: true, instanceId: instance.id, instance });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/instances/attention',
            handler: async (request, response) => {
                if (request.method !== 'GET' && request.method !== 'POST') {
                    response.writeHead(405, { allow: 'GET, POST' });
                    response.end();
                    return;
                }
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const report = instanceAttentionReport();
                    sendJson(response, 200, { ok: true, ...report });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/instances/list',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const workflowId = typeof body?.workflowId === 'string' && body.workflowId !== '' ? body.workflowId : undefined;
                    const statusFilter = Array.isArray(body?.status)
                        ? body.status.filter((s) => typeof s === 'string')
                        : typeof body?.status === 'string' && body.status !== ''
                            ? [body.status]
                            : [];
                    const triggerFilter = typeof body?.trigger === 'string' && body.trigger !== '' ? body.trigger : undefined;
                    const search = typeof body?.search === 'string' ? body.search.trim().toLowerCase() : '';
                    const fromMs = typeof body?.from === 'string' ? Date.parse(body.from) : Number.NaN;
                    const toMs = typeof body?.to === 'string' ? Date.parse(body.to) : Number.NaN;
                    const limit = Math.max(1, Math.min(200, Math.floor(Number(body?.limit)) || 50));
                    let cursor;
                    if (typeof body?.cursor === 'string' && body.cursor !== '') {
                        try {
                            const decoded = JSON.parse(Buffer.from(body.cursor, 'base64url').toString('utf8'));
                            if (typeof decoded.createdAt === 'string' && typeof decoded.id === 'string') {
                                cursor = { createdAt: decoded.createdAt, id: decoded.id };
                            }
                        }
                        catch {
                            cursor = undefined;
                        }
                    }
                    const summaries = listInstanceRecords()
                        .filter((inst) => {
                        if (workflowId !== undefined && inst.workflowId !== workflowId)
                            return false;
                        if (statusFilter.length > 0 && !statusFilter.includes(inst.status))
                            return false;
                        if (triggerFilter !== undefined && inst.trigger !== triggerFilter)
                            return false;
                        if (Number.isFinite(fromMs) || Number.isFinite(toMs)) {
                            const at = Date.parse(inst.createdAt);
                            if (Number.isFinite(fromMs) && (!Number.isFinite(at) || at < fromMs))
                                return false;
                            if (Number.isFinite(toMs) && (!Number.isFinite(at) || at > toMs))
                                return false;
                        }
                        if (search !== '') {
                            const summary = instanceSummary(inst);
                            const haystack = `${summary.name} ${summary.workflowName} ${summary.id} ${summary.currentNodeLabels.join(' ')}`.toLowerCase();
                            if (!haystack.includes(search))
                                return false;
                        }
                        return true;
                    })
                        .map(instanceSummary);
                    const filtered = cursor === undefined
                        ? summaries
                        : summaries.filter((s) => s.createdAt < cursor.createdAt || (s.createdAt === cursor.createdAt && s.id < cursor.id));
                    const page = filtered.slice(0, limit);
                    const last = page[page.length - 1];
                    const nextCursor = filtered.length > page.length && last !== undefined
                        ? Buffer.from(JSON.stringify({ createdAt: last.createdAt, id: last.id }), 'utf8').toString('base64url')
                        : undefined;
                    sendJson(response, 200, { instances: page, ...(nextCursor === undefined ? {} : { nextCursor }) });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/instances/detail',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 16 * 1024));
                    const instanceId = typeof body?.instanceId === 'string' ? body.instanceId : '';
                    const instance = instanceId === '' ? undefined : readInstance(instanceId);
                    if (instance === undefined)
                        return sendJson(response, 404, { error: 'instance not found' });
                    sendJson(response, 200, {
                        instance,
                        structureFingerprint: computeStructureFingerprint(instance.definitionSnapshot),
                    });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/instances/import',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 8 * 1024 * 1024));
                    const outcome = await applyInstanceImport(body ?? {});
                    sendJson(response, outcome.status, outcome.body);
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/instances/action',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 128 * 1024));
                    const outcome = await applyInstanceAction(ctx, body ?? {});
                    sendJson(response, outcome.status, outcome.body);
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/instances/cancel',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 16 * 1024));
                    const outcome = await applyInstanceAction(ctx, {
                        instanceId: body?.instanceId,
                        action: 'cancel',
                        ...(body?.expectedRevision === undefined ? {} : { expectedRevision: body.expectedRevision }),
                        ...(body?.requestId === undefined ? {} : { requestId: body.requestId }),
                        payload: { ...(typeof body?.reason === 'string' ? { reason: body.reason } : {}) },
                    });
                    sendJson(response, outcome.status, outcome.body);
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // --- presets: built-in developer-mode + user presets.json overrides ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/presets',
            handler: async (request, response) => {
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    if (request.method === 'GET') {
                        const catalog = loadPresetCatalog();
                        return sendJson(response, 200, {
                            ok: true,
                            presets: catalog.presets,
                            diagnostics: catalog.diagnostics,
                        });
                    }
                    if (request.method !== 'POST') {
                        response.writeHead(405, { allow: 'GET, POST' });
                        response.end();
                        return;
                    }
                    const body = (await readJsonBody(request, 1024 * 1024));
                    const presetId = typeof body?.presetId === 'string' && body.presetId.trim() !== '' ? body.presetId.trim() : 'developer-mode';
                    if (body?.reset === true) {
                        clearPresetEdit(presetId);
                        const catalog = loadPresetCatalog();
                        return sendJson(response, 200, { ok: true, presets: catalog.presets, diagnostics: catalog.diagnostics });
                    }
                    const edit = body?.edit;
                    if (edit === null || typeof edit !== 'object' || Array.isArray(edit)) {
                        return sendJson(response, 400, { error: 'edit 必须是对象' });
                    }
                    const current = loadPresetById(presetId);
                    if (current.preset === undefined)
                        return sendJson(response, 404, { error: current.error ?? 'preset not found' });
                    const editRecord = edit;
                    if (editRecord.allowCustomTemplate !== undefined &&
                        editRecord.allowCustomTemplate !== current.preset.allowCustomTemplate &&
                        body?.confirmAllowCustomTemplate !== true) {
                        return sendJson(response, 400, {
                            error: '修改自定义方案开关（allowCustomTemplate）需要确认',
                            code: 'confirm-required',
                        });
                    }
                    const saved = savePresetEdit(presetId, editRecord);
                    if (!saved.ok)
                        return sendJson(response, 400, { error: saved.errors.join('；'), errors: saved.errors });
                    const catalog = loadPresetCatalog();
                    return sendJson(response, 200, { ok: true, preset: saved.preset, presets: catalog.presets, diagnostics: catalog.diagnostics });
                }
                catch (err) {
                    return sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/presets/detail',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 16 * 1024));
                    const loaded = loadPresetById(typeof body?.presetId === 'string' ? body.presetId : undefined);
                    if (loaded.preset === undefined)
                        return sendJson(response, 404, { error: loaded.error ?? 'preset not found' });
                    return sendJson(response, 200, {
                        ok: true,
                        preset: loaded.preset,
                        stages: loaded.preset.defaults.stages ?? [],
                        diagnostics: loaded.diagnostics,
                    });
                }
                catch (err) {
                    return sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // --- code route ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/run',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                let ts;
                try {
                    const body = (await readJsonBody(request, 256 * 1024));
                    const program = typeof body?.program === 'string' ? body.program : '';
                    if (!program.trim()) {
                        return sendJson(response, 400, { error: 'program must be a non-empty string' });
                    }
                    // ESM JS is the only script runtime; the `language` field is accepted
                    // for compatibility and execution always uses the host Node runtime.
                    ts = makeTimeoutSignal(body?.timeout);
                    const scriptResult = await runScriptCode(program, body?.input, ts.signal);
                    const failure = ts.isTimeout()
                        ? { kind: 'abort', message: `运行超时（>${Number(body?.timeout)}s）` }
                        : scriptResult.error;
                    return sendJson(response, 200, {
                        ok: true,
                        language: 'esm-js',
                        value: scriptResult.value,
                        logs: scriptResult.logs,
                        failure,
                    });
                }
                catch (err) {
                    if (ts?.isTimeout()) {
                        return sendJson(response, 200, { ok: true, value: undefined, logs: [], failure: { kind: 'abort', message: `运行超时（>${ts.seconds}s）` } });
                    }
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
                finally {
                    ts?.clear();
                }
            },
        }));
        // --- workflow library: rename + delete ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/workflow/rename',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const id = typeof body?.id === 'string' ? body.id : '';
                    if (readWorkflow(id) === undefined && isExampleId(id)) {
                        return sendJson(response, 400, { error: '内置示例不能改名，请先保存成新的工作流' });
                    }
                    const doc = readWorkflow(id);
                    if (doc === undefined)
                        return sendJson(response, 404, { error: 'workflow not found' });
                    const name = uniqueWorkflowName(body?.name, id);
                    const { createdAt, updatedAt } = writeWorkflow(id, { ...doc, name });
                    return sendJson(response, 200, { ok: true, id, name, createdAt, updatedAt });
                }
                catch (err) {
                    return sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/workflow/delete',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const id = typeof body?.id === 'string' ? body.id : '';
                    const path = workflowPath(id);
                    if (path === undefined)
                        return sendJson(response, 400, { error: 'invalid workflow id' });
                    if (!existsSync(path) && isExampleId(id)) {
                        return sendJson(response, 400, { error: '内置示例不能删除' });
                    }
                    if (!existsSync(path))
                        return sendJson(response, 200, { ok: true, deleted: false });
                    rmSync(path);
                    return sendJson(response, 200, { ok: true, deleted: true });
                }
                catch (err) {
                    return sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // --- workflow library: list + save ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/workflows',
            handler: async (request, response) => {
                if (request.method !== 'GET' && request.method !== 'POST') {
                    response.writeHead(405, { allow: 'GET, POST' });
                    response.end();
                    return;
                }
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    return sendJson(response, 200, { workflows: listWorkflows(), dir: workflowsDir() });
                }
                catch (err) {
                    return sendJson(response, 500, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/workflow',
            handler: async (request, response) => {
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    if (request.method === 'GET') {
                        const url = new URL(request.url ?? '', 'http://127.0.0.1');
                        const id = url.searchParams.get('id') ?? '';
                        const saved = readWorkflow(id);
                        // Templates ship with the package and are served read-only; the
                        // client opens them as an unsaved canvas so Save creates a copy.
                        const doc = saved ?? readExample(id);
                        if (doc === undefined)
                            return sendJson(response, 404, { error: 'workflow not found' });
                        return sendJson(response, 200, {
                            ok: true,
                            id,
                            doc,
                            source: saved === undefined ? 'template' : 'user',
                        });
                    }
                    if (request.method !== 'POST') {
                        response.writeHead(405, { allow: 'GET, POST' });
                        response.end();
                        return;
                    }
                    const body = (await readJsonBody(request, 2 * 1024 * 1024));
                    const doc = body?.doc;
                    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) {
                        return sendJson(response, 400, { error: 'doc must contain nodes[] and edges[]' });
                    }
                    const reviewGateErrors = validateReviewGateDocument(doc);
                    if (reviewGateErrors.length > 0) {
                        return sendJson(response, 400, { error: reviewGateErrors.join('；'), errors: reviewGateErrors });
                    }
                    const requested = typeof body?.id === 'string' ? body.id : '';
                    const id = WORKFLOW_ID_PATTERN.test(requested) ? requested : newWorkflowId();
                    const name = uniqueWorkflowName(doc.name, id);
                    const { createdAt, updatedAt } = writeWorkflow(id, { ...doc, name });
                    return sendJson(response, 200, { ok: true, id, name, createdAt, updatedAt });
                }
                catch (err) {
                    return sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // --- listeners: list / start / stop / restart / test / logs ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/listeners',
            handler: async (request, response) => {
                if (request.method !== 'GET' && request.method !== 'POST') {
                    response.writeHead(405, { allow: 'GET, POST' });
                    response.end();
                    return;
                }
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                let workflowId = '';
                if (request.method === 'POST') {
                    try {
                        const body = (await readJsonBody(request, 64 * 1024));
                        workflowId = typeof body?.workflowId === 'string' ? body.workflowId : '';
                    }
                    catch {
                        workflowId = '';
                    }
                }
                const listeners = listenerStates().filter((s) => workflowId === '' || s.workflowId === workflowId);
                return sendJson(response, 200, { listeners });
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/listener/start',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const workflowId = typeof body?.workflowId === 'string' ? body.workflowId : '';
                    const nodeId = typeof body?.nodeId === 'string' ? body.nodeId : '';
                    if (workflowId === '' || nodeId === '')
                        return sendJson(response, 400, { error: 'workflowId and nodeId are required' });
                    const state = await startListener(ctx, workflowId, nodeId);
                    return sendJson(response, 200, { ok: true, listener: state });
                }
                catch (error) {
                    return sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/listener/stop',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const workflowId = typeof body?.workflowId === 'string' ? body.workflowId : '';
                    const nodeId = typeof body?.nodeId === 'string' ? body.nodeId : '';
                    const state = stopListener(workflowId, nodeId);
                    return sendJson(response, 200, { ok: true, listener: state ?? null });
                }
                catch (error) {
                    return sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/listener/restart',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const workflowId = typeof body?.workflowId === 'string' ? body.workflowId : '';
                    const nodeId = typeof body?.nodeId === 'string' ? body.nodeId : '';
                    if (workflowId === '' || nodeId === '')
                        return sendJson(response, 400, { error: 'workflowId and nodeId are required' });
                    stopListener(workflowId, nodeId);
                    const state = await startListener(ctx, workflowId, nodeId);
                    return sendJson(response, 200, { ok: true, listener: state });
                }
                catch (error) {
                    return sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/listener/runs/clear',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const workflowId = typeof body?.workflowId === 'string' ? body.workflowId : '';
                    const nodeId = typeof body?.nodeId === 'string' ? body.nodeId : '';
                    if (workflowId === '' || nodeId === '') {
                        return sendJson(response, 400, { error: 'workflowId and nodeId are required' });
                    }
                    const removed = clearListenerRuns(workflowId, nodeId);
                    return sendJson(response, 200, { ok: true, removed });
                }
                catch (error) {
                    return sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/listener/delete',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const workflowId = typeof body?.workflowId === 'string' ? body.workflowId : '';
                    const nodeId = typeof body?.nodeId === 'string' ? body.nodeId : '';
                    const deleted = deleteListener(workflowId, nodeId);
                    return sendJson(response, 200, { ok: true, deleted });
                }
                catch (error) {
                    return sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/listener/logs',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    const workflowId = typeof body?.workflowId === 'string' ? body.workflowId : '';
                    const nodeId = typeof body?.nodeId === 'string' ? body.nodeId : '';
                    const rt = listenerRuntimes.get(listenerKey(workflowId, nodeId));
                    if (rt === undefined)
                        return sendJson(response, 404, { error: 'listener not found' });
                    return sendJson(response, 200, {
                        ok: true,
                        listener: rt.state,
                        logs: rt.logs.slice(-LISTENER_LOG_LINES),
                        events: rt.events.slice(-20),
                    });
                }
                catch (error) {
                    return sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        }));
        // --- agent route ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/run-agent',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                let ts;
                try {
                    const body = (await readJsonBody(request, 256 * 1024));
                    const prompt = typeof body?.prompt === 'string' ? body.prompt : '';
                    if (!prompt.trim()) {
                        return sendJson(response, 400, { error: 'prompt must be a non-empty string' });
                    }
                    const agents = ctx.get('agents');
                    const subagents = ctx.get('subagents');
                    if (!agents || !subagents) {
                        return sendJson(response, 503, {
                            error: 'subagent services unavailable on this host (ctx.agents / ctx.subagents)',
                        });
                    }
                    if (pickSubagentProvider(subagents) === undefined) {
                        return sendJson(response, 400, { error: 'no subagent provider registered' });
                    }
                    // The canvass delegate is the Workspace's own runner session: the
                    // child then inherits that Workspace's directory and sandbox
                    // boundary, and the run shows up where the user expects it.
                    let runner;
                    try {
                        if (typeof body?.workspaceId !== 'string' || body.workspaceId === '') {
                            await ensureDefaultWorkspace(ctx);
                        }
                        runner = await ensureRunner(ctx, body?.workspaceId);
                    }
                    catch (err) {
                        return sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                    }
                    // Optional per-child model route: "provider|modelId" picked in the canvas.
                    let agentOptions;
                    if (typeof body?.agentOptions === 'object' && body?.agentOptions !== null) {
                        const ao = body.agentOptions;
                        if (typeof ao.provider === 'string' && typeof ao.model === 'string' && ao.provider && ao.model) {
                            agentOptions = { provider: ao.provider, model: ao.model };
                        }
                    }
                    ts = makeTimeoutSignal(body?.timeout);
                    const delegated = await delegateToSubagent(subagents, runner.agent, prompt, 'workflow-agent', agentOptions, ts.signal);
                    const error = ts.isTimeout() ? `运行超时（>${Number(body?.timeout)}s）` : delegated.error;
                    sendJson(response, 200, {
                        ok: true,
                        output: delegated.output,
                        error,
                        // Lets the canvas show which runner session produced the result.
                        sessionId: runner.sessionId,
                        workspaceId: runner.workspace.id,
                        workspaceTitle: runner.workspace.title,
                        createdSession: runner.created,
                        usedFallbackWorkspace: runner.usedFallback,
                    });
                }
                catch (err) {
                    if (ts?.isTimeout()) {
                        return sendJson(response, 200, { ok: true, output: '', error: `运行超时（>${ts.seconds}s）` });
                    }
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
                finally {
                    ts?.clear();
                }
            },
        }));
        // --- workspace / runner routes (which session a run delegates from) ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/workspaces',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    sendJson(response, 200, await runnerReport(ctx));
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/runner',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 64 * 1024));
                    if (typeof body?.workspaceId !== 'string' || body.workspaceId === '') {
                        await ensureDefaultWorkspace(ctx);
                    }
                    const runner = await ensureRunner(ctx, body?.workspaceId);
                    sendJson(response, 200, {
                        ok: true,
                        sessionId: runner.sessionId,
                        workspaceId: runner.workspace.id,
                        workspaceTitle: runner.workspace.title,
                        created: runner.created,
                        usedFallbackWorkspace: runner.usedFallback,
                    });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // --- model list route (populates the agent-node model dropdown) ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/models',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                const llm = ctx.get('llm');
                if (!llm) {
                    return sendJson(response, 200, { models: [] });
                }
                const models = [];
                let providers = [];
                try {
                    providers = await llm.listProviders();
                }
                catch {
                    providers = [];
                }
                for (const p of providers) {
                    try {
                        const list = await llm.listModels(p.id);
                        for (const m of list) {
                            if (typeof m.id === 'string' && m.id.length > 0) {
                                models.push({ provider: p.id, id: m.id, name: m.name || m.id });
                            }
                        }
                    }
                    catch {
                        // Provider that cannot enumerate models is skipped.
                    }
                }
                sendJson(response, 200, { models });
            },
        }));
        // --- capability / self-test route ---
        // GET answers the capability report; POST is the client half's one-shot
        // reachability probe (a POST carries the page's Origin, so the answer and
        // the recorded decision describe the shell's real authority pair).
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/health',
            handler: async (request, response) => {
                if (request.method !== 'GET' && request.method !== 'POST') {
                    response.writeHead(405, { allow: 'GET, POST' });
                    response.end();
                    return;
                }
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                if (request.method === 'POST') {
                    // The client reports what it actually resolved for its palette, so
                    // "is the canvas following the shell theme?" is answerable from
                    // disk instead of by eye.
                    let client;
                    try {
                        const body = await readJsonBody(request, 16 * 1024);
                        if (body !== undefined && typeof body === 'object' && body !== null)
                            client = body;
                    }
                    catch {
                        client = undefined;
                    }
                    if (client !== undefined) {
                        writeJson(join(dataDir(), 'client.json'), {
                            at: new Date().toISOString(),
                            origin: request.headers.origin ?? null,
                            host: request.headers.host ?? null,
                            theme: client,
                        });
                    }
                    return sendJson(response, 200, {
                        ok: true,
                        origin: request.headers.origin ?? null,
                        host: request.headers.host ?? null,
                        secFetchSite: request.headers['sec-fetch-site'] ?? null,
                        theme: client ?? null,
                    });
                }
                try {
                    sendJson(response, 200, await capabilityReport(ctx));
                }
                catch (err) {
                    sendJson(response, 500, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // --- schedule routes ---
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/schedule',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 256 * 1024));
                    const schedules = loadSchedules();
                    // `clear` stops the task but KEEPS it (status ended) so its run
                    // history stays reachable; `delete` removes the record for good.
                    if (body?.action === 'clear' || body?.action === 'delete') {
                        const id = String(body.id ?? '');
                        const target = schedules.find((s) => s.id === id);
                        if (target === undefined)
                            return sendJson(response, 404, { error: 'schedule not found' });
                        const next = body.action === 'delete'
                            ? schedules.filter((s) => s.id !== id)
                            : schedules.map((s) => (s.id === id ? { ...s, status: 'ended' } : s));
                        writeJson(schedulesFile(), next);
                        armScheduler(ctx);
                        return sendJson(response, 200, { ok: true, schedules: next.map(scheduleSummary) });
                    }
                    if (body?.action === 'resume') {
                        const id = String(body.id ?? '');
                        const next = schedules.map((s) => s.id === id ? { ...s, status: 'active', nextFireAt: undefined } : s);
                        // Re-enabling starts from the next occurrence, not from a stale anchor.
                        for (const schedule of next)
                            ensureScheduleAnchor(schedule);
                        writeJson(schedulesFile(), next);
                        armScheduler(ctx);
                        return sendJson(response, 200, { ok: true, schedules: next.map(scheduleSummary) });
                    }
                    // Manual "run now" from the scheduled-task board.
                    if (body?.action === 'run') {
                        const id = String(body.id ?? '');
                        const sched = schedules.find((s) => s.id === id);
                        if (!sched)
                            return sendJson(response, 404, { error: 'schedule not found' });
                        if (!sched.doc)
                            return sendJson(response, 400, { error: 'schedule has no workflow snapshot' });
                        const limit = typeof sched.maxConcurrent === 'number' && Number.isFinite(sched.maxConcurrent) && sched.maxConcurrent > 0
                            ? Math.floor(sched.maxConcurrent)
                            : undefined;
                        if (limit !== undefined &&
                            countActiveInstances((i) => i.sourceRef?.scheduleId === sched.id) >= limit) {
                            return sendJson(response, 409, { error: `已达实例并发上限（${limit}），请等待现有实例结束或取消` });
                        }
                        const instance = createInstanceRecord({
                            doc: sched.doc,
                            workflowName: sched.name,
                            trigger: 'manual',
                            sourceRef: { scheduleId: sched.id },
                            workspaceId: sched.doc.executionWorkspaceId ?? null,
                            input: sched.input ?? '',
                        });
                        return sendJson(response, 200, { ok: true, instanceId: instance.id, instance });
                    }
                    const id = String(body?.id ?? `s-${Date.now().toString(36)}`);
                    const cron = String(body?.cron ?? '');
                    const name = String(body?.name ?? 'scheduled workflow');
                    const steps = Array.isArray(body?.steps) ? body.steps : [];
                    const doc = body?.doc && typeof body.doc === 'object' ? body.doc : undefined;
                    if (!cron.trim() || (!steps.length && !doc)) {
                        return sendJson(response, 400, { error: 'cron and steps (or doc) are required' });
                    }
                    const next = schedules.filter((s) => s.id !== id);
                    const maxConcurrentRaw = Number(body?.maxConcurrent);
                    const record = {
                        id,
                        name,
                        cron,
                        input: typeof body?.input === 'string' ? body.input : '',
                        steps,
                        doc,
                        status: 'active',
                        ...(Number.isFinite(maxConcurrentRaw) && maxConcurrentRaw > 0
                            ? { maxConcurrent: Math.floor(maxConcurrentRaw) }
                            : {}),
                    };
                    // Anchor the saved task from NOW, not from a leftover value: a re-save
                    // with a changed cron must not fire on the old rhythm.
                    ensureScheduleAnchor(record);
                    next.push(record);
                    writeJson(schedulesFile(), next);
                    armScheduler(ctx);
                    return sendJson(response, 200, { ok: true, schedules: next.map(scheduleSummary) });
                }
                catch (err) {
                    return sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/schedules',
            // GET for a plain read, POST for the board (which sends a JSON body like
            // the other panel calls). Accepting both keeps the older GET clients and
            // the same-origin JSON client working.
            handler: (request, response) => {
                if (request.method !== 'GET' && request.method !== 'POST') {
                    response.writeHead(405, { allow: 'GET, POST' });
                    response.end();
                    return;
                }
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                const list = loadSchedules()
                    .slice()
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map(scheduleSummary);
                sendJson(response, 200, { schedules: list });
            },
        }));
        // --- run history: immutable per-run records ---------------------------
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/automations',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const automations = [];
                    for (const instance of listInstanceRecords()) {
                        const runtime = instanceRuntimes.get(instance.id);
                        const doc = instance.definitionSnapshot;
                        for (const node of doc?.nodes ?? []) {
                            const kind = node.data?.kind;
                            if (kind !== 'schedule' && kind !== 'listen')
                                continue;
                            const state = instance.nodeStates[node.id];
                            const listenerRt = runtime?.listeners.get(node.id);
                            automations.push({
                                key: `${instance.id}:${node.id}`,
                                nodeId: node.id,
                                kind,
                                label: node.data.label,
                                workflowId: instance.workflowId ?? null,
                                workflowName: instance.workflowName || doc.name || 'Untitled workflow',
                                instanceId: instance.id,
                                instanceName: instance.name,
                                instanceStatus: instance.status,
                                instanceTrigger: instance.trigger,
                                runtimeActive: instance.status === 'running' && runtime !== undefined,
                                nodeStatus: state?.status ?? 'pending',
                                nodeError: state?.error ?? null,
                                lastRunId: state?.lastRunId ?? null,
                                cron: typeof node.data.cron === 'string' ? node.data.cron : '',
                                timezone: typeof node.data.timezone === 'string' ? node.data.timezone : '',
                                text: typeof node.data.text === 'string' ? node.data.text : '',
                                code: typeof node.data.code === 'string' ? node.data.code : '',
                                minIntervalMs: typeof node.data.minIntervalMs === 'string' ? node.data.minIntervalMs : '',
                                listenerPid: listenerRt?.child?.pid ?? null,
                                listenerQueued: listenerRt !== undefined ? listenerRt.queue.length : 0,
                                createdAt: instance.createdAt,
                                updatedAt: instance.updatedAt,
                            });
                        }
                    }
                    automations.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
                    sendJson(response, 200, { automations });
                }
                catch (err) {
                    sendJson(response, 500, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/runs',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 32 * 1024));
                    const runs = listRuns({
                        ...(typeof body?.workflowKey === 'string' ? { workflowKey: body.workflowKey } : {}),
                        ...(typeof body?.workflowId === 'string' ? { workflowId: body.workflowId } : {}),
                        ...(typeof body?.nodeId === 'string' ? { nodeId: body.nodeId } : {}),
                        ...(typeof body?.scheduleId === 'string' ? { scheduleId: body.scheduleId } : {}),
                        ...(typeof body?.instanceId === 'string' ? { instanceId: body.instanceId } : {}),
                        ...(typeof body?.limit === 'number' ? { limit: body.limit } : {}),
                        ...(typeof body?.search === 'string' ? { search: body.search } : {}),
                    });
                    sendJson(response, 200, { runs });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/runs/archive',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 256 * 1024));
                    const runIds = Array.isArray(body?.runIds)
                        ? body.runIds.filter((id) => typeof id === 'string' && /^run-[a-z0-9-]+$/i.test(id))
                        : [];
                    if (runIds.length === 0)
                        return sendJson(response, 400, { error: 'runIds are required' });
                    const archived = body?.archived === true;
                    let updated = 0;
                    for (const runId of runIds) {
                        const file = join(runsDir(), `${runId}.json`);
                        const run = readJson(file, undefined);
                        if (run === undefined || run === null || typeof run !== 'object')
                            continue;
                        run.archived = archived;
                        try {
                            writeFileSync(file, JSON.stringify(run, null, 2));
                            updated += 1;
                        }
                        catch {
                            /* skip runs that cannot be rewritten */
                        }
                    }
                    sendJson(response, 200, { ok: true, updated, archived, runIds });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/runs/delete',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 256 * 1024));
                    const runIds = Array.isArray(body?.runIds)
                        ? body.runIds.filter((id) => typeof id === 'string' && /^run-[a-z0-9-]+$/i.test(id))
                        : [];
                    if (runIds.length === 0)
                        return sendJson(response, 400, { error: 'runIds are required' });
                    const removed = [];
                    for (const runId of runIds) {
                        const file = join(runsDir(), `${runId}.json`);
                        if (!existsSync(file))
                            continue;
                        try {
                            rmSync(file, { force: true });
                            removed.push(runId);
                        }
                        catch {
                            /* a run that cannot be deleted is not worth failing the whole batch */
                        }
                    }
                    if (removed.length > 0) {
                        const gone = new Set(removed);
                        saveRuns(loadRuns().filter((entry) => !gone.has(entry.id)));
                    }
                    sendJson(response, 200, { ok: true, deleted: removed.length, runIds: removed });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/run-detail',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 16 * 1024));
                    const runId = typeof body?.runId === 'string' ? body.runId : '';
                    const run = loadRun(runId);
                    if (run === undefined)
                        return sendJson(response, 404, { error: 'run not found' });
                    sendJson(response, 200, { run });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // The canvas runs manually in the browser, so its runs arrive here to be
        // stored exactly like scheduled ones — otherwise history only knows crons.
        disposers.push(registerSecuredRoute(webServer, {
            kind: 'exact',
            path: '/dsh-workflow/record-run',
            handler: async (request, response) => {
                if (rejectNonPost(request, response))
                    return;
                const rejection = routeRejection(ctx, request);
                if (rejection !== undefined)
                    return rejectUntrusted(response, rejection);
                try {
                    const body = (await readJsonBody(request, 1024 * 1024));
                    const doc = body?.doc !== null && typeof body?.doc === 'object' ? body.doc : null;
                    const workflowName = typeof body?.workflowName === 'string' && body.workflowName.trim().length > 0
                        ? body.workflowName.trim()
                        : (doc?.name ?? 'Untitled workflow');
                    const rawNodes = Array.isArray(body?.nodes) ? body.nodes : [];
                    const nodes = rawNodes.map((raw) => {
                        const node = (raw ?? {});
                        const status = node.status === 'error' ? 'error' : node.status === 'skipped' ? 'skipped' : 'ok';
                        return {
                            id: String(node.id ?? ''),
                            kind: String(node.kind ?? 'unknown'),
                            ...(typeof node.label === 'string' && node.label.length > 0 ? { label: node.label } : {}),
                            status,
                            ms: Math.max(0, Math.floor(Number(node.ms)) || 0),
                            ...(node.output === undefined ? {} : { output: node.output }),
                            ...(typeof node.error === 'string' && node.error.length > 0 ? { error: node.error } : {}),
                            ...(Array.isArray(node.logs) ? { logs: node.logs.map((line) => String(line)) } : {}),
                            ...(Array.isArray(node.attempts)
                                ? {
                                    attempts: node.attempts
                                        .map((attempt) => attempt)
                                        .map((attempt) => ({
                                        attempt: Math.max(1, Math.floor(Number(attempt.attempt)) || 1),
                                        status: attempt.status === 'error' ? 'error' : 'ok',
                                        ms: Math.max(0, Math.floor(Number(attempt.ms)) || 0),
                                        ...(typeof attempt.error === 'string' && attempt.error.length > 0 ? { error: attempt.error } : {}),
                                    })),
                                }
                                : {}),
                        };
                    });
                    if (nodes.length === 0)
                        return sendJson(response, 400, { error: 'a run needs at least one node result' });
                    const failed = nodes.filter((node) => node.status === 'error').length;
                    const run = {
                        runId: newRunId(),
                        workflowName,
                        workflowKey: workflowKeyOf(workflowName),
                        ...(typeof body?.workflowId === 'string' && body.workflowId !== '' ? { workflowId: body.workflowId } : {}),
                        runKind: body?.runKind === 'trial' ? 'trial' : 'workflow',
                        trigger: 'manual',
                        startedAt: typeof body?.startedAt === 'string' && body.startedAt.length > 0
                            ? body.startedAt
                            : new Date().toISOString(),
                        durationMs: Math.max(0, Math.floor(Number(body?.durationMs)) || 0),
                        status: failed > 0 ? 'error' : 'ok',
                        failed,
                        doc,
                        nodes,
                        ...(body?.output === undefined ? {} : { output: body.output }),
                    };
                    persistRun(run);
                    sendJson(response, 200, { ok: true, runId: run.runId });
                }
                catch (err) {
                    sendJson(response, 400, { error: err instanceof Error ? err.message : String(err) });
                }
            },
        }));
        // Ensure the plugin's default workspace exists and is registered so it
        // shows in the DSH conversation sidebar and is the AppShell default.
        void ensureDefaultWorkspace(ctx);
        // Recover interrupted instances and prune stale terminal ones BEFORE any
        // trigger starts new instances (otherwise a freshly created running
        // instance would be mistaken for a crashed one).
        try {
            recoverInstances();
        }
        catch {
            /* broken instance files must never block activation */
        }
        // Give pre-anchor records a future anchor, then deliver anything already
        // overdue (the host may have been stopped across occurrences) and arm.
        backfillScheduleAnchors();
        driveSchedules(ctx);
        // Re-arm listeners the user had enabled before this host started.
        try {
            restoreListeners(ctx);
        }
        catch {
            /* a broken listeners.json must never block activation */
        }
        // Record what this host can actually do (and prove the program runtime
        // works) without blocking activation.
        void writeHealthFile(ctx);
        // Derived presets are runtime registrations; rebuild them for instances
        // that already recorded one so their sessions stay resumable.
        setTimeout(() => {
            void rehydrateDerivedPresets(ctx).catch((error) => {
                console.warn(`[dsh-workflow] derived preset rehydration failed: ${error instanceof Error ? error.message : String(error)}`);
            });
        }, 1000);
        return () => {
            if (scheduleTimer)
                clearTimeout(scheduleTimer);
            // Listener scripts are host-owned: kill them, keep their `enabled` flags.
            stopAllListeners();
            for (const dispose of disposers.splice(0))
                dispose();
            void disposeDerivedPresets();
        };
    });
}
