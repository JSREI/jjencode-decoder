import { useMemo } from 'react'
import { Tooltip } from 'antd'
import type { EncodedChar, EncodeResult } from '../core/types'

const BRANCH_LABEL: Record<EncodedChar['branch'], string> = {
  'literal-quote': '引号/反斜杠',
  'literal-punct': '标点',
  dictionary: '查字典',
  'keyword-l': 'l',
  'keyword-o': 'o',
  'keyword-t': 't',
  'keyword-u': 'u',
  octal: '八进制',
  hex: '\\u 转义',
}

const BRANCH_TONE: Record<EncodedChar['branch'], string> = {
  'literal-quote': 'b-quote',
  'literal-punct': 'b-punct',
  dictionary: 'b-dict',
  'keyword-l': 'b-keyword',
  'keyword-o': 'b-keyword',
  'keyword-t': 'b-keyword',
  'keyword-u': 'b-keyword',
  octal: 'b-octal',
  hex: 'b-hex',
}

/**
 * 字符分布带：把源码每个字符按编码分支上色，一眼看出哪段走了哪条分支。
 * 与下面的大表是同一份数据，但看密度更直观。
 */
export function CharDistribution({ chars }: { chars: EncodedChar[] }) {
  const stats = useMemo(() => {
    const byBranch = new Map<EncodedChar['branch'], { count: number; chars: string[] }>()
    for (const c of chars) {
      const entry = byBranch.get(c.branch) ?? { count: 0, chars: [] }
      entry.count += 1
      if (entry.chars.length < 12 && !entry.chars.includes(c.char)) entry.chars.push(c.char)
      byBranch.set(c.branch, entry)
    }
    return [...byBranch.entries()].sort((a, b) => b[1].count - a[1].count)
  }, [chars])

  if (!chars.length) return null

  const total = chars.length

  return (
    <div className="distribution">
      <div className="distribution-strip">
        {chars.map((c) => (
          <Tooltip
            key={c.index}
            title={`${c.char === ' ' ? '␠' : c.char} · ${BRANCH_LABEL[c.branch]}${c.lossy ? ' · 会出错' : ''}`}
          >
            <span className={`dist-cell ${BRANCH_TONE[c.branch]} ${c.lossy ? 'lossy' : ''}`}>
              {c.char === ' ' ? '␠' : c.char}
            </span>
          </Tooltip>
        ))}
      </div>

      <div className="distribution-stats">
        {stats.map(([branch, entry]) => (
          <span key={branch} className="dist-stat">
            <i className={BRANCH_TONE[branch]} />
            {BRANCH_LABEL[branch]}
            <b>{entry.count}</b>
            <span className="dim">({Math.round((entry.count / total) * 100)}%)</span>
          </span>
        ))}
      </div>
    </div>
  )
}

/** 编码摘要：字符数、密文字节、膨胀比 */
export function EncodeSummary({ result }: { result: EncodeResult }) {
  const ratio = result.source.length ? result.cipher.length / result.source.length : 0
  return (
    <div className="stats">
      <div className="stat">
        <div className="stat-value">{result.source.length}</div>
        <div className="stat-label">源码字符</div>
      </div>
      <div className="stat">
        <div className="stat-value">{result.cipher.length}</div>
        <div className="stat-label">密文字符</div>
      </div>
      <div className="stat">
        <div className="stat-value">{ratio ? ratio.toFixed(1) + '×' : '—'}</div>
        <div className="stat-label">膨胀倍数</div>
      </div>
      <div className="stat">
        <div className="stat-value">{result.chars.length}</div>
        <div className="stat-label">字符片段</div>
      </div>
      <div className="stat">
        <div className={`stat-value ${result.lossy ? 'tone-danger' : ''}`}>{result.chars.filter((c) => c.lossy).length}</div>
        <div className="stat-label">有损字符</div>
      </div>
    </div>
  )
}
