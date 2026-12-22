import { Button, Input, Space, Tag, Typography, message } from 'antd'
import { ClearOutlined } from '@ant-design/icons'
import type { ReactNode } from 'react'

const { Text } = Typography

export function copyToClipboard(text: string): void {
  navigator.clipboard.writeText(text).then(
    () => message.success('已复制到剪贴板'),
    () => message.error('复制失败，请手动选中文本'),
  )
}

export const SAMPLE_SOURCES: { label: string; source: string }[] = [
  { label: 'alert 弹窗', source: 'alert("Hello, jjencode")' },
  { label: 'console.log', source: 'console.log("hi")' },
  { label: '变量与自增', source: 'var a = 1; a++;' },
  { label: '中文', source: 'document.title = "你好，jjencode"' },
  { label: '函数', source: 'function add(a, b) { return a + b; } add(1, 2);' },
]

/** 合法标识符检查：变量名要能直接拼进密文，不能是关键字 */
const RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in',
  'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof',
  'var', 'void', 'while', 'with', 'yield', 'let', 'static', 'await', 'arguments', 'eval', 'undefined',
])

export function isValidGv(value: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value) && !RESERVED.has(value)
}

export function DecodeInput({
  value,
  onChange,
  onSample,
}: {
  value: string
  onChange: (next: string) => void
  onSample: (sample: { label: string; source: string }) => void
}) {
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">粘贴 jjencode 密文</span>
        <span className="panel-hint">全部计算在浏览器本地完成；只解析，不执行</span>
      </div>
      <Input.TextArea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoSize={{ minRows: 5, maxRows: 14 }}
        spellCheck={false}
        placeholder={'$=~[];$={___:++$,$$$$:(![]+"")[$], …'}
        aria-label="jjencode 密文"
      />
      <Space style={{ marginTop: 12 }} wrap>
        <Text className="dim" style={{ fontSize: 12 }}>
          没有密文？加载示例：
        </Text>
        {SAMPLE_SOURCES.map((sample) => (
          <Button key={sample.label} size="small" onClick={() => onSample(sample)}>
            {sample.label}
          </Button>
        ))}
        <span style={{ flex: 1 }} />
        <Button
          size="small"
          icon={<ClearOutlined />}
          onClick={() => onChange('')}
          disabled={!value}
        >
          清空
        </Button>
      </Space>
    </div>
  )
}

export function EncodeInput({
  source,
  onSource,
  gv,
  onGv,
  onInspect,
  canInspect,
}: {
  source: string
  onSource: (value: string) => void
  gv: string
  onGv: (value: string) => void
  onInspect: () => void
  canInspect: boolean
}) {
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">输入要编码的 JS</span>
        <span className="panel-hint">编码只做字符串改写，不会执行这段代码</span>
      </div>
      <Input.TextArea
        value={source}
        onChange={(event) => onSource(event.target.value)}
        autoSize={{ minRows: 5, maxRows: 14 }}
        placeholder={'例如：alert("Hello, jjencode")'}
        spellCheck={false}
        aria-label="要编码的源码"
      />
      <Space style={{ marginTop: 12 }} wrap align="center">
        <Text className="dim" style={{ fontSize: 12 }}>
          全局变量名
        </Text>
        <Input
          size="small"
          value={gv}
          onChange={(event) => {
            const next = event.target.value.trim()
            if (isValidGv(next)) onGv(next)
          }}
          style={{ width: 140 }}
          aria-label="全局变量名"
        />
        <Text className="dim" style={{ fontSize: 12 }}>
          需是合法标识符，例如 $、_$、jj
        </Text>
        {isValidGv(gv) ? null : <Tag color="red">变量名不合法</Tag>}
        <span style={{ flex: 1 }} />
        <Button onClick={onInspect} disabled={!canInspect}>
          生成并解剖
        </Button>
      </Space>
    </div>
  )
}

export function SectionNote({ children }: { children: ReactNode }) {
  return (
    <Text className="dim" style={{ fontSize: 12 }}>
      {children}
    </Text>
  )
}
