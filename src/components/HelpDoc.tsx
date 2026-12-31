import { tr } from '../i18n/index.js'
/**
 * Usage / help + AI authoring guide for dsh-workflow.
 *
 * Mounted through `overlayHost()` like the other page windows, so it covers the
 * workflow page rather than the whole application window.
 *
 * Keep this document in step with the implementation: `/run` and `/run-agent`
 * are the only host routes a node calls, scheduled and listened runs walk the
 * same graph as the toolbar's Run, and every execution is stored as a run file.
 *
 * @module components/HelpDoc
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconDismiss } from './FluentIcons.js'
import { overlayHost } from './overlayHost.js'

/** Convert the rendered help body DOM into a Markdown document. */
function inlineMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as HTMLElement
  const tag = el.tagName.toLowerCase()
  if (tag === 'br') return '\n'
  if (tag === 'code') return `\`${el.textContent ?? ''}\``
  const inner = Array.from(el.childNodes).map(inlineMarkdown).join('')
  if ((tag === 'strong' || tag === 'b') && inner.trim() !== '') return `**${inner}**`
  if (tag === 'em' || tag === 'i') return `*${inner}*`
  return inner
}

function cellMarkdown(cell: Element): string {
  return inlineMarkdown(cell).replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\|').trim()
}

function blocksMarkdown(root: HTMLElement): string[] {
  const blocks: string[] = []
  for (const child of Array.from(root.children)) {
    const el = child as HTMLElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'section') {
      blocks.push(...blocksMarkdown(el))
      continue
    }
    if (/^h[1-6]$/.test(tag)) {
      const text = inlineMarkdown(el).trim()
      if (text !== '') blocks.push(`${'#'.repeat(Number(tag[1]))} ${text}`)
      continue
    }
    if (tag === 'p') {
      const text = inlineMarkdown(el).trim()
      if (text !== '') blocks.push(text)
      continue
    }
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children)
        .filter((item) => item.tagName.toLowerCase() === 'li')
        .map((item, index) => `${tag === 'ol' ? `${index + 1}.` : '-'} ${inlineMarkdown(item).trim()}`)
      if (items.length > 0) blocks.push(items.join('\n'))
      continue
    }
    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr')).map((row) =>
        Array.from(row.children).map((cell) => cellMarkdown(cell)),
      )
      if (rows.length === 0) continue
      const columns = Math.max(...rows.map((row) => row.length))
      const pad = (row: string[]): string[] => [...row, ...Array.from({ length: columns - row.length }, () => '')]
      const header = pad(rows[0])
      const body = rows.slice(1).map(pad)
      blocks.push(
        [
          `| ${header.join(' | ')} |`,
          `| ${header.map(() => '---').join(' | ')} |`,
          ...body.map((row) => `| ${row.join(' | ')} |`),
        ].join('\n'),
      )
      continue
    }
    if (tag === 'pre') {
      blocks.push(['```', (el.textContent ?? '').replace(/\s+$/, ''), '```'].join('\n'))
      continue
    }
    if (el.classList.contains('wf-helpdoc__note') || el.classList.contains('wf-helpdoc__warn')) {
      const text = inlineMarkdown(el).trim()
      if (text !== '') blocks.push(text.split('\n').map((line) => `> ${line}`).join('\n'))
      continue
    }
    const text = inlineMarkdown(el).trim()
    if (text !== '') blocks.push(text)
  }
  return blocks
}

function WidthToggleIcon({ wide }: { wide: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      {wide ? (
        <path d="M8 12h8M8 12l2.5-2.5M8 12l2.5 2.5M16 12l-2.5-2.5M16 12l-2.5 2.5" />
      ) : (
        <path d="M8 12h8M8 12l2.5 2.5M8 12l2.5-2.5M16 12l-2.5 2.5M16 12l-2.5-2.5" />
      )}
    </svg>
  )
}

function CopyIcon({ copied }: { copied: boolean }) {
  return copied ? (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.2 4.2L19 6.8" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="8" width="11" height="11" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </svg>
  )
}

function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="wf-helpdoc__note">
      <strong>{title}：</strong>
      <span>{children}</span>
    </div>
  )
}

function Warn({ children }: { children: ReactNode }) {
  return <div className="wf-helpdoc__warn">⚠️ {children}</div>
}

function Code({ children }: { children: string }) {
  return <pre className="wf-helpdoc__code">{children}</pre>
}

function THead({ cols }: { cols: string[] }) {
  return (
    <thead>
      <tr>
        {cols.map((c, i) => (
          <th key={i}>{c}</th>
        ))}
      </tr>
    </thead>
  )
}

export function HelpDoc({ onClose }: { onClose: () => void }) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(copiedTimer.current), [])

  const copyMarkdown = async (): Promise<void> => {
    const root = bodyRef.current
    if (root === null) return
    const title = tr('工作流使用指南')
    const markdown = `# ${title}\n\n${blocksMarkdown(root).join('\n\n')}\n`
    try {
      if (navigator.clipboard?.writeText !== undefined) {
        await navigator.clipboard.writeText(markdown)
      } else {
        throw new Error('clipboard unavailable')
      }
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = markdown
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      try {
        document.execCommand('copy')
      } catch {
        /* best effort */
      }
      document.body.removeChild(textarea)
    }
    setCopied(true)
    window.clearTimeout(copiedTimer.current)
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1600)
  }

  return createPortal(
    <div className={`wf-helpdoc${wide ? ' wf-helpdoc--wide' : ''}`} role="dialog" aria-label={tr("工作流使用指南")}>
      <div className="wf-helpdoc__head">
        <div className="wf-helpdoc__title">{tr("工作流使用指南")}</div>
        <div className="wf-helpdoc__actions">
          <button
            type="button"
            className={`wf-helpdoc__tool${wide ? ' wf-helpdoc__tool--active' : ''}`}
            onClick={() => setWide((value) => !value)}
            title={wide ? tr('恢复默认内容宽度') : tr('切换为自适应窗口宽度')}
            aria-label={wide ? tr('恢复默认内容宽度') : tr('切换为自适应窗口宽度')}
            aria-pressed={wide}
          >
            <WidthToggleIcon wide={wide} />
          </button>
          <button
            type="button"
            className="wf-helpdoc__tool"
            onClick={() => void copyMarkdown()}
            title={copied ? tr('已复制') : tr('复制为 Markdown')}
            aria-label={copied ? tr('已复制') : tr('复制为 Markdown')}
          >
            <CopyIcon copied={copied} />
          </button>
          <button className="wf-helpdoc__close" onClick={onClose} aria-label={tr("关闭")}>
            <IconDismiss size={16} />
          </button>
        </div>
      </div>
      <div ref={bodyRef} className="wf-helpdoc__body">
        {/* ---------- 1 这是什么 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("1. 这是什么")}</h2>
          <p>
            {tr("「DSH 工作流」是 DSH 里的一页画布（注册在宿主主页面的")} <code>main</code> {tr("槽），不是浮层。一张工作流 =")}{' '}
            <b>{tr("一批节点")}</b> + <b>{tr("一批连线")}</b>{tr("：每个节点读上游结果（表达式里叫")} <code>result</code>{tr("），处理完再交给下游。")}</p>
          <p>{tr("同一张图有两种执行入口，规则完全一致：")}</p>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("入口"), tr("谁在跑"), tr("用什么触发")]} />
            <tbody>
              <tr>
                <td>{tr("手动运行")}</td>
                <td>{tr("浏览器里的画布逐节点驱动，代码/Agent 节点调宿主路由")}</td>
                <td>{tr("顶栏")} <b>{tr("▶ 运行")}</b></td>
              </tr>
              <tr>
                <td>{tr("定时 / 监听")}</td>
                <td>{tr("宿主后台跑同一张图，无需打开画布")}</td>
                <td><b>{tr("定时")}</b> {tr("节点（cron）或")} <b>{tr("监听")}</b> {tr("节点（常驻进程）")}</td>
              </tr>
            </tbody>
          </table>
          <h3>{tr("数据放在哪")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("路径（相对 dsh-workflow/）"), tr("内容")]} />
            <tbody>
              <tr><td><code>workflows/&lt;id&gt;.json</code></td><td>{tr("工作流文档，一次保存一份")}</td></tr>
              <tr><td><code>runs/</code></td><td>{tr("每次运行一份记录（手动 / 定时 / 监听）")}</td></tr>
              <tr><td><code>schedules.json</code></td><td>{tr("定时任务，含保存那一刻的工作流快照")}</td></tr>
              <tr><td><code>listeners.json</code></td><td>{tr("监听进程状态与最近事件")}</td></tr>
              <tr><td><code>requests.json</code></td><td>{tr("最近 20 次路由判定（排查 401/403 用）")}</td></tr>
              <tr><td><code>health.json</code></td><td>{tr("能力自检报告")}</td></tr>
            </tbody>
          </table>
        </section>

        {/* ---------- 2 界面速览 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("2. 界面速览")}</h2>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("位置"), tr("控件"), tr("作用")]} />
            <tbody>
              <tr><td>{tr("侧栏")}</td><td>{tr("DSH 工作流")}</td><td>{tr("打开主面板（工作流 / 实例 / 自动化 / 运行记录 / 预设）；再点会话即回到对话")}</td></tr>
              <tr><td>{tr("顶栏")}</td><td>{tr("执行工作区 / 使用文档")}</td><td>{tr("全局默认工作区；本文档")}</td></tr>
              <tr><td>{tr("工作流列表")}</td><td>{tr("新建 / 导入 / 打开 / 重命名 / 删除 / 复制")}</td><td>{tr("管理已保存工作流与只读内置示例")}</td></tr>
              <tr><td>{tr("设计器顶栏")}</td><td>{tr("← 工作流列表 / 工作流名 / 工作区 / 新建 / 保存 / 另存为 / 导入 / 导出")}</td><td>{tr("返回列表；重命名；存到")} <code>workflows/</code>{tr("；导出单个")} <code>.workflow.json</code></td></tr>
              <tr><td>{tr("设计器顶栏右")}</td><td>{tr("▶ 试运行 / ＋ 创建实例")}</td><td>{tr("试运行不创建实例也不写运行记录；创建实例生成一条未运行实例")}</td></tr>
              <tr><td>{tr("画布左下")}</td><td>{tr("➕ 添加节点 / 📂 工作流")}</td><td>{tr("节点面板；工作流库（可点、可拖到画布）")}</td></tr>
              <tr><td>{tr("画布右侧")}</td><td>{tr("检查器")}</td><td>{tr("选中节点后在这里改属性")}</td></tr>
              <tr><td>{tr("实例页")}</td><td>{tr("实例列表 / 实例画布")}</td><td>{tr("实例名称可改、工作区只读；创建后为未运行，点运行才执行；支持导入/导出（流程定义/实例数据/流程定义和数据）与重置")}</td></tr>
              <tr><td>{tr("自动化页")}</td><td>{tr("定时 / 监听")}</td><td>{tr("管理定时任务与监听任务")}</td></tr>
              <tr><td>{tr("运行记录页")}</td><td>{tr("运行列表 / 运行详情")}</td><td>{tr("查看历史运行结果、节点明细与最终输出，可在画布回放")}</td></tr>
            </tbody>
          </table>
          <p>
            {tr("运行结束后节点边框会变色（绿=成功、红=失败、蓝=进行中），节点上显示耗时与时间；点「定时/监听」里的某次运行可以回放， 画布顶部会出现「返回编辑」浮条。")}</p>
          <Note title={tr("删除")}>
            {tr("选中节点/连线后按")} <code>Delete</code> {tr("或")} <code>Backspace</code> {tr("删除；在输入框里打字时不会误删。")}</Note>
        </section>

        {/* ---------- 3 执行模型 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("3. 执行模型（先看这一节）")}</h2>

          <h3>{tr("3.1 手动运行：浏览器逐节点驱动")}</h3>
          <ul>
            <li>{tr("起点是所有")} <b>{tr("触发器 / 定时 / 监听")}</b> {tr("节点；一个都没有时从全部节点开始。")}</li>
            <li>{tr("单次遍历，每个节点在一次运行里只进一次；循环体内每轮用独立的访问记录，所以 body 每轮都会真跑。")}</li>
            <li>{tr("步骤上限")} <b>100000</b> {tr("步，超过会报「可能死循环」并中断。")}</li>
            <li>{tr("代码节点调")} <code>POST /dsh-workflow/run</code>{tr("，Agent 节点调")} <code>POST /dsh-workflow/run-agent</code>{tr("；分支、循环、输出在浏览器内求值。")}</li>
            <li>{tr("节点失败默认")}<b>{tr("切断这条分支")}</b>{tr("（下游不跑）；")}<code>onError:"continue"</code> {tr("时把空串继续往下传。")}</li>
            <li><code>retries</code> {tr("只重试")}<b>{tr("本节点自己")}</b>{tr("的失败，不重试下游报错，也不重试步数守卫。")}</li>
            <li>{tr("运行结束会写一条运行记录，所以手动运行也能在「定时/监听」里回放。")}</li>
          </ul>

          <h3>{tr("3.2 定时运行：宿主后台跑快照")}</h3>
          <ul>
            <li>{tr("到达")} <code>nextFireAt</code> {tr("时，宿主执行")}<b>{tr("保存这个定时任务那一刻的工作流快照")}</b>（<code>schedules.json</code> {tr("里的")} <code>doc</code>{tr("），不是磁盘上的最新文件。")}</li>
            <li>{tr("先推进锚点再执行：崩在运行中途只损失那一次，不会无限重放。")}</li>
            <li>{tr("进程睡眠/关机错过多次触发时，恢复后")}<b>{tr("只补一次")}</b>{tr("（锚点直接跳到下一个未来时间）。")}</li>
            <li>{tr("同一个定时任务上一次还没跑完时，这一次")}<b>{tr("直接跳过")}</b>{tr("，不会叠跑。")}</li>
            <li>{tr("Agent 节点用文档里记的执行工作区（缺省用最近用过的）创建或复用运行会话。")}</li>
          </ul>

          <h3>{tr("3.3 监听运行：常驻进程，一行一个事件")}</h3>
          <ul>
            <li>{tr("监听节点的 ESM JS 脚本由宿主 JS 运行时常驻执行；")}<b>{tr("stdout 每一行 = 一个事件")}</b>{tr("，每个事件完整跑一遍流程。")}</li>
            <li>{tr("以")} <code>[ready]</code> {tr("开头的行只记状态，不触发。")}</li>
            <li><code>minIntervalMs</code>{tr("（默认 500，最大 60000）内的连续事件")}<b>{tr("合并成最新一条")}</b>{tr("；队列最多 5 条，超出丢最旧的并记")} <code>droppedCount</code>。</li>
            <li>{tr("事件严格串行：上一次没跑完不会开下一次。")}</li>
            <li>{tr("必须先保存工作流，才能在「定时/监听」里启动；进程退出会变成 error 并停止。")}</li>
          </ul>
        </section>

        {/* ---------- 4 文档结构 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("4. 工作流文档（JSON）")}</h2>
          <p>{tr("保存到")} <code>workflows/&lt;id&gt;.json</code> {tr("的内容，也是「导出」下载的格式：")}</p>
          <Code>{tr("{\n  \"version\": 1,\n  \"name\": \"我的工作流\",\n  \"description\": \"可选\",\n  \"executionWorkspaceId\": \"可选，Agent 节点的执行工作区\",\n  \"executionWorkspaceTitle\": \"可选，仅用于显示\",\n  \"nodes\": [\n    { \"id\": \"t1\", \"type\": \"workflow\", \"position\": { \"x\": 40, \"y\": 200 },\n      \"data\": { \"kind\": \"trigger\", \"label\": \"入口\", \"text\": \"任务内容\" },\n      \"style\": { \"width\": 124, \"height\": 124 } }\n  ],\n  \"edges\": [ { \"id\": \"e1\", \"source\": \"t1\", \"target\": \"c1\" } ]\n}")}</Code>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("说明")]} />
            <tbody>
              <tr><td><code>version</code></td><td>{tr("固定")} <code>1</code>。</td></tr>
              <tr><td><code>name</code></td><td>{tr("工作流名；保存时宿主的同名去重会把它改成")} <code>X (2)</code> {tr("这类。")}</td></tr>
              <tr><td><code>nodes[]</code> / <code>edges[]</code></td><td>{tr("节点与连线，见下。")}</td></tr>
              <tr><td><code>executionWorkspaceId</code></td><td>{tr("可选。定时/监听运行时 Agent 节点用哪个工作区。")}</td></tr>
            </tbody>
          </table>

          <h3>{tr("节点结构")}</h3>
          <Code>{tr("{\n  \"id\": \"唯一 id\",                 // 必须唯一，连线靠它引用\n  \"type\": \"workflow\",              // 固定\n  \"position\": { \"x\": 0, \"y\": 0 },  // 画布坐标，x 向右、y 向下\n  \"data\": { \"kind\": \"code\", \"label\": \"显示名\", ... },\n  \"style\": { \"width\": 124, \"height\": 124 }  // 必须与下面尺寸一致\n}")}</Code>
          <Warn>
            {tr("导入时不会自动修正尺寸（")}<code>style</code> {tr("原样生效），尺寸不对连接点就会偏。文档里不需要")}<code>selected</code> / <code>measured</code> / <code>lastRun</code> / <code>updatedAt</code>{tr("，写了也无害。")}</Warn>
          <h3>{tr("节点尺寸（style.width / height）")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("节点"), tr("尺寸")]} />
            <tbody>
              <tr><td>trigger / schedule / listen / code / output</td><td><code>124 × 124</code></td></tr>
              <tr><td>agent</td><td><code>212 × 128</code></td></tr>
              <tr><td>if / switch / loop / while</td><td><code>132 × 132</code></td></tr>
              <tr><td>note</td><td><code>168 × 120</code></td></tr>
            </tbody>
          </table>
        </section>

        {/* ---------- 5 data 字段总表 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>5. <code>data</code> {tr("字段总表")}</h2>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("适用"), tr("说明")]} />
            <tbody>
              <tr><td><code>kind</code></td><td>{tr("全部")}</td><td>{tr("节点类型，决定行为。")}</td></tr>
              <tr><td><code>label</code></td><td>{tr("全部")}</td><td>{tr("画布上的显示名。")}</td></tr>
              <tr><td><code>text</code></td><td>trigger / schedule / listen / note</td><td>{tr("流程输入文字；note 用它存正文。")}</td></tr>
              <tr><td><code>cron</code></td><td>schedule</td><td>{tr("6 段秒级 cron（秒 分 时 日 月 周），兼容 5 段（分 时 日 月 周，秒默认为 0），宿主本地时区。")}</td></tr>
              <tr><td><code>timezone</code></td><td>schedule</td><td>{tr("当前")}<b>{tr("仅存储、不生效")}</b>{tr("（按宿主本地时区触发）。")}</td></tr>
              <tr><td><code>code</code></td><td>code / listen</td><td>{tr("ESM JS 脚本源码。")}</td></tr>
              <tr><td><code>language</code></td><td>code / listen</td><td>{tr("脚本语言类型；当前仅支持")} <code>esm-js</code>（ESM JS）。</td></tr>
              <tr><td><code>minIntervalMs</code></td><td>listen</td><td>{tr("事件合并窗口，默认")} <code>"500"</code>{tr("，上限 60000。")}</td></tr>
              <tr><td><code>prompt</code></td><td>agent</td><td>{tr("追加在上游输入后面的指令。")}</td></tr>
              <tr><td><code>model</code></td><td>agent</td><td><code>"provider|modelId"</code>{tr("；空 = 继承当前模型。")}</td></tr>
              <tr><td><code>condition</code></td><td>if / switch / while</td><td>{tr("JS 表达式，变量只有")} <code>result</code>。</td></tr>
              <tr><td><code>cases</code></td><td>switch</td><td>{tr("逗号分隔的匹配值，每个对应一个输出口。")}</td></tr>
              <tr><td><code>mode</code></td><td>loop</td><td><code>"items"</code>{tr("（默认）或")} <code>"count"</code>。</td></tr>
              <tr><td><code>itemsExpr</code></td><td>loop(items)</td><td>{tr("从")} <code>result</code> {tr("求数组的表达式。")}</td></tr>
              <tr><td><code>count</code></td><td>loop(count)</td><td>{tr("重复次数（字符串，从 1 开始生成）。")}</td></tr>
              <tr><td><code>maxIters</code></td><td>loop / while</td><td>{tr("迭代硬上限，默认 100。")}</td></tr>
              <tr><td><code>collect</code></td><td>loop / while</td><td>{tr("true = 把每轮结果收成 JSON 数组交给")} <code>done</code>。</td></tr>
              <tr><td><code>template</code></td><td>output</td><td>{tr("展示模板，支持")} <code>{'{{result}}'}</code>。</td></tr>
              <tr><td><code>timeout</code></td><td>code / agent</td><td>{tr("秒；留空不额外限制（code 另有 10 分钟硬上限）。")}</td></tr>
              <tr><td><code>onError</code></td><td>code / agent</td><td><code>"stop"</code>{tr("（默认，切断分支）/")} <code>"continue"</code>{tr("（传空串继续）。")}</td></tr>
              <tr><td><code>retries</code></td><td>code / agent</td><td>{tr("失败后额外尝试次数，0–5。")}</td></tr>
              <tr><td><code>retryDelayMs</code></td><td>code / agent</td><td>{tr("两次尝试之间等待毫秒数，0–10000。")}</td></tr>
              <tr><td><code>notes</code></td><td>{tr("全部")}</td><td>{tr("备注，不参与执行。")}</td></tr>
            </tbody>
          </table>
          <Note title={tr("默认值")}>
            {tr("新建 code / agent 节点会自动带上")} <code>timeout:"120"</code>{tr("；新建 listen 节点带")} <code>minIntervalMs:"500"</code>。
          </Note>
        </section>

        {/* ---------- 6 节点详解 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("6. 节点详解")}</h2>

          <h3>{tr("6.1 触发器 trigger")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>text</code></td><td>{tr("流程输入，原样传给下游。")}</td></tr>
            </tbody>
          </table>
          <p>{tr("一个右侧输出口。手动运行时它是最先执行的起点之一。")}</p>

          <h3>{tr("6.2 定时 schedule")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>cron</code></td><td>{tr("6 段：秒 分 时 日 月 周（精确到秒）；兼容 5 段：分 时 日 月 周（秒默认 0）。支持")} <code>*</code>、<code>N</code>、<code>a-b</code>、<code>*/n</code>、<code>a-b/n</code>{tr("、逗号列表。")}</td></tr>
              <tr><td><code>text</code></td><td>{tr("本次运行的输入文字（可选）。")}</td></tr>
              <tr><td><code>timezone</code></td><td>{tr("存档字段，目前不生效。")}</td></tr>
            </tbody>
          </table>
          <Code>{tr("30 8 * * *      # 每天 08:30\n0 */2 * * *     # 每 2 小时整点\n0 9 * * 1-5     # 工作日 09:00")}</Code>
          <Warn>
            {tr("不支持秒、星期英文名、")}<code>@daily</code> {tr("这类写法，分钟精度、按")}<b>{tr("宿主本地时区")}</b>{tr("匹配。调度的是「保存定时任务那一刻的快照」，")}<b>{tr("改完代码要回到这个节点重新保存一次定时")}</b>{tr("，否则到点跑的还是旧快照。")}</Warn>

          <h3>{tr("6.3 监听 listen")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>code</code></td><td>{tr("常驻 Python 程序；每行 stdout 触发一次流程。")}</td></tr>
              <tr><td><code>minIntervalMs</code></td><td>{tr("合并窗口，默认 500ms；连发事件只保留最新一条。")}</td></tr>
            </tbody>
          </table>
          <Code>{tr("import sys, time\nprint('[ready] watching')      # 只记状态，不触发\nfor i in range(5):\n    print('event ' + str(i))   # 每一行 = 一次运行\n    sys.stdout.flush()\n    time.sleep(2)")}</Code>
          <Note title={tr("启动步骤")}>
            {tr("先")}<b>{tr("保存工作流")}</b>{tr("，再打开「定时/监听」→ 监听页启动。停止后")} <code>enabled</code> {tr("会记住，宿主重启会尝试恢复； 启动失败或进程退出会在面板里显示 error 与最近日志。")}</Note>

          <h3>{tr("6.4 子智能体 SubAgent")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>prompt</code></td><td>{tr("追加在上游输入后面的指令：最终提示 = 上游输出 + 空行 + prompt。")}</td></tr>
              <tr><td><code>model</code></td><td><code>"provider|modelId"</code>{tr("；留空继承当前会话模型。")}</td></tr>
              <tr><td><code>timeout</code> / <code>onError</code> / <code>retries</code> / <code>retryDelayMs</code></td><td>{tr("同通用字段。")}</td></tr>
            </tbody>
          </table>
          <Note title={tr("它到底在跑什么")}>
            {tr("子智能体节点会启动一个")}<b>{tr("真实的 DSH 子智能体")}</b>{tr("，拥有你在 DSH 里的工具能力（联网、文件、搜索等）， 并在")}<b>{tr("执行工作区")}</b>{tr("的运行会话下工作（首次运行会创建会话）。它")}<b>{tr("拿不到父对话的记忆")}</b>{tr("，只收到「上游输出 + prompt」。")}</Note>
          <Warn>
            {tr("手动运行时如果图里有 Agent 节点却没选执行工作区，运行会被拦下并提示先选工作区；定时运行时用文档里保存的")}<code>executionWorkspaceId</code>{tr("（缺省用最近用过的）。")}</Warn>

          <h3>{tr("6.5 脚本 code（Script / ESM JS）")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>code</code></td><td>{tr("ESM JS 源码，以宿主 JS 运行时（")}<code>node --input-type=module -e &lt;code&gt;</code>{tr("）执行。")}</td></tr>
              <tr><td><code>timeout</code></td><td>{tr("秒；")}<code>0</code>{tr("/空 = 不额外限制（仍有 600 秒硬上限）。")}</td></tr>
              <tr><td><code>onError</code> / <code>retries</code> / <code>retryDelayMs</code></td><td>{tr("同通用字段。")}</td></tr>
            </tbody>
          </table>
          <Code>{tr("import os, json\nraw = os.environ.get('DSH_INPUT', '')   # 上游输出\nn = len(json.loads(raw)) if raw.strip().startswith('[') else 0\nprint(json.dumps({'items': n}))         # stdout 就是节点输出")}</Code>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("细节"), tr("行为")]} />
            <tbody>
              <tr><td>{tr("输入")}</td><td>{tr("环境变量")} <code>DSH_INPUT</code>{tr("（UTF-8）；非字符串输入会先 JSON 序列化。")}</td></tr>
              <tr><td>{tr("输出")}</td><td><b>{tr("stdout 去首尾空白后整段就是节点输出")}</b>{tr("；同时按行记入日志。")}</td></tr>
              <tr><td>{tr("失败")}</td><td>{tr("进程非 0 退出或超时才算失败，报错取 stderr（没有则取退出信息）。")}<b>{tr("退出码 0 时 stderr 不影响结果")}</b>。</td></tr>
              <tr><td>{tr("编码 / 时区")}</td><td>{tr("强制 UTF-8（")}<code>PYTHONIOENCODING</code>/<code>PYTHONUTF8</code>{tr("）；启动时会移除")} <code>TZ</code>{tr("，Python 与系统时区一致。")}</td></tr>
              <tr><td>{tr("解释器")}</td><td>{tr("依次尝试")} <code>python</code> → <code>python3</code> → <code>py</code>{tr("；都没有则节点报错。")}</td></tr>
            </tbody>
          </table>
          <Warn>
            {tr("只有 Python。旧文档里的")} <code>language</code> {tr("字段会被忽略，TypeScript 代码需要改写为 Python。stdout 尽量只打印结果， 乱打印会让下游拿到一坨文本。")}</Warn>

          <h3>{tr("6.6 If 分流 if")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>condition</code></td><td>{tr("布尔表达式，变量")} <code>result</code> {tr("= 上游输出。")}</td></tr>
            </tbody>
          </table>
          <p>{tr("两个输出口：")}<code>true</code> / <code>false</code>{tr("。为真走 true，否则走 false；都没连就原样把输入还给下游。")}</p>
          <Code>{`Number(result) > 10
Number(JSON.parse(result).n) > 10
result.includes("AI")
JSON.parse(result).code === 0`}</Code>

          <h3>{tr("6.7 Switch 多路 switch")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>condition</code></td><td>{tr("取值表达式（")}<code>result</code> {tr("为上游输出）。")}</td></tr>
              <tr><td><code>cases</code></td><td>{tr("逗号分隔的匹配值；值会先")} <code>String()</code> {tr("再")}<b>{tr("全等")}</b>{tr("比较。")}</td></tr>
            </tbody>
          </table>
          <p>{tr("输出口：每个 case 一个，外加")} <code>default</code> {tr("兜底。")}</p>
          <Warn>
            {tr("全等比较是大小写敏感的：")}<code>Morning</code> {tr("不会命中")} <code>morning</code>{tr("。case 里不要写引号或多余空格。")}</Warn>

          <h3>{tr("6.8 Loop 循环 loop")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>mode</code></td><td><code>"items"</code> {tr("遍历数组（默认）；")}<code>"count"</code> {tr("固定次数（生成 \"1\"..\"N\"）。")}</td></tr>
              <tr><td><code>itemsExpr</code></td><td>{tr("mode=items 时求数组的表达式，如")} <code>JSON.parse(result)</code>。</td></tr>
              <tr><td><code>count</code></td><td>{tr("mode=count 时的次数。")}</td></tr>
              <tr><td><code>maxIters</code></td><td>{tr("硬上限，默认 100。")}</td></tr>
              <tr><td><code>collect</code></td><td>{tr("true = 每轮结果收成 JSON 数组交给")} <code>done</code>{tr("；false = 只用最后一轮。")}</td></tr>
            </tbody>
          </table>
          <p>
            {tr("端口：右侧")} <code>iterate</code>{tr("（进 body）、")}<code>done</code>{tr("（跑完接后续）；左侧")} <code>in</code>{tr("（首次进入）、")}<code>back</code>{tr("（body 回流）。 body 最后一个节点连回")} <code>back</code>{tr("，它的输出就是「本轮结果」。")}</p>

          <h3>{tr("6.9 While 条件循环 while")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>condition</code></td><td>{tr("每轮开始判断，")}<code>result</code> {tr("= 当前值（首轮是上游输出）。")}</td></tr>
              <tr><td><code>maxIters</code></td><td>{tr("硬上限，默认 100。")}</td></tr>
              <tr><td><code>collect</code></td><td>{tr("true = 收集每轮结果。")}</td></tr>
            </tbody>
          </table>
          <p>{tr("端口同 loop。")}<code>back</code> {tr("回流的值成为下一轮的当前值，直到条件为假。")}</p>
          <Note title={tr("写条件的建议")}>
            {tr("用字符串/状态判断更稳：")}<code>{tr("result !== \"完成\"")}</code>{tr("。数字比较记得先")} <code>Number(result)</code>。
          </Note>

          <h3>{tr("6.10 输出 output")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("字段"), tr("作用")]} />
            <tbody>
              <tr><td><code>template</code></td><td>{tr("展示模板，支持")} <code>{'{{result}}'}</code> {tr("占位；留空等价于")} <code>{'{{result}}'}</code>。</td></tr>
            </tbody>
          </table>
          <p>{tr("它是流程的收尾展示节点，渲染结果会继续往下传（一般不再接后续）。")}</p>

          <h3>{tr("6.11 备注 note")}</h3>
          <p>{tr("纯注释，正文存在")} <code>text</code> {tr("里，")}<b>{tr("没有任何连接口")}</b>{tr("，不参与执行。")}</p>
        </section>

        {/* ---------- 7 端口与连线 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("7. 端口与连线（handle 必须精确）")}</h2>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("源节点"), 'sourceHandle', 'targetHandle']} />
            <tbody>
              <tr><td>trigger / schedule / listen / code / agent / output</td><td>{tr("无")}</td><td>{tr("无")}</td></tr>
              <tr><td>if</td><td><code>true</code> / <code>false</code></td><td>{tr("无")}</td></tr>
              <tr><td>switch</td><td>{tr("case 值 或")} <code>default</code></td><td>{tr("无")}</td></tr>
              <tr><td>{tr("loop / while（出）")}</td><td><code>iterate</code> / <code>done</code></td><td>{tr("无")}</td></tr>
              <tr><td>{tr("loop / while（入）")}</td><td>{tr("无")}</td><td><code>in</code> / <code>back</code></td></tr>
              <tr><td>note</td><td>{tr("不可连")}</td><td>{tr("不可连")}</td></tr>
            </tbody>
          </table>
          <Code>{`{ "id": "e1", "source": "t1", "target": "c1" }
{ "id": "e2", "source": "i1", "target": "a1", "sourceHandle": "true" }
{ "id": "e3", "source": "l1", "target": "b1", "sourceHandle": "iterate" }
{ "id": "e4", "source": "b1", "target": "l1", "targetHandle": "back" }
{ "id": "e5", "source": "l1", "target": "o1", "sourceHandle": "done" }`}</Code>
          <Warn>
            {tr("if 的普通连线如果没写")} <code>sourceHandle</code>{tr("，运行时会当作")} <code>true</code>{tr("；switch 没有匹配项、也没连")}<code>default</code> {tr("时，流程会在该节点停住并把输入原样交回。别依赖这些兜底，把 handle 写全。")}</Warn>
        </section>

        {/* ---------- 8 result 与表达式 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>8. <code>result</code> {tr("与表达式")}</h2>
          <p>
            {tr("表达式用 JS 求值（等价于")} <code>{tr("new Function('result', 'return (表达式)')")}</code>{tr("），浏览器和宿主各跑一次，结果是")}<b>{tr("普通 JS 值")}</b>{tr("；但传进节点的")} <code>result</code> <b>{tr("永远是字符串")}</b>。
          </p>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("上游 result"), tr("推荐写法"), tr("原因")]} />
            <tbody>
              <tr><td><code>"15"</code></td><td><code>Number(result) &gt; 10</code></td><td>{tr("字符串比较会按字典序，先转数字。")}</td></tr>
              <tr><td><code>{'{"n":15}'}</code></td><td><code>JSON.parse(result).n &gt; 10</code></td><td>{tr("先解析再取字段。")}</td></tr>
              <tr><td><code>{tr("\"AI 又更新了\"")}</code></td><td><code>result.includes("AI")</code></td><td>{tr("文本判断直接用字符串方法。")}</td></tr>
              <tr><td><code>{'{"code":0}'}</code></td><td><code>JSON.parse(result).code === 0</code></td><td>{tr("取精确值比较。")}</td></tr>
            </tbody>
          </table>
          <Note title={tr("结果从哪来")}>
            {tr("代码节点 = stdout；子智能体节点 = 子智能体最终回答；输出节点 = 模板渲染后的文本；循环/分流节点 = 各自的判定值或收集值。")}</Note>
        </section>

        {/* ---------- 9 定时/监听板 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("9. 定时任务与监听板")}</h2>
          <h3>{tr("9.1 定时任务板")}</h3>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("操作"), tr("说明")]} />
            <tbody>
              <tr><td>{tr("立即运行")}</td><td>{tr("用已保存的快照当场跑一次（不改锚点）。")}</td></tr>
              <tr><td>{tr("结束（clear）")}</td><td>{tr("停止触发但保留记录与历史，之后可以「恢复」。")}</td></tr>
              <tr><td>{tr("恢复（resume）")}</td><td>{tr("从下一个触发点重新开始，不补跑停机期间欠的次数。")}</td></tr>
              <tr><td>{tr("删除")}</td><td>{tr("移除任务记录；已经产生的运行文件仍留在")} <code>runs/</code> {tr("里。")}</td></tr>
            </tbody>
          </table>
          <p>
            {tr("列表会显示下次触发、上次触发、状态（active / ended）与最近一次运行结果。任务下面只列")}<b>{tr("属于这个任务")}</b>{tr("的运行 （带")} <code>scheduleId</code>{tr("）；手动 ▶ 运行的记录不挂在任务下。")}</p>

          <h3>{tr("9.2 监听板")}</h3>
          <p>
            {tr("启动 / 停止 / 重启 / 删除监听进程，查看最近日志与事件，清空某个监听节点的运行记录；停止会记住")} <code>enabled</code>{tr("， 宿主重启后会尝试恢复（启动失败则自动置为停止并留下错误信息）。")}</p>
          <Warn>
            {tr("定时与监听都依赖")}<b>{tr("宿主进程存活")}</b>{tr("：DSH 关闭后不会再触发（重启时会补一次错过的定时）。修改工作流后， 要重新「保存定时」才会更新快照；监听节点则要停止后重新启动才会加载新代码。")}</Warn>
        </section>

        {/* ---------- 10 运行历史 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("10. 运行历史")}</h2>
          <p>
            {tr("每次运行（手动 / 定时 / 监听）都会在")} <code>runs/</code> {tr("留一份记录：每个节点的状态、输出、耗时、是否有重试， 以及整次运行的最终输出。定时任务与监听面板里可以打开属于它们的运行并")}<b>{tr("回放")}</b>{tr("：画布显示那一次的节点结果， 顶部出现「返回编辑」。")}</p>
          <Note title={tr("手动运行的记录")}>
            {tr("画布只保留「最近一次」的节点结果；手动运行结束也会落一份运行记录，但它不挂在任何定时任务下， 所以任务历史里不会出现——需要时直接看")} <code>runs/</code> {tr("下的文件。")}</Note>
        </section>

        {/* ---------- 11 排障 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("11. 排查")}</h2>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("入口"), tr("能看出什么")]} />
            <tbody>
              <tr><td><code>GET /dsh-workflow/health</code></td><td>{tr("路由清单、脚本运行时、模型、工作区、运行会话，以及一次真实 JS 自检。")}</td></tr>
              <tr><td><code>requests.json</code></td><td>{tr("最近的路由判定：")}<code>gate</code> / <code>verdict</code> {tr("/ origin / host。403 先看这里。")}</td></tr>
              <tr><td><code>runs/&lt;runId&gt;.json</code></td><td>{tr("逐节点状态与报错，比画布上的提示更全。")}</td></tr>
              <tr><td><code>listeners.json</code></td><td>{tr("监听进程的 pid、状态、最近事件、丢弃计数。")}</td></tr>
            </tbody>
          </table>
          <table className="wf-helpdoc__table">
            <THead cols={[tr("症状"), tr("常见原因")]} />
            <tbody>
              <tr><td>{tr("代码节点报「找不到 Python」")}</td><td>{tr("宿主 PATH 里没有 python / python3 / py。")}</td></tr>
              <tr><td>{tr("Agent 节点报服务不可用")}</td><td>{tr("宿主没有")} <code>agents</code> / <code>subagents</code> {tr("服务，或没有可用工作区。")}</td></tr>
              <tr><td>{tr("定时到点没跑")}</td><td>{tr("宿主没启动、任务被「结束」、快照不存在，或上一次还在跑。")}</td></tr>
              <tr><td>{tr("改了代码但定时还是旧行为")}</td><td>{tr("定时保存的是快照，需要重新保存定时任务。")}</td></tr>
              <tr><td>{tr("监听启动失败")}</td><td>{tr("工作流没保存、监听代码为空、Python 起不来，看面板里的日志。")}</td></tr>
            </tbody>
          </table>
        </section>

        {/* ---------- 12 给 AI 的生成规则 ---------- */}
        <section className="wf-helpdoc__section">
          <h2>{tr("12. 给 AI：生成规则与示例")}</h2>
          <Note title={tr("按这个顺序检查")}>
            ① <code>type</code> {tr("全是")} <code>"workflow"</code>{tr("；② 节点 id 唯一、连线引用存在；③ 分支/循环的 handle 用精确字符串； ④")} <code>style</code> {tr("尺寸与节点类型一致；⑤ Python 是唯一语言；⑥ Agent 节点要预留执行工作区； ⑦ 定时任务提醒用户「保存后重新保存定时」；⑧ note 不连线。")}</Note>
          <p>
            {tr("下面是一份可直接导入的完整示例：每天 08:30 抓 AI HOT 精选，交给 Agent 整理成中文简报，再输出。 AI HOT 接口匿名只读，请遵守其使用规则（个人非商业自用没问题，对外产品需先获得授权）。")}</p>
          <h3>{tr("第 1 步：代码节点里的 Python（阅读用）")}</h3>
          <Code>{`import json, urllib.request

req = urllib.request.Request(
    'https://aihot.news/api/v1/items?mode=selected&window=7d&limit=10',
    headers={'User-Agent': 'aihot-api/2.0.0'},
)
with urllib.request.urlopen(req, timeout=20) as r:
    data = json.load(r)

for it in (data.get('items') or [])[:8]:
    print('- ' + it.get('title', '') + '：' + it.get('summary', ''))`}</Code>
          <h3>{tr("第 2 步：完整工作流 JSON（可直接导入）")}</h3>
          <Code>{tr("{\n  \"version\": 1,\n  \"name\": \"定时 AI 热点简报\",\n  \"nodes\": [\n    { \"id\": \"s1\", \"type\": \"workflow\", \"position\": { \"x\": 20, \"y\": 200 },\n      \"data\": { \"kind\": \"schedule\", \"label\": \"每日 08:30\", \"cron\": \"0 30 8 * * *\", \"text\": \"抓取今日 AI 热点并总结\" },\n      \"style\": { \"width\": 124, \"height\": 124 } },\n    { \"id\": \"c1\", \"type\": \"workflow\", \"position\": { \"x\": 230, \"y\": 200 },\n      \"data\": { \"kind\": \"code\", \"label\": \"拉取热点\", \"language\": \"python\", \"timeout\": \"30\",\n        \"code\": \"import json, urllib.request\\nreq = urllib.request.Request('https://aihot.news/api/v1/items?mode=selected&window=7d&limit=10', headers={'User-Agent': 'aihot-api/2.0.0'})\\nwith urllib.request.urlopen(req, timeout=20) as r:\\n    data = json.load(r)\\nfor it in (data.get('items') or [])[:8]:\\n    print('- ' + it.get('title', '') + '：' + it.get('summary', ''))\" },\n      \"style\": { \"width\": 124, \"height\": 124 } },\n    { \"id\": \"a1\", \"type\": \"workflow\", \"position\": { \"x\": 450, \"y\": 200 },\n      \"data\": { \"kind\": \"agent\", \"label\": \"整理简报\", \"prompt\": \"把下面的 AI 热点整理成简洁中文简报，按重要度排序，每条只留标题和一句摘要。\", \"timeout\": \"120\" },\n      \"style\": { \"width\": 212, \"height\": 128 } },\n    { \"id\": \"o1\", \"type\": \"workflow\", \"position\": { \"x\": 730, \"y\": 200 },\n      \"data\": { \"kind\": \"output\", \"label\": \"简报\", \"template\": \"{{result}}\" },\n      \"style\": { \"width\": 124, \"height\": 124 } }\n  ],\n  \"edges\": [\n    { \"id\": \"e1\", \"source\": \"s1\", \"target\": \"c1\" },\n    { \"id\": \"e2\", \"source\": \"c1\", \"target\": \"a1\" },\n    { \"id\": \"e3\", \"source\": \"a1\", \"target\": \"o1\" }\n  ]\n}")}</Code>
          <Note title={tr("导入与运行")}>
            {tr("顶栏「导入」选这个 JSON → 选好执行工作区 → ▶ 运行。定时节点需要再打开「定时/监听」保存一次，才会按点触发。 想换成别的数据源，只改代码节点即可；Agent 节点负责总结，不负责取数。")}</Note>
          <Warn>
            {tr("示例里的 UA 只是礼貌标识，不是鉴权；请不要把别人的旧 UA、旧域名（如已经废弃的接口地址）抄进新工作流。 接口返回结构以对方文档为准，取字段时用")} <code>.get()</code> {tr("兜底，避免某天字段变动直接抛异常。")}</Warn>
        </section>
      </div>
    </div>,
    overlayHost(),
  )
}
