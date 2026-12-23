import { useEffect, useMemo, useState } from 'react'
import { Button, Segmented, Space, Tag } from 'antd'
import { LeftOutlined, PauseCircleOutlined, PlayCircleOutlined, RightOutlined } from '@ant-design/icons'
import type { Analysis, StageKind } from '../core/types'

const KIND_TONE: Record<StageKind, string> = {
  init: 'tone-init',
  dict: 'tone-dict',
  constructor: 'tone-constructor',
  return: 'tone-return',
  function: 'tone-function',
  payload: 'tone-payload',
  execute: 'tone-execute',
}

const KIND_LABEL: Record<StageKind, string> = {
  init: '起步',
  dict: '字典',
  constructor: 'constructor',
  return: 'return',
  function: 'Function',
  payload: 'payload',
  execute: '执行',
}

/** execute 覆盖整条链，不参与结构带的分段 */
const RIBBON_KINDS: StageKind[] = ['init', 'dict', 'constructor', 'return', 'function', 'payload']

interface Segment {
  kind: StageKind
  start: number
  end: number
  stageId: string
}

export function StructureRibbon({
  analysis,
  activeStageId,
  onStage,
}: {
  analysis: Analysis
  activeStageId: string | null
  onStage: (stageId: string | null) => void
}) {
  const [view, setView] = useState<'byte' | 'code'>('byte')

  const segments = useMemo(() => {
    const out: Segment[] = []
    for (const stage of analysis.stages) {
      if (stage.kind === 'execute') continue
      if (!RIBBON_KINDS.includes(stage.kind)) continue
      out.push({ kind: stage.kind, start: stage.start, end: stage.end, stageId: stage.id })
    }
    return out.sort((a, b) => a.start - b.start)
  }, [analysis.stages])

  if (!segments.length) return null

  const total = Math.max(analysis.length, 1)
  const covered = segments.reduce((sum, s) => sum + (s.end - s.start), 0)
  const uncovered = Math.max(0, total - covered)

  return (
    <div className="ribbon-wrap">
      <div className="ribbon-head">
        <span className="panel-title">整条密文的结构</span>
        <span className="panel-hint">每一段是密文里的一段字节，点一下跳到对应阶段</span>
        <span style={{ flex: 1 }} />
        <Segmented
          size="small"
          value={view}
          onChange={(value) => setView(value as 'byte' | 'code')}
          options={[
            { label: '按字节', value: 'byte' },
            { label: '按语句', value: 'code' },
          ]}
        />
      </div>

      {view === 'byte' ? (
        <>
          <div className="ribbon" role="list">
            {segments.map((seg) => (
              <button
                key={seg.stageId}
                type="button"
                role="listitem"
                className={`ribbon-seg ${seg.stageId === activeStageId ? 'active' : ''}`}
                style={{ flex: `${seg.end - seg.start} 0 72px` }}
                title={`${KIND_LABEL[seg.kind]}：字符 ${seg.start}–${seg.end}（${seg.end - seg.start} 个）`}
                onClick={() => onStage(seg.stageId === activeStageId ? null : seg.stageId)}
              >
                <span className={`ribbon-fill ${KIND_TONE[seg.kind]}`} />
                <span className="ribbon-label">{KIND_LABEL[seg.kind]}</span>
                <span className="ribbon-size">{seg.end - seg.start}</span>
              </button>
            ))}
            {uncovered > 0 ? (
              <div
                className="ribbon-seg ribbon-gap"
                style={{ flex: `${uncovered} 0 72px` }}
                title={`未被任何阶段覆盖的 ${uncovered} 个字符（运算符、分号、引号等连接物）`}
              >
                <span className="ribbon-label">连接物</span>
              </div>
            ) : null}
          </div>
          <div className="legend">
            {RIBBON_KINDS.map((kind) => (
              <span key={kind}>
                <i className={KIND_TONE[kind]} />
                {KIND_LABEL[kind]}
              </span>
            ))}
          </div>
        </>
      ) : (
        <div className="ribbon-codes">
          {segments.map((seg) => {
            const stage = analysis.stages.find((s) => s.id === seg.stageId)
            if (!stage) return null
            return (
              <button
                key={seg.stageId}
                type="button"
                className={`ribbon-code ${seg.stageId === activeStageId ? 'active' : ''}`}
                onClick={() => onStage(seg.stageId === activeStageId ? null : seg.stageId)}
              >
                <span className={`pill ${KIND_TONE[seg.kind]}`}>{KIND_LABEL[seg.kind]}</span>
                <span className="mono ribbon-code-text">{stage.code}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * 分步播放：把 7 个阶段排成一条时间线，逐步累加“到这一步为止，$ 变成了什么”。
 * 自动播放时每 1.8 秒前进一步，走到最后停住。
 */
export function StagePlayer({
  analysis,
  activeStageId,
  onStage,
}: {
  analysis: Analysis
  activeStageId: string | null
  onStage: (stageId: string | null) => void
}) {
  const stages = analysis.stages
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)

  const index = Math.min(cursor, Math.max(0, stages.length - 1))
  const current = stages[index]

  useEffect(() => {
    if (!playing || stages.length < 2) return
    if (index >= stages.length - 1) {
      setPlaying(false)
      return
    }
    const timer = setTimeout(() => {
      setCursor((c) => Math.min(stages.length - 1, c + 1))
    }, 1800)
    return () => clearTimeout(timer)
  }, [playing, index, stages.length])

  // 播放推进时同步高亮到当前阶段
  useEffect(() => {
    if (!playing) return
    onStage(stages[index]?.id ?? null)
  }, [index, playing, onStage, stages])

  if (!stages.length) return null

  const step = (delta: number) => {
    setPlaying(false)
    const next = Math.max(0, Math.min(stages.length - 1, index + delta))
    setCursor(next)
    onStage(stages[next]?.id ?? null)
  }

  return (
    <div className="player">
      <div className="player-head">
        <span className="panel-title">分步走一遍</span>
        <span className="panel-hint">
          第 {index + 1} / {stages.length} 步 · {current?.title}
        </span>
        <span style={{ flex: 1 }} />
        <Space size={6}>
          <Button
            size="small"
            icon={playing ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
            onClick={() => setPlaying((p) => !p)}
            disabled={stages.length < 2}
          >
            {playing ? '暂停' : '自动播放'}
          </Button>
          <Button size="small" icon={<LeftOutlined />} onClick={() => step(-1)} disabled={index === 0}>
            上一步
          </Button>
          <Button size="small" icon={<RightOutlined />} onClick={() => step(1)} disabled={index === stages.length - 1}>
            下一步
          </Button>
        </Space>
      </div>

      <div className="player-track">
        {stages.map((stage, i) => (
          <button
            key={stage.id}
            type="button"
            className={`player-node ${i <= index ? 'done' : ''} ${i === index ? 'current' : ''} ${
              stage.id === activeStageId ? 'linked' : ''
            }`}
            onClick={() => {
              setPlaying(false)
              setCursor(i)
              onStage(stage.id)
            }}
            title={stage.title}
          >
            <span className="player-dot">{i + 1}</span>
            <span className="player-name">{KIND_LABEL[stage.kind]}</span>
          </button>
        ))}
      </div>

      {current ? (
        <div className="player-body">
          <div className="player-code mono">{current.code}</div>
          <Space wrap size={6}>
            <Tag color="cyan">{current.result}</Tag>
            <Tag>{KIND_LABEL[current.kind]}</Tag>
          </Space>
          {current.note ? <div className="stage-note">{current.note}</div> : null}
          {current.terms && current.terms.length > 1 ? (
            <table className="terms">
              <thead>
                <tr>
                  <th>片段</th>
                  <th>求值</th>
                  <th>副作用</th>
                </tr>
              </thead>
              <tbody>
                {current.terms.map((term, i) => (
                  <tr key={i}>
                    <td>{term.raw}</td>
                    <td>{term.value || '—'}</td>
                    <td>{term.effect ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
