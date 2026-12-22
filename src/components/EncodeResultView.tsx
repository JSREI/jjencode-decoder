import { Alert, Button, Space, Table, Tag, Typography } from 'antd'
import { CopyOutlined } from '@ant-design/icons'
import type { EncodedChar, EncodeResult } from '../core/types'
import { CipherView } from './CipherView'
import { copyToClipboard } from './Inputs'

const { Text } = Typography

const BRANCH_LABEL: Record<EncodedChar['branch'], string> = {
  'literal-quote': '引号 / 反斜杠',
  'literal-punct': '标点原样',
  dictionary: '查字典',
  'keyword-l': 'l 特例',
  'keyword-o': 'o 复用',
  'keyword-t': 't 复用',
  'keyword-u': 'u 复用',
  octal: '八进制',
  hex: '\\u 转义',
}

/** 只编译不执行：用 Function 构造器检查密文语法 */
export function checkCipherSyntax(cipher: string): boolean {
  try {
    // eslint-disable-next-line no-new-func
    new Function(cipher)
    return true
  } catch {
    return false
  }
}

export function EncodeResultView({ result }: { result: EncodeResult }) {
  const syntaxOk = result.cipher ? checkCipherSyntax(result.cipher) : false

  return (
    <>
      {result.warnings.map((warning) => (
        <Alert key={warning} type="warning" showIcon title={warning} style={{ marginBottom: 10 }} />
      ))}

      <div className="section" style={{ marginTop: 16 }}>
        <h3 className="section-title">
          <span className="dot" />
          生成的密文
          <Tag color="cyan">{result.cipher.length} 字符</Tag>
          {syntaxOk ? <Tag color="green">语法合法</Tag> : <Tag color="red">语法不合法</Tag>}
        </h3>
        <CipherView text={result.cipher} maxLength={8000} empty="（还没有生成密文）" />
        <Space style={{ marginTop: 10 }} wrap>
          <Button
            size="small"
            icon={<CopyOutlined />}
            disabled={!result.cipher}
            onClick={() => copyToClipboard(result.cipher)}
          >
            复制密文
          </Button>
          <Text className="dim" style={{ fontSize: 12 }}>
            密文可以直接粘到浏览器控制台执行——所以不要执行来路不明的 jjencode 密文。
          </Text>
        </Space>
      </div>

      <div className="section">
        <h3 className="section-title">
          <span className="dot" />
          每个字符怎么被编码
          <span className="panel-hint">共 {result.chars.length} 个字符</span>
        </h3>
        <EncodeCharTable chars={result.chars} />
      </div>
    </>
  )
}

function EncodeCharTable({ chars }: { chars: EncodedChar[] }) {
  const rows = chars.map((char) => ({
    key: char.index,
    index: char.index,
    display: char.char === ' ' ? '␠' : char.char,
    code: char.code,
    branch: BRANCH_LABEL[char.branch],
    raw: char.raw,
    note: char.note,
    lossy: char.lossy,
  }))

  return (
    <Table
      size="small"
      pagination={false}
      scroll={{ y: 340 }}
      dataSource={rows}
      rowKey="key"
      columns={[
        { title: '#', dataIndex: 'index', width: 46 },
        { title: '字符', dataIndex: 'display', width: 56 },
        { title: '码', dataIndex: 'code', width: 62 },
        {
          title: '分支',
          dataIndex: 'branch',
          width: 110,
          render: (value: string) => <Tag color="cyan">{value}</Tag>,
        },
        {
          title: 'payload 片段',
          dataIndex: 'raw',
          ellipsis: true,
          render: (value: string, record) => (
            <span className="mono">
              {value}
              {record.lossy ? (
                <Tag color="orange" style={{ marginLeft: 8 }}>
                  会出错
                </Tag>
              ) : null}
            </span>
          ),
        },
        {
          title: '说明',
          dataIndex: 'note',
          ellipsis: true,
          render: (value: string) => (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {value}
            </Text>
          ),
        },
      ]}
    />
  )
}
