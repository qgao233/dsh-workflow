import { tr } from '../i18n/index.js'
/**
 * Human-friendly cron builder for schedule nodes. Internally it always
 * produces the same cron expression stored in the node data. 5-field values
 * (minute precision) are accepted; new selections are written as 6-field cron
 * with seconds precision (秒 分 时 日 月 周).
 */
import { useEffect, useState, type MouseEvent } from 'react'

export type CronFrequency = 'seconds' | 'minutes' | 'hourly' | 'daily' | 'weekly' | 'monthly'

export interface CronPickerState {
  frequency: CronFrequency
  second: number
  minute: number
  hour: number
  weekday: number
  day: number
  /** Step size for the "每隔 N 秒 / N 分钟" modes. */
  step: number
}

const DEFAULT_STATE: CronPickerState = {
  frequency: 'daily',
  second: 0,
  minute: 30,
  hour: 7,
  weekday: 1,
  day: 1,
  step: 10,
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function buildCron(state: CronPickerState): string {
  switch (state.frequency) {
    case 'seconds':
      return `*/${state.step} * * * * *`
    case 'minutes':
      return `0 */${state.step} * * * *`
    case 'hourly':
      return `${state.second} ${state.minute} * * * *`
    case 'weekly':
      return `${state.second} ${state.minute} ${state.hour} * * ${state.weekday}`
    case 'monthly':
      return `${state.second} ${state.minute} ${state.hour} ${state.day} * *`
    case 'daily':
    default:
      return `${state.second} ${state.minute} ${state.hour} * * *`
  }
}

/** Parse the simple forms produced by this picker (5 or 6 fields); complex expressions return null. */
export function parseCron(value: string): CronPickerState | null {
  const parts = value.trim().split(/\s+/)
  let secRaw = '0'
  let rest: string[]
  if (parts.length === 6) {
    secRaw = parts[0]
    rest = parts.slice(1)
  } else if (parts.length === 5) {
    rest = parts
  } else {
    return null
  }
  const [minRaw, hourRaw, domRaw, monRaw, dowRaw] = rest
  if (monRaw !== '*') return null

  // Every N seconds: */N * * * * *
  const secStep = /^\*\/(\d+)$/.exec(secRaw)
  if (secStep !== null && minRaw === '*' && hourRaw === '*' && domRaw === '*' && dowRaw === '*') {
    const step = Number(secStep[1])
    if (step < 1 || step > 59) return null
    return { ...DEFAULT_STATE, frequency: 'seconds', step }
  }
  // Every N minutes: 0 */N * * * * (6-field) or */N * * * * (5-field)
  const minStep = /^\*\/(\d+)$/.exec(minRaw)
  if (minStep !== null && secRaw === '0' && hourRaw === '*' && domRaw === '*' && dowRaw === '*') {
    const step = Number(minStep[1])
    if (step < 1 || step > 59) return null
    return { ...DEFAULT_STATE, frequency: 'minutes', step }
  }

  if (!/^\d+$/.test(secRaw)) return null
  const second = Number(secRaw)
  if (second < 0 || second > 59) return null
  if (!/^\d+$/.test(minRaw)) return null
  const minute = Number(minRaw)
  if (minute < 0 || minute > 59) return null
  if (hourRaw === '*' && domRaw === '*' && dowRaw === '*') {
    return { ...DEFAULT_STATE, frequency: 'hourly', second, minute }
  }
  if (!/^\d+$/.test(hourRaw)) return null
  const hour = Number(hourRaw)
  if (hour < 0 || hour > 23) return null
  if (domRaw === '*' && dowRaw === '*') {
    return { ...DEFAULT_STATE, frequency: 'daily', second, hour, minute }
  }
  if (domRaw === '*' && /^\d+$/.test(dowRaw)) {
    const raw = Number(dowRaw)
    const weekday = raw === 7 ? 0 : raw
    if (weekday < 0 || weekday > 6) return null
    return { ...DEFAULT_STATE, frequency: 'weekly', second, hour, minute, weekday }
  }
  if (/^\d+$/.test(domRaw) && dowRaw === '*') {
    const day = Number(domRaw)
    if (day < 1 || day > 31) return null
    return { ...DEFAULT_STATE, frequency: 'monthly', second, hour, minute, day }
  }
  return null
}

const WEEKDAYS: Array<{ value: number; get label(): string }> = [
  { value: 1, get label() { return tr("周一") } },
  { value: 2, get label() { return tr("周二") } },
  { value: 3, get label() { return tr("周三") } },
  { value: 4, get label() { return tr("周四") } },
  { value: 5, get label() { return tr("周五") } },
  { value: 6, get label() { return tr("周六") } },
  { value: 0, get label() { return tr("周日") } },
]

const FREQUENCY_OPTIONS: Array<{ value: CronFrequency; get label(): string }> = [
  { value: 'seconds', get label() { return tr("每隔 N 秒") } },
  { value: 'minutes', get label() { return tr("每隔 N 分钟") } },
  { value: 'hourly', get label() { return tr("每小时") } },
  { value: 'daily', get label() { return tr("每天") } },
  { value: 'weekly', get label() { return tr("每周") } },
  { value: 'monthly', get label() { return tr("每月") } },
]

function SecondsSelect({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  return (
    <select
      className="wf-node__select nodrag nopan"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {Array.from({ length: 60 }, (_, i) => (
        <option key={i} value={i}>
          {i} {tr("秒")}</option>
      ))}
    </select>
  )
}

export function CronPicker({
  value,
  onChange,
}: {
  value: string
  onChange: (next: string) => void
}) {
  const [state, setState] = useState<CronPickerState>(() => parseCron(value) ?? DEFAULT_STATE)

  useEffect(() => {
    const parsed = parseCron(value)
    if (parsed !== null && buildCron(parsed) !== buildCron(state)) {
      setState(parsed)
    }
  }, [value, state])

  // Entering picker mode on an empty value immediately materialises the default
  // selection so the underlying cron expression is never left blank.
  useEffect(() => {
    if (value.trim() === '') onChange(buildCron(state))
  }, [value, state, onChange])

  const update = (next: Partial<CronPickerState>): void => {
    const merged = { ...state, ...next }
    setState(merged)
    onChange(buildCron(merged))
  }

  const stop = (event: MouseEvent): void => {
    event.stopPropagation()
  }

  const timeValue = `${pad2(state.hour)}:${pad2(state.minute)}:${pad2(state.second)}`
  const showTime =
    state.frequency === 'daily' || state.frequency === 'weekly' || state.frequency === 'monthly'

  return (
    <div className="wf-cron-picker" onMouseDown={stop}>
      <div className="wf-cron-picker__row">
        <label className="wf-cron-picker__control">
          <span>{tr("频率")}</span>
          <select
            className="wf-node__select nodrag nopan"
            value={state.frequency}
            onChange={(e) => update({ frequency: e.target.value as CronFrequency })}
          >
            {FREQUENCY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {state.frequency === 'hourly' && (
          <label className="wf-cron-picker__control">
            <span>{tr("分钟")}</span>
            <select
              className="wf-node__select nodrag nopan"
              value={state.minute}
              onChange={(e) => update({ minute: Number(e.target.value) })}
            >
              {Array.from({ length: 60 }, (_, i) => (
                <option key={i} value={i}>
                  {i} {tr("分")}</option>
              ))}
            </select>
          </label>
        )}
        {showTime && (
          <label className="wf-cron-picker__control">
            <span>{tr("时间（时:分:秒）")}</span>
            <input
              className="wf-node__input nodrag nopan"
              type="time"
              step={1}
              value={timeValue}
              onChange={(e) => {
                const [h, m, s] = e.target.value.split(':').map((n) => Number(n))
                if (!Number.isFinite(h) || !Number.isFinite(m)) return
                update({
                  hour: Math.max(0, Math.min(23, h)),
                  minute: Math.max(0, Math.min(59, m)),
                  second: Math.max(0, Math.min(59, Number.isFinite(s) ? s : 0)),
                })
              }}
            />
          </label>
        )}
      </div>
      {(state.frequency === 'seconds' || state.frequency === 'minutes') && (
        <label className="wf-cron-picker__control">
          <span>{state.frequency === 'seconds' ? tr("每隔（秒）") : tr("每隔（分钟）")}</span>
          <input
            className="wf-node__input nodrag nopan"
            type="number"
            min={1}
            max={59}
            step={1}
            value={state.step}
            onChange={(e) => {
              const raw = Number(e.target.value)
              if (!Number.isFinite(raw)) return
              update({ step: Math.max(1, Math.min(59, Math.floor(raw))) })
            }}
          />
        </label>
      )}
      {state.frequency === 'hourly' && (
        <label className="wf-cron-picker__control">
          <span>{tr("秒")}</span>
          <SecondsSelect value={state.second} onChange={(second) => update({ second })} />
        </label>
      )}
      {state.frequency === 'weekly' && (
        <label className="wf-cron-picker__control">
          <span>{tr("星期")}</span>
          <select
            className="wf-node__select nodrag nopan"
            value={state.weekday}
            onChange={(e) => update({ weekday: Number(e.target.value) })}
          >
            {WEEKDAYS.map((day) => (
              <option key={day.value} value={day.value}>
                {day.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {state.frequency === 'monthly' && (
        <label className="wf-cron-picker__control">
          <span>{tr("日期")}</span>
          <select
            className="wf-node__select nodrag nopan"
            value={state.day}
            onChange={(e) => update({ day: Number(e.target.value) })}
          >
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {tr("每月")} {i + 1} {tr("日")}</option>
            ))}
          </select>
        </label>
      )}
      <div className="wf-cron-picker__preview">
        <span>{tr("Cron 表达式")}</span>
        <code>{value.trim() === '' ? buildCron(state) : value}</code>
      </div>
      {parseCron(value) === null && value.trim() !== '' && (
        <div className="wf-cron-picker__hint">{tr("当前为较复杂的自定义表达式，修改上面的选择后将覆盖为新规则。")}</div>
      )}
    </div>
  )
}
