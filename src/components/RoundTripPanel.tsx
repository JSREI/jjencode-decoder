import { Alert, Space, Tag, Typography } from 'antd'
import { CheckCircleOutlined, CloseCircleOutlined, WarningOutlined } from '@ant-design/icons'
import type { RoundTrip } from '../core/roundtrip'
import { diffExcerpt } from '../core/roundtrip'
import { CipherView } from './CipherView'

const { Text } = Typography

/**
 * 往返校验：输入源码 → 生成密文 → 再解码回来，逐字符比对。
 * 同时报告「真实浏览器能否执行这段密文」，这是纯逻辑检查、不执行密文。
 */
export function RoundTripPanel({ source, result }: { source: string; result: RoundTrip | null }) {
  if (!result) return null

  const { same, firstDiff, syntaxError, decoded } = result
  const excerpt = firstDiff >= 0 ? diffExcerpt(source, decoded, firstDiff) : null

  return (
    <div className="roundtrip">
      <div className="roundtrip-head">
        <span className="panel-title">往返校验</span>
        <span className="panel-hint">编码 → 解码，逐字符比对；不执行密文</span>
      </div>

      <div className="roundtrip-checks">
        <div className={`check-box ${same ? 'ok' : 'bad'}`}>
          {same ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
          <div>
            <div className="check-title">{same ? '逐字符一致' : '往返有损'}</div>
            <div className="check-desc">
              {same
                ? '解码结果与输入完全相同，这段代码能无损往返。'
                : `解码结果在第 ${firstDiff} 个字符处与输入不同，说明有转义被并位或补零。`}
            </div>
          </div>
        </div>

        <div className={`check-box ${syntaxError ? 'warn' : 'ok'}`}>
          {syntaxError ? <WarningOutlined /> : <CheckCircleOutlined />}
          <div>
            <div className="check-title">{syntaxError ? '密文无法执行' : '密文可执行'}</div>
            <div className="check-desc">
              {syntaxError
                ? `真实浏览器构造内层 Function 时会报：${syntaxError}`
                : '内层 return"…" 能被 JS 解析器接受，真实浏览器里这段密文可以执行。'}
            </div>
          </div>
        </div>
      </div>

      {!same && excerpt ? (
        <div className="diff-strip mono" aria-label="差异位置">
          <span className="diff-plain">{excerpt.before}</span>
          <span className="diff-want" title="输入里的字符">
            {excerpt.want}
          </span>
          <span className="diff-arrow">→</span>
          <span className="diff-got" title="解码出的字符">
            {excerpt.got}
          </span>
          <span className="diff-plain">{excerpt.after}</span>
        </div>
      ) : null}

      {!same ? (
        <div className="roundtrip-decoded">
          <Text className="dim" style={{ fontSize: 12 }}>
            解码器还原出的源码（与上面输入的差异已标出）
          </Text>
          <CipherView text={decoded} maxLength={1500} className="wrap" />
        </div>
      ) : null}

      {result.warnings.length ? (
        <Space direction="vertical" style={{ width: '100%', marginTop: 10 }}>
          {result.warnings.map((warning) => (
            <Alert key={warning} type="warning" showIcon title={warning} />
          ))}
        </Space>
      ) : null}

      {same && !syntaxError ? (
        <div style={{ marginTop: 8 }}>
          <Tag color="green">无损</Tag>
          <Tag color="green">可执行</Tag>
          <Text className="dim" style={{ fontSize: 12 }}>
            这段源码经过参考编码器往返后没有损失。
          </Text>
        </div>
      ) : null}
    </div>
  )
}
