/**
 * Browser-side preset catalog client (GET/POST /dsh-workflow/presets).
 *
 * @module components/presetClient
 */
import type { PresetDefinition, PresetEditLike } from './presetTypes.js'

let cached: Promise<{ presets: PresetDefinition[]; diagnostics: string[] }> | null = null

export function fetchPresetCatalog(force = false): Promise<{ presets: PresetDefinition[]; diagnostics: string[] }> {
  if (cached === null || force) {
    cached = fetch('/dsh-workflow/presets', { method: 'GET' })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          presets?: PresetDefinition[]
          diagnostics?: string[]
          error?: string
        }
        if (!res.ok || !Array.isArray(data.presets)) {
          throw new Error(data.error ?? `HTTP ${res.status}`)
        }
        return { presets: data.presets, diagnostics: Array.isArray(data.diagnostics) ? data.diagnostics : [] }
      })
      .catch((error: unknown) => {
        cached = null
        throw error instanceof Error ? error : new Error(String(error))
      })
  }
  return cached
}

export async function savePreset(
  presetId: string,
  edit: PresetEditLike,
  options: { confirmAllowCustomTemplate?: boolean } = {},
): Promise<{ ok: true; preset: PresetDefinition } | { ok: false; error: string; code?: string }> {
  const res = await fetch('/dsh-workflow/presets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ presetId, edit, ...options }),
  })
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    preset?: PresetDefinition
    error?: string
    code?: string
  }
  if (!res.ok || data.ok !== true || data.preset === undefined) {
    return { ok: false, error: data.error ?? `HTTP ${res.status}`, ...(data.code === undefined ? {} : { code: data.code }) }
  }
  cached = null
  return { ok: true, preset: data.preset }
}

export async function resetPreset(presetId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await fetch('/dsh-workflow/presets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ presetId, reset: true }),
  })
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (!res.ok || data.ok !== true) return { ok: false, error: data.error ?? `HTTP ${res.status}` }
  cached = null
  return { ok: true }
}
