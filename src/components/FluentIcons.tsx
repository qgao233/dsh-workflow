/**
 * Inline Fluent-style system icons (rounded linear glyphs, 20px grid).
 * Icons inherit `currentColor` so theme tokens drive every colour.
 *
 * @module components/FluentIcons
 */
import type { SVGProps } from 'react'
import type { WorkflowNodeType } from '../model.js'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 20, children, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  )
}

export function IconWorkflows(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="2.5" width="6" height="6" rx="1.5" />
      <rect x="11.5" y="2.5" width="6" height="6" rx="1.5" />
      <rect x="2.5" y="11.5" width="6" height="6" rx="1.5" />
      <rect x="11.5" y="11.5" width="6" height="6" rx="1.5" />
    </Svg>
  )
}

export function IconInstances(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10" cy="10" r="7" />
      <path d="M8.3 7.2l4.2 2.8-4.2 2.8z" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function IconAutomation(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10" cy="10.5" r="6.5" />
      <path d="M10 6.8v3.9l2.5 1.5" />
      <path d="M7.2 2.8h5.6" />
    </Svg>
  )
}

export function IconRuns(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.2 4.6h13.6M3.2 9.6h7.2M3.2 14.6h5.2" />
      <circle cx="13.8" cy="13.4" r="3.4" />
      <path d="M13.8 11.8v1.8l1.2.8" />
    </Svg>
  )
}

export function IconSettings(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10" cy="10" r="2.4" />
      <path d="M10 2.8v2M10 15.2v2M2.8 10h2M15.2 10h2M4.9 4.9l1.4 1.4M13.7 13.7l1.4 1.4M15.1 4.9l-1.4 1.4M6.3 13.7l-1.4 1.4" />
    </Svg>
  )
}

export function IconHelp(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10" cy="10" r="7" />
      <path d="M7.9 7.7a2.2 2.2 0 1 1 3.1 2c-.7.4-1 .8-1 1.6" />
      <circle cx="10" cy="14" r="0.8" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function IconChevronLeft(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12.2 4.8L7 10l5.2 5.2" />
    </Svg>
  )
}

export function IconChevronRight(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M7.8 4.8L13 10l-5.2 5.2" />
    </Svg>
  )
}

export function IconChevronDown(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.8 7.5L10 12.7l5.2-5.2" />
    </Svg>
  )
}

export function IconAdd(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="14" height="14" rx="3.2" />
      <path d="M10 6.8v6.4M6.8 10h6.4" />
    </Svg>
  )
}

export function IconFolderOpen(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.8 6.4a1.6 1.6 0 0 1 1.6-1.6h3.2l1.5 1.8h6.5a1.6 1.6 0 0 1 1.6 1.6v.6" />
      <path d="M3.1 8.8h14.1l-1.4 6.1a1.6 1.6 0 0 1-1.5 1.2H4.5a1.6 1.6 0 0 1-1.6-1.5z" />
    </Svg>
  )
}

export function IconDismiss(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 5l10 10M15 5L5 15" />
    </Svg>
  )
}

/** Rounded glyph per workflow node kind (used by canvas cards + palette). */
export function NodeGlyph({ kind, ...rest }: IconProps & { kind: WorkflowNodeType }) {
  switch (kind) {
    case 'trigger':
      return (
        <Svg {...rest}>
          <circle cx="10" cy="10" r="7" />
          <path d="M8.3 7.2l4.2 2.8-4.2 2.8z" fill="currentColor" stroke="none" />
        </Svg>
      )
    case 'schedule':
      return (
        <Svg {...rest}>
          <circle cx="10" cy="10.5" r="6.4" />
          <path d="M10 6.8v3.9l2.4 1.4M7.2 3h5.6" />
        </Svg>
      )
    case 'listen':
      return (
        <Svg {...rest}>
          <circle cx="10" cy="10" r="1.7" fill="currentColor" stroke="none" />
          <path d="M6.7 6.7a4.7 4.7 0 0 0 0 6.6M13.3 6.7a4.7 4.7 0 0 1 0 6.6M4.4 4.4a8 8 0 0 0 0 11.2M15.6 4.4a8 8 0 0 1 0 11.2" />
        </Svg>
      )
    case 'agent':
      return (
        <Svg {...rest}>
          <path d="M10 3.2l1.5 3.8 3.8 1.5-3.8 1.5L10 13.8l-1.5-3.8L4.7 8.5l3.8-1.5z" />
          <path d="M15.2 13.2l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z" />
        </Svg>
      )
    case 'code':
      return (
        <Svg {...rest}>
          <path d="M7 5.8L3.2 10 7 14.2M13 5.8L16.8 10 13 14.2M11.2 4.6l-2.4 10.8" />
        </Svg>
      )
    case 'output':
      return (
        <Svg {...rest}>
          <circle cx="10" cy="10" r="7" />
          <path d="M6.6 10.2l2.3 2.3 4.5-4.8" />
        </Svg>
      )
    case 'if':
      return (
        <Svg {...rest}>
          <path d="M10 3.2l5.8 6.8L10 16.8 4.2 10z" />
        </Svg>
      )
    case 'switch':
      return (
        <Svg {...rest}>
          <path d="M3 10h4.2l2.4-4.2h7.4M7.2 10l2.4 4.2h7.4M14.6 3.4l2.4 2.4-2.4 2.4M14.6 11.8l2.4 2.4-2.4 2.4" />
        </Svg>
      )
    case 'loop':
      return (
        <Svg {...rest}>
          <path d="M4.6 9.2A5.6 5.6 0 0 1 15 7.2M15.4 10.8A5.6 5.6 0 0 1 5 12.8" />
          <path d="M15.4 4.4v3.2h-3.2M4.6 15.6v-3.2h3.2" />
        </Svg>
      )
    case 'while':
      return (
        <Svg {...rest}>
          <path d="M15.4 5.6V9h-3.4M4.6 14.4V11h3.4" />
          <path d="M5.2 8.6A5.4 5.4 0 0 1 15 7M14.8 11.4A5.4 5.4 0 0 1 5 13" />
        </Svg>
      )
    case 'note':
      return (
        <Svg {...rest}>
          <path d="M4.2 4.2h8.4l3.2 3.2v8.4H4.2z" />
          <path d="M12.4 4.2V7.6h3.4M7 10h6M7 12.8h4.2" />
        </Svg>
      )
  }
}
