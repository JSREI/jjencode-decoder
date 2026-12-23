import { useEffect, useMemo, useState } from 'react'
import { Tabs, Tag } from 'antd'
import { analyze } from './core/analyze'
import { DEFAULT_GV, encode } from './core/encode'
import { checkRoundTrip } from './core/roundtrip'
import type { DecodedChar, DictEntry, Stage } from './core/types'
import type { Highlight } from './components/CipherView'
import { AnalysisView } from './components/AnalysisView'
import { DecodeInput, EncodeInput, isValidGv, SAMPLE_SOURCES } from './components/Inputs'
import { EncodeResultView } from './components/EncodeResultView'
import { PrincipleTab } from './components/PrincipleTab'
import { StagePlayer, StructureRibbon } from './components/StructureRibbon'

type TabKey = 'decode' | 'encode' | 'principle'

const DEFAULT_SAMPLE = SAMPLE_SOURCES[0]

export function App() {
  const [tab, setTab] = useState<TabKey>('decode')

  const [cipherInput, setCipherInput] = useState(() => encode(DEFAULT_SAMPLE.source, DEFAULT_GV).cipher)
  const [activeStageId, setActiveStageId] = useState<string | null>(null)
  const [activeDictKey, setActiveDictKey] = useState<string | null>(null)
  const [activeCharIndex, setActiveCharIndex] = useState<number | null>(null)

  const [source, setSource] = useState(DEFAULT_SAMPLE.source)
  const [gv, setGv] = useState(DEFAULT_GV)

  const analysis = useMemo(() => analyze(cipherInput), [cipherInput])
  const encodeResult = useMemo(() => encode(source, isValidGv(gv) ? gv : DEFAULT_GV), [source, gv])
  const roundTrip = useMemo(() => checkRoundTrip(source, encodeResult.cipher), [source, encodeResult.cipher])

  const activeStage = analysis.stages.find((stage) => stage.id === activeStageId) ?? null
  const activeDict = analysis.dict.find((entry) => entry.key === activeDictKey) ?? null
  const activeChar: DecodedChar | null =
    activeCharIndex === null ? null : analysis.payload?.chars.find((char) => char.index === activeCharIndex) ?? null

  const highlight: Highlight | null = useMemo(() => {
    if (activeDict) return { start: activeDict.start, end: activeDict.end, tone: 'amber' }
    if (activeStage) return { start: activeStage.start, end: activeStage.end, tone: 'accent' }
    if (analysis.payload) return { start: analysis.payload.start, end: analysis.payload.end, tone: 'good' }
    return null
  }, [activeDict, activeStage, analysis.payload])

  // 换密文时收起所有选择
  useEffect(() => {
    setActiveStageId(null)
    setActiveDictKey(null)
    setActiveCharIndex(null)
  }, [cipherInput])

  const inspect = (sourceText: string, gvName: string) => {
    setCipherInput(encode(sourceText, isValidGv(gvName) ? gvName : DEFAULT_GV).cipher)
    setTab('decode')
  }

  const pickStage = (stageId: string | null) => {
    setActiveStageId(stageId)
    setActiveDictKey(null)
    setActiveCharIndex(null)
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            $_$
          </span>
          <div>
            <div className="brand-title">jjencode 解剖室</div>
            <div className="brand-sub">把密文拆回字符码，也能把自己的代码编码成同样的形状</div>
          </div>
        </div>
        <div className="topbar-spacer" />
        <div className="topbar-actions">
          <Tag color="cyan">TypeScript · React · Ant Design</Tag>
          <Tag color="green">纯前端 · 不上传</Tag>
          <a
            className="pill accent"
            href="https://github.com/JSREI/jjencode-decoder"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </div>
      </header>

      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as TabKey)}
        items={[
          {
            key: 'decode',
            label: '解码 / 解剖密文',
            children: (
              <>
                <DecodeInput
                  value={cipherInput}
                  onChange={setCipherInput}
                  onSample={(sample) => setCipherInput(encode(sample.source, DEFAULT_GV).cipher)}
                />
                {cipherInput.trim() ? (
                  <>
                    {analysis.stages.length ? (
                      <div className="section">
                        <StructureRibbon
                          analysis={analysis}
                          activeStageId={activeStageId}
                          onStage={pickStage}
                        />
                      </div>
                    ) : null}
                    {analysis.stages.length ? (
                      <div className="section">
                        <StagePlayer
                          analysis={analysis}
                          activeStageId={activeStageId}
                          onStage={pickStage}
                        />
                      </div>
                    ) : null}
                    <AnalysisView
                      analysis={analysis}
                      highlight={highlight}
                      activeStageId={activeStageId}
                      onStage={(stage: Stage | null) => pickStage(stage?.id ?? null)}
                      activeDictKey={activeDictKey}
                      onDict={(entry: DictEntry | null) => {
                        setActiveDictKey(entry?.key ?? null)
                        setActiveStageId(null)
                        setActiveCharIndex(null)
                      }}
                      activeCharIndex={activeCharIndex}
                      onChar={setActiveCharIndex}
                      activeChar={activeChar}
                    />
                  </>
                ) : (
                  <div className="section dim" style={{ fontSize: 13 }}>
                    把一段 jjencode 密文贴进上面，或点一个示例：示例会先被编码成密文，再送进分析器，于是能看到完整流程。
                  </div>
                )}
              </>
            ),
          },
          {
            key: 'encode',
            label: '加密 / 讲我的代码',
            children: (
              <>
                <EncodeInput
                  source={source}
                  onSource={setSource}
                  gv={gv}
                  onGv={setGv}
                  onInspect={() => inspect(source, gv)}
                  canInspect={encodeResult.cipher.length > 0}
                />
                <EncodeResultView result={encodeResult} roundTrip={roundTrip} />
              </>
            ),
          },
          {
            key: 'principle',
            label: '原理',
            children: <PrincipleTab />,
          },
        ]}
      />
    </div>
  )
}
