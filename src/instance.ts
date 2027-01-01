/**
 * Workflow instance model + durable storage.
 *
 * One instance is one concrete run of a workflow definition. The definition is
 * frozen at creation (`definitionSnapshot`) and every piece of runtime state
 * lives under `nodeStates[nodeId]` — so multiple instances of the same workflow
 * can coexist without sharing session bindings, review rounds or blueprints.
 *
 * Storage is one JSON file per instance under `$DSH_HOME/dsh-workflow/instances`,
 * written through a temp file + rename so a crash can never leave half a file.
 * Write paths are serialized per instance in-process (single host process).
 *
 * @module instance
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { WorkflowDocument, WorkflowNode } from './model.js'

/** `idle` = 已创建但尚未手动运行（未运行）。 */
export type InstanceStatus = 'idle' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled'

export type NodeInstanceStatus =
  | 'pending'
  | 'working'
  | 'in_review'
  | 'changes_requested'
  | 'approved'
  | 'failed'
  | 'skipped'

export type InstanceTrigger = 'manual' | 'schedule' | 'listen' | 'webhook'

export interface InstanceConversation {
  sessionId: string
  title: string
  presetId: string
  source: 'created' | 'existing'
  workspaceId: string
  includeInSummary?: boolean
  presetApplied?: 'full' | 'base-only'
}

/** Reserved review-gate extension fields live here so instances are the single runtime container. */
export interface NodeInstanceState {
  status: NodeInstanceStatus
  conversations?: InstanceConversation[]
  activeConversationId?: string | null
  effectivePresetConfig?: Record<string, unknown>
  derivedPresetId?: string
  blueprint?: unknown
  blueprintHistory?: unknown[]
  preReview?: unknown
  confirmation?: unknown
  rounds?: unknown[]
  resourceValues?: Record<string, string>
  resourceMissing?: string[]
  feedback?: string
  /** Output value produced by an automatic node inside review-gate mode. */
  output?: unknown
  /** Logs of the last automatic-node execution. */
  logs?: string[]
  /** Elapsed milliseconds of the last automatic-node execution. */
  durationMs?: number
  lastRunId?: string
  error?: string
}

export interface InstanceEvent {
  seq: number
  at: string
  type: string
  nodeId?: string
  data?: Record<string, unknown>
}

/** Bounded idempotency log for `instances/action` (last 20 requestIds). */
export interface InstanceRequestRecord {
  requestId: string
  at: string
  result: Record<string, unknown>
}

export interface WorkflowInstance {
  id: string
  /** 用户可自定义的实例名称（列表/画布头部显示；不再拼接 #id）。 */
  name: string
  workflowId?: string
  /** 结构（工作流）名称；在实例列表与实例头部元数据中展示。 */
  workflowName: string
  definitionSnapshot: WorkflowDocument
  trigger: InstanceTrigger
  sourceRef?: {
    scheduleId?: string
    listenerNodeId?: string
    event?: string
    requestId?: string
  }
  workspaceId: string | null
  input?: unknown
  createdBy?: string
  createdAt: string
  updatedAt: string
  revision: number
  status: InstanceStatus
  currentNodeIds: string[]
  nodeStates: Record<string, NodeInstanceState>
  events: InstanceEvent[]
  recentRequests?: InstanceRequestRecord[]
}

export type InstanceRuntimeNodeKind = 'schedule' | 'listen'

export interface InstanceSummary {
  id: string
  name: string
  workflowId?: string
  workflowName: string
  status: InstanceStatus
  trigger: InstanceTrigger
  sourceRef?: WorkflowInstance['sourceRef']
  currentNodeIds: string[]
  currentNodeLabels: string[]
  /** Runtime node kinds present in the frozen definition (schedule / listen). */
  runtimeKinds: InstanceRuntimeNodeKind[]
  createdAt: string
  updatedAt: string
  revision: number
}

export const INSTANCE_RETENTION_DAYS = 30
export const INSTANCE_RETENTION_RECORDS = 200
const INSTANCE_ID_PATTERN = /^inst-[a-z0-9-]{4,80}$/i

function dshHome(): string {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

export function instancesDir(): string {
  return join(dshHome(), 'dsh-workflow', 'instances')
}

function instancePath(id: string): string | undefined {
  return INSTANCE_ID_PATTERN.test(id) ? join(instancesDir(), `${id}.json`) : undefined
}

export function newInstanceId(now = Date.now()): string {
  const suffix = Math.random().toString(36).slice(2, 8).padEnd(6, '0')
  return `inst-${now.toString(36).padStart(9, '0')}-${suffix}`
}

/** Resolve a user-facing instance name, appending `_1`, `_2`… on collisions. */
export function uniqueInstanceName(requested: unknown, existingNames: Iterable<string>): string {
  const raw = typeof requested === 'string' ? requested.trim().slice(0, 120) : ''
  const base = raw === '' ? '未命名' : raw
  const taken = new Set(existingNames)
  if (!taken.has(base)) return base
  let index = 1
  while (taken.has(`${base}_${index}`)) index += 1
  return `${base}_${index}`
}

/** Next unique instance name against all stored instances. */
export function nextInstanceName(requested: unknown): string {
  return uniqueInstanceName(
    requested,
    listInstanceRecords().map((inst) => inst.name),
  )
}

/** Deep-clone a workflow definition for an instance snapshot, stripping local trial results. */
export function cloneDefinitionSnapshot(doc: WorkflowDocument): WorkflowDocument {
  const snapshot = JSON.parse(JSON.stringify(doc)) as WorkflowDocument
  for (const node of snapshot.nodes) {
    if (node.data !== null && typeof node.data === 'object' && 'lastRun' in node.data) {
      delete (node.data as Record<string, unknown>).lastRun
    }
  }
  return snapshot
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
}

/**
 * Stable fingerprint of the structural part of a workflow definition (nodes +
 * config + edges; layout position/style excluded). Data imports require this
 * to match the instance's frozen snapshot.
 */
export function computeStructureFingerprint(doc: WorkflowDocument): string {
  const snapshot = cloneDefinitionSnapshot(doc)
  const nodes = (snapshot.nodes as WorkflowNode[])
    .map((node) => ({
      id: node.id,
      kind: node.data?.kind,
      data: node.data,
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
  const edges = snapshot.edges
    .map((edge) => ({
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
    }))
    .sort((a, b) =>
      `${a.source}:${a.sourceHandle}:${a.target}:${a.targetHandle}`.localeCompare(
        `${b.source}:${b.sourceHandle}:${b.target}:${b.targetHandle}`,
      ),
    )
  return createHash('sha256').update(canonicalJson({ nodes, edges })).digest('hex')
}

export function appendEvent(
  instance: WorkflowInstance,
  type: string,
  options: { nodeId?: string; data?: Record<string, unknown> } = {},
): InstanceEvent {
  const seq = (instance.events[instance.events.length - 1]?.seq ?? 0) + 1
  const event: InstanceEvent = {
    seq,
    at: new Date().toISOString(),
    type,
    ...(options.nodeId === undefined ? {} : { nodeId: options.nodeId }),
    ...(options.data === undefined ? {} : { data: options.data }),
  }
  instance.events.push(event)
  return event
}

export function readInstance(id: string): WorkflowInstance | undefined {
  const file = instancePath(id)
  if (file === undefined || !existsSync(file)) return undefined
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as WorkflowInstance
    if (parsed === null || typeof parsed !== 'object' || parsed.id !== id) return undefined
    if (!Array.isArray(parsed.events)) parsed.events = []
    if (parsed.nodeStates === null || typeof parsed.nodeStates !== 'object') parsed.nodeStates = {}
    // Backfill the name for instances written before custom instance names existed.
    if (typeof parsed.name !== 'string' || parsed.name.trim() === '') {
      parsed.name = typeof parsed.workflowName === 'string' && parsed.workflowName.trim() !== '' ? parsed.workflowName.trim() : '未命名'
    }
    return parsed
  } catch {
    return undefined
  }
}

/** Atomic instance write: same-directory temp file + rename (never a torn JSON file). */
export function writeInstance(instance: WorkflowInstance): void {
  const dir = instancesDir()
  mkdirSync(dir, { recursive: true })
  const target = join(dir, `${instance.id}.json`)
  const tmp = join(dir, `.tmp-${instance.id}-${Math.random().toString(36).slice(2, 8)}.json`)
  writeFileSync(tmp, JSON.stringify(instance, null, 2), 'utf8')
  renameSync(tmp, target)
}

/** Delete one instance file permanently; returns false when missing or unremovable. */
export function deleteInstanceRecord(id: string): boolean {
  const file = instancePath(id)
  if (file === undefined || !existsSync(file)) return false
  try {
    rmSync(file, { force: true })
    return true
  } catch {
    return false
  }
}

export function runtimeKindsOfDefinition(doc: WorkflowInstance['definitionSnapshot'] | undefined): InstanceRuntimeNodeKind[] {
  const kinds: InstanceRuntimeNodeKind[] = []
  const seen = new Set<InstanceRuntimeNodeKind>()
  for (const node of doc?.nodes ?? []) {
    const kind = node.data?.kind
    if ((kind === 'schedule' || kind === 'listen') && !seen.has(kind)) {
      seen.add(kind)
      kinds.push(kind)
    }
  }
  return kinds
}

export function instanceSummary(instance: WorkflowInstance): InstanceSummary {
  const labels = new Map<string, string>()
  for (const node of instance.definitionSnapshot?.nodes ?? []) {
    labels.set(node.id, typeof node.data?.label === 'string' && node.data.label ? node.data.label : node.id)
  }
  return {
    id: instance.id,
    name: instance.name,
    ...(instance.workflowId === undefined ? {} : { workflowId: instance.workflowId }),
    workflowName: instance.workflowName,
    status: instance.status,
    trigger: instance.trigger,
    ...(instance.sourceRef === undefined ? {} : { sourceRef: instance.sourceRef }),
    currentNodeIds: instance.currentNodeIds,
    currentNodeLabels: instance.currentNodeIds.map((id) => labels.get(id) ?? id),
    runtimeKinds: runtimeKindsOfDefinition(instance.definitionSnapshot),
    createdAt: instance.createdAt,
    updatedAt: instance.updatedAt,
    revision: instance.revision,
  }
}

export function listInstanceRecords(): WorkflowInstance[] {
  const dir = instancesDir()
  let names: string[]
  try {
    names = readdirSync(dir).filter((name) => name.startsWith('inst-') && name.endsWith('.json'))
  } catch {
    return []
  }
  const out: WorkflowInstance[] = []
  for (const name of names) {
    const inst = readInstance(name.slice(0, -'.json'.length))
    if (inst !== undefined) out.push(inst)
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
}

/** Per-instance in-process serial queue; different instances never block each other. */
const instanceQueues = new Map<string, Promise<void>>()

export function withInstanceLock<T>(instanceId: string, fn: () => Promise<T> | T): Promise<T> {
  const previous = instanceQueues.get(instanceId) ?? Promise.resolve()
  const run = previous.then(() => fn())
  const tail = run.then(
    () => undefined,
    () => undefined,
  )
  instanceQueues.set(instanceId, tail)
  return run.finally(() => {
    if (instanceQueues.get(instanceId) === tail) instanceQueues.delete(instanceId)
  })
}

export function isTerminalStatus(status: InstanceStatus): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

export function isActiveStatus(status: InstanceStatus): boolean {
  return status === 'idle' || status === 'running' || status === 'waiting'
}

export function countActiveInstances(predicate: (instance: WorkflowInstance) => boolean): number {
  return listInstanceRecords().filter((instance) => isActiveStatus(instance.status) && predicate(instance)).length
}

/**
 * Drop terminal instances past retention (30 days / newest 200); active instances
 * are never pruned and never count toward the record cap.
 */
export function pruneInstances(now = Date.now()): void {
  const dir = instancesDir()
  let records: Array<{ file: string; instance: WorkflowInstance }>
  try {
    records = []
    for (const name of readdirSync(dir).filter((n) => n.startsWith('inst-') && n.endsWith('.json'))) {
      const file = join(dir, name)
      const inst = readInstance(name.slice(0, -'.json'.length))
      if (inst !== undefined) records.push({ file, instance: inst })
    }
  } catch {
    return
  }
  records.sort((a, b) => b.instance.updatedAt.localeCompare(a.instance.updatedAt) || b.instance.id.localeCompare(a.instance.id))
  const cutoff = now - INSTANCE_RETENTION_DAYS * 24 * 60 * 60 * 1000
  let terminalIndex = 0
  for (const { file, instance } of records) {
    if (!isTerminalStatus(instance.status)) continue
    let stale = terminalIndex >= INSTANCE_RETENTION_RECORDS
    terminalIndex += 1
    if (!stale) {
      const stamp = Date.parse(instance.updatedAt)
      if (Number.isFinite(stamp)) stale = stamp < cutoff
      else {
        try {
          stale = statSync(file).mtimeMs < cutoff
        } catch {
          stale = false
        }
      }
    }
    if (!stale) continue
    try {
      rmSync(file, { force: true })
    } catch {
      /* best-effort cleanup */
    }
  }
}

/** Initial per-node state for every node in the frozen definition. */
export function initialNodeStates(doc: WorkflowDocument): Record<string, NodeInstanceState> {
  const states: Record<string, NodeInstanceState> = {}
  for (const node of doc.nodes as WorkflowNode[]) {
    states[node.id] = { status: 'pending' }
  }
  return states
}

/** Instance stats for the health/diagnostics report. */
export function instanceStats(): Record<string, unknown> {
  const records = listInstanceRecords()
  const byStatus: Record<string, number> = {}
  for (const rec of records) byStatus[rec.status] = (byStatus[rec.status] ?? 0) + 1
  return {
    dir: instancesDir(),
    total: records.length,
    active: records.filter((r) => isActiveStatus(r.status)).length,
    byStatus,
  }
}
