import { Table, Tag, Typography } from 'antd'
import type { DecodedChar, PayloadInfo } from '../core/types'

const { Text } = Typography

export function CharTable({
  payload,
  activeIndex,
  onPick,
}: {
  payload: PayloadInfo
  activeIndex: number | null
  onPick: (index: number) => void
}) {
  const rows = payload.chars.map((char) => ({
    key: char.index,
    index: char.index,
    display: char.display,
    hex: 'U+' + char.code.toString(16).toUpperCase().padStart(4, '0'),
    escape: char.escape,
    origin: char.origin,
  }))

  return (
    <Table
      size="small"
      pagination={false}
      scroll={{ y: 300 }}
      dataSource={rows}
      rowKey="key"
      onRow={(record) => ({ onClick: () => onPick(record.index) })}
      rowClassName={(record) => (record.index === activeIndex ? 'row-active' : '')}
      columns={[
        { title: '#', dataIndex: 'index', width: 46 },
        { title: '字符', dataIndex: 'display', width: 60 },
        { title: 'UTF-16', dataIndex: 'hex', width: 84 },
        {
          title: 'payload 转义',
          dataIndex: 'escape',
          ellipsis: true,
          render: (value: string) => <span className="mono">{value || '—'}</span>,
        },
        {
          title: '来源',
          dataIndex: 'origin',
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

export function CharDetail({ char }: { char: DecodedChar | null }) {
  if (!char) {
    return <div className="char-detail dim">从左侧字符表选一个字符，看它怎么从密文里长出来。</div>
  }
  return (
    <div className="char-detail">
      <div className="char-big">{char.display}</div>
      <div className="char-meta">
        <div>
          <b>UTF-16 码元</b>
          U+{char.code.toString(16).toUpperCase().padStart(4, '0')}（{char.code}）
        </div>
        <div>
          <b>payload 转义</b>
          {char.escape || '—'}
        </div>
        <div>
          <b>来源</b>
          {char.origin}
        </div>
        <div>
          <b>密文片段</b>
          <span className="mono">{char.raw || '—'}</span>
        </div>
      </div>
      {char.surrogate ? (
        <Tag color="orange" style={{ marginTop: 10 }}>
          代理项：这个字符在 UTF-16 里占两个码元
        </Tag>
      ) : null}
    </div>
  )
}
