import { Alert, Button, Space, Tag, Typography } from 'antd'
import { CopyOutlined } from '@ant-design/icons'
import type { Analysis, DecodedChar, DictEntry, Stage } from '../core/types'
import { CipherView, type Highlight } from './CipherView'
import { CharDetail, CharTable } from './CharTable'
import { DictGrid, StageList } from './StageList'
import { copyToClipboard } from './Inputs'

const { Text } = Typography

export function AnalysisView({
  analysis,
  highlight,
  activeStageId,
  onStage,
  activeDictKey,
  onDict,
  activeCharIndex,
  onChar,
  activeChar,
}: {
  analysis: Analysis
  highlight: Highlight | null
  activeStageId: string | null
  onStage: (stage: Stage | null) => void
  activeDictKey: string | null
  onDict: (entry: DictEntry | null) => void
  activeCharIndex: number | null
  onChar: (index: number | null) => void
  activeChar: DecodedChar | null
}) {
  const chars = analysis.payload?.chars.length ?? 0

  return (
    <>
      {analysis.error ? (
        <Alert
          type={analysis.ok ? 'warning' : 'error'}
          showIcon
          title={analysis.ok ? '结构里有未识别的部分' : '无法解析这段输入'}
          description={analysis.error}
          style={{ marginTop: 16, marginBottom: 12 }}
        />
      ) : null}
      {analysis.warnings.map((warning) => (
        <Alert key={warning} type="warning" showIcon title={warning} style={{ marginBottom: 10 }} />
      ))}

      {analysis.ok ? (
        <Alert
          type="success"
          showIcon
          style={{ marginTop: 16, marginBottom: 4 }}
          title={`还原成功：${analysis.source.length} 个字符的源码（语法${
            analysis.sourceParses ? '合法' : '不合法'
          }）`}
          description="密文没有被执行——分析器把字典与 payload 当成算术/字符串表达式静态求值，再把 payload 当成字符串字面量解析。"
        />
      ) : null}

      {analysis.stages.length ? (
        <div className="section">
          <h3 className="section-title">
            <span className="dot" />
            密文与阶段定位
            <span className="panel-hint">点下方阶段或字典格子，这里高亮对应原文</span>
          </h3>
          <CipherView text={analysis.input} highlight={highlight} maxLength={6000} />
        </div>
      ) : null}

      <div className="section">
        <div className="stats">
          <div className="stat">
            <div className="stat-value">{analysis.length}</div>
            <div className="stat-label">密文字符</div>
          </div>
          <div className="stat">
            <div className="stat-value">{analysis.gv}</div>
            <div className="stat-label">全局变量名</div>
          </div>
          <div className="stat">
            <div className="stat-value">{analysis.dict.length}</div>
            <div className="stat-label">字典项</div>
          </div>
          <div className="stat">
            <div className="stat-value">{chars}</div>
            <div className="stat-label">还原字符</div>
          </div>
          <div className="stat">
            <div className="stat-value">{analysis.source.length}</div>
            <div className="stat-label">源码长度</div>
          </div>
        </div>
      </div>

      {analysis.stages.length ? (
        <div className="section">
          <h3 className="section-title">
            <span className="dot" />
            逐段解剖
          </h3>
          <StageList analysis={analysis} activeId={activeStageId} onActivate={onStage} />
        </div>
      ) : null}

      {analysis.dict.length ? (
        <div className="section">
          <h3 className="section-title">
            <span className="dot" />
            16 格字典
            <span className="panel-hint">数字用自增计数器，字母从现成字符串里按下标取</span>
          </h3>
          <DictGrid dict={analysis.dict} activeKey={activeDictKey} onPick={onDict} />
          <div className="legend">
            <span>
              <i className="cur" />
              当前选中的阶段
            </span>
            <span>
              <i className="amber" />
              字典项
            </span>
            <span>
              <i className="good" />
              payload
            </span>
          </div>
        </div>
      ) : null}

      {analysis.payload ? (
        <div className="section">
          <h3 className="section-title">
            <span className="dot" />
            逐字符还原
            <span className="panel-hint">共 {analysis.payload.chars.length} 个字符</span>
          </h3>
          <div className="two-col">
            <CharTable payload={analysis.payload} activeIndex={activeCharIndex} onPick={onChar} />
            <CharDetail char={activeChar} />
          </div>
          <div style={{ marginTop: 12 }}>
            <Text className="dim" style={{ fontSize: 12 }}>
              内层函数体（第一次 Function 求值得到的字符串）
            </Text>
            <CipherView text={analysis.payload.innerBody} maxLength={800} />
          </div>
        </div>
      ) : null}

      {analysis.source ? (
        <div className="section">
          <h3 className="section-title">
            <span className="dot" />
            还原出的源码
            {analysis.sourceParses ? <Tag color="green">合法 JS</Tag> : <Tag color="orange">不是合法 JS</Tag>}
          </h3>
          <CipherView text={analysis.source} className="wrap" maxLength={8000} />
          <Space style={{ marginTop: 10 }} wrap>
            <Button size="small" icon={<CopyOutlined />} onClick={() => copyToClipboard(analysis.source)}>
              复制源码
            </Button>
            <Text className="dim" style={{ fontSize: 12 }}>
              只展示，不执行。
            </Text>
          </Space>
        </div>
      ) : null}
    </>
  )
}
