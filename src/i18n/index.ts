/**
 * Client-side i18n bridge to the DSH host locale service.
 *
 * UI copy uses the Chinese source text as its dictionary key. `locale/zh.json`
 * maps keys to themselves and `locale/en.json` maps them to English; both are
 * registered under the `dsh-workflow` namespace on `ctx.locale`. Editing a
 * language in Settings → General advances the host locale snapshot, which
 * triggers a React refresh through `useT()` and updates copy live.
 */
import { useSyncExternalStore } from 'react'
import { en, zh } from './generated.js'

export const LOCALE_NAMESPACE = 'dsh-workflow'

type Params = Record<string, string | number>
type Translate = (key: string, params?: Params) => string

export interface LocaleServiceLike {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
  bind(namespace: string): Translate
  subscribe?(listener: () => void): () => void
  getSnapshot?(): { active: string }
}

let bound: Translate | undefined
let service: LocaleServiceLike | undefined
let version = 0
const listeners = new Set<() => void>()

function notify(): void {
  version += 1
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function fallbackTranslate(key: string, params?: Params): string {
  if (params === undefined) return key
  return key.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  )
}

/** Attach the host locale service; returns a disposer. */
export function installLocale(locale: LocaleServiceLike): () => void {
  service = locale
  const disposeDictionary = locale.register(LOCALE_NAMESPACE, { zh, en })
  bound = locale.bind(LOCALE_NAMESPACE)
  const unsubscribe = locale.subscribe?.(notify)
  notify()
  return () => {
    unsubscribe?.()
    disposeDictionary?.()
    if (bound !== undefined) bound = undefined
    if (service === locale) service = undefined
  }
}

export function activeLocale(): string {
  return service?.getSnapshot?.().active ?? 'zh'
}

/** Translate a Chinese source key through the host locale service. */
export function tr(key: string, params?: Params): string {
  return bound !== undefined ? bound(key, params) : fallbackTranslate(key, params)
}

/** Re-render the calling component whenever the host language changes. */
export function useLocaleRevision(): number {
  return useSyncExternalStore(subscribe, () => version, () => version)
}

/** Canonical hook used by components: subscribes to locale switches and returns `tr`. */
export function useT(): typeof tr {
  useLocaleRevision()
  return tr
}
