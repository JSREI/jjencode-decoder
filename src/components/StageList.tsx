import { Space, Tag, Typography } from 'antd'
import type { Analysis, DictEntry, Stage } from '../core/types'

const { Text } = Typography

export function StageList({
  analysis,
  activeId,
  onActivate,
}: {
  analysis: Analysis
  activeId: string | null
  onActivate: (stage: Stage | null, dict: DictEntry | null) => void
}) {
  if (!analysis.stages.length) {
    return <div className="section-title">还没有可展示的阶段</div>
  }

  return (
    <div className="stages">
      {analysis.stages.map((stage, index) => {
        const expanded = stage.id === activeId
        return (
          <div
            key={stage.id}
            className={`stage ${expanded ? 'expanded' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => onActivate(expanded ? null : stage, null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onActivate(expanded ? null : stage, null)
              }
            }}
          >
            <div className="stage-head">
              <span className="stage-index">{index + 1}</span>
              <span className="stage-title">{stage.title}</span>
              <span className="stage-result">{stage.result}</span>
            </div>
            {expanded ? (
              <div className="stage-body">
                <div className="stage-code">{stage.code}</div>
                {stage.terms && stage.terms.length > 1 ? (
                  <table className="terms">
                    <thead>
                      <tr>
                        <th>片段</th>
                        <th>求值</th>
                        <th>副作用</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stage.terms.map((term, i) => (
                        <tr key={i}>
                          <td>{term.raw}</td>
                          <td>{term.value || '—'}</td>
                          <td>{term.effect ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {stage.note ? <div className="stage-note">{stage.note}</div> : null}
                <Space size={4} wrap>
                  <Tag color="default">密文字符 {stage.end - stage.start}</Tag>
                  <Tag color="cyan">阶段 {index + 1}/{analysis.stages.length}</Tag>
                </Space>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

export function DictGrid({
  dict,
  activeKey,
  onPick,
}: {
  dict: DictEntry[]
  activeKey: string | null
  onPick: (entry: DictEntry) => void
}) {
  return (
    <div className="dict-grid">
      {dict.map((entry) => (
        <button
          key={entry.key}
          type="button"
          className={`dict-cell ${entry.key === activeKey ? 'active' : ''}`}
          onClick={() => onPick(entry)}
          title={`${entry.key} = ${entry.value}`}
        >
          <div className="dict-value">{entry.label}</div>
          <div className="dict-key">{entry.key}</div>
          <div className="dict-derivation">{entry.derivation}</div>
        </button>
      ))}
    </div>
  )
}

export function EmptyHint({ text }: { text: string }) {
  return (
    <Text type="secondary" style={{ fontSize: 13 }}>
      {text}
    </Text>
  )
}
