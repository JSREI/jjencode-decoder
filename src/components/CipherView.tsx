import { useMemo } from 'react'

export interface Highlight {
  start: number
  end: number
  tone?: 'accent' | 'amber' | 'good' | 'danger'
}

interface Props {
  text: string
  highlight?: Highlight | null
  /** 显示前 N 个字符（0 表示全部） */
  maxLength?: number
  empty?: string
  className?: string
}

/**
 * 展示一段原文并按 [start, end) 高亮。
 * 高亮用 <mark> 包住，避免把 react 元素插进字符串里造成切片错位。
 */
export function CipherView({ text, highlight, maxLength = 0, empty = '（空）', className }: Props) {
  const shown = maxLength > 0 && text.length > maxLength ? text.slice(0, maxLength) : text
  const truncated = shown.length < text.length

  const nodes = useMemo(() => {
    if (!text) return null
    if (!highlight || highlight.end <= highlight.start) {
      return (
        <>
          {shown}
          {truncated ? <span className="tail">…（共 {text.length} 字符）</span> : null}
        </>
      )
    }
    const start = Math.max(0, Math.min(highlight.start, shown.length))
    const end = Math.max(start, Math.min(highlight.end, shown.length))
    return (
      <>
        {shown.slice(0, start)}
        <mark className={highlight.tone ?? 'accent'}>{shown.slice(start, end)}</mark>
        {shown.slice(end)}
        {truncated ? <span className="tail">…（共 {text.length} 字符）</span> : null}
      </>
    )
  }, [text, highlight, shown, truncated])

  if (!text) return <div className="codebox-empty">{empty}</div>

  return <div className={`codebox ${className ?? ''}`}>{nodes}</div>
}
