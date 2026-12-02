import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, Check, CheckCircle2, ChevronDown, CircleAlert, Clock3, Download,
  FileJson, MoreHorizontal, PanelTopClose, Play, RadioTower, RefreshCw,
  ShieldCheck, Upload, X,
} from 'lucide-react'
import { derivePlaygroundState } from '../../playground/src/view-model'
import { SCENARIOS, runScenario, simulateScenario } from '../../../packages/browser-adapter/src/index'
import { diagnoseRun } from '../../../packages/diagnostics-core/src/index'
import { isRunReport, type BridgeEvent, type RunMode, type RunReport, type ScenarioId } from '../../../packages/protocol/src/index'

const EVENT_LABELS: Record<BridgeEvent['eventType'], string> = {
  'request.started': '请求发出', 'response.received': '回包到达', 'request.succeeded': '请求成功',
  'request.failed': '请求失败', 'request.timeout': '请求超时', 'result.discarded': '结果丢弃',
  'document.destroyed': '页面销毁', 'resource.released': '资源释放', 'ui.updated': '页面更新',
}

const EVENT_TONES: Record<BridgeEvent['eventType'], string> = {
  'request.started': 'blue', 'response.received': 'violet', 'request.succeeded': 'green',
  'request.failed': 'red', 'request.timeout': 'amber', 'result.discarded': 'red',
  'document.destroyed': 'slate', 'resource.released': 'slate', 'ui.updated': 'green',
}

const formatOffset = (ms: number) => ms === 0 ? '+0 ms' : `+${ms} ms`

function scenarioIcon(id: ScenarioId) {
  if (id === 'late-result') return PanelTopClose
  if (id === 'timeout') return Clock3
  return RefreshCw
}

export default function App() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('late-result')
  const [mode, setMode] = useState<RunMode>('fault')
  const [report, setReport] = useState<RunReport>(() => simulateScenario('late-result', 'fault'))
  const [visibleEvents, setVisibleEvents] = useState<BridgeEvent[]>(report.events)
  const [selectedSequence, setSelectedSequence] = useState(report.events.at(-1)?.sequence ?? 1)
  const [running, setRunning] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const cancelRun = useRef<(() => void) | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const selectedEvent = visibleEvents.find((event) => event.sequence === selectedSequence) ?? visibleEvents.at(-1)
  const playground = useMemo(() => derivePlaygroundState(visibleEvents), [visibleEvents])
  const selectionDirty = scenarioId !== report.run.scenarioId || mode !== report.run.mode
  const diagnosis = running
    ? { ...report.diagnosis, title: '正在采集事件…', summary: '场景运行中，诊断会在事件流完成后生成。' }
    : selectionDirty
      ? { ...report.diagnosis, status: 'healthy' as const, title: '等待运行所选场景', summary: '当前选择已变化，运行后会生成新的事件与诊断结果。' }
      : report.diagnosis

  useEffect(() => () => cancelRun.current?.(), [])

  const resetForSelection = () => {
    setVisibleEvents([])
    setSelectedSequence(0)
    setNotice(null)
  }

  const chooseScenario = (nextScenario: ScenarioId) => {
    if (nextScenario === scenarioId) return
    setScenarioId(nextScenario)
    resetForSelection()
  }

  const chooseMode = (nextMode: RunMode) => {
    if (nextMode === mode) return
    setMode(nextMode)
    resetForSelection()
  }

  const startRun = () => {
    cancelRun.current?.()
    setRunning(true)
    setVisibleEvents([])
    setSelectedSequence(0)
    setNotice(null)
    cancelRun.current = runScenario(scenarioId, mode, {
      onEvent: (event) => {
        setVisibleEvents((current) => [...current, event])
        setSelectedSequence(event.sequence)
      },
      onComplete: (nextReport) => {
        setReport(nextReport)
        setVisibleEvents(nextReport.events)
        setSelectedSequence(nextReport.events.at(-1)?.sequence ?? 1)
        setRunning(false)
      },
    })
  }

  const exportReport = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${report.run.runId}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    setNotice('实验报告已导出')
  }

  const importReport = async (file?: File) => {
    if (!file) return
    try {
      const parsed: unknown = JSON.parse(await file.text())
      if (!isRunReport(parsed)) throw new Error('报告格式或 schemaVersion 不受支持')
      cancelRun.current?.()
      setRunning(false)
      setScenarioId(parsed.run.scenarioId)
      setMode(parsed.run.mode)
      setReport({ ...parsed, diagnosis: diagnoseRun(parsed.run.scenarioId, parsed.run.mode, parsed.events) })
      setVisibleEvents(parsed.events)
      setSelectedSequence(parsed.events.at(-1)?.sequence ?? 1)
      setNotice('实验报告已重新载入')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '无法导入报告')
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="BridgeScope 首页">
          <span className="brand-mark"><Activity size={18} strokeWidth={2.4} /></span>
          <span>BridgeScope</span><span className="brand-edition">LAB</span>
        </a>
        <nav className="main-nav" aria-label="主导航">
          <a className="active" href="#workbench">工作台</a><a href="#protocol">事件协议</a><a href="#validation">验证</a>
        </nav>
        <div className="topbar-actions">
          <span className="runtime-status"><span className="status-pulse" /> 浏览器模拟器</span>
          <button className="icon-button" aria-label="更多选项" title="更多选项"><MoreHorizontal size={19} /></button>
        </div>
      </header>

      <main id="workbench">
        <section className="intro-block" id="top">
          <div><span className="eyebrow">Bridge diagnostics workbench</span><h1>让跨端故障留下可复现的证据</h1><p>在浏览器里模拟 Native 回调，用统一事件协议还原请求、页面和结果之间的真实顺序。</p></div>
          <div className="intro-meta"><div><span>协议版本</span><strong>1.0.0</strong></div><div><span>运行环境</span><strong>Browser · Local</strong></div></div>
        </section>

        <section className="control-strip" aria-label="场景运行控制">
          <label className="select-field"><span>实验场景</span><span className="select-wrap">
            <select value={scenarioId} onChange={(event) => chooseScenario(event.target.value as ScenarioId)} disabled={running}>
              {SCENARIOS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select><ChevronDown size={16} aria-hidden="true" />
          </span></label>
          <div className="mode-field"><span>运行方式</span><div className="segmented">
            <button aria-pressed={mode === 'normal'} className={mode === 'normal' ? 'selected' : ''} onClick={() => chooseMode('normal')} disabled={running}>正常</button>
            <button aria-pressed={mode === 'fault'} className={mode === 'fault' ? 'selected fault' : ''} onClick={() => chooseMode('fault')} disabled={running}>故障</button>
          </div></div>
          <div className="control-actions">
            <button className="secondary-button" onClick={() => fileInput.current?.click()} disabled={running}><Upload size={16} /> 导入</button>
            <button className="secondary-button" onClick={exportReport} disabled={running || selectionDirty} title={selectionDirty ? '请先运行当前选择' : undefined}><Download size={16} /> 导出</button>
            <button className="primary-button" onClick={startRun} disabled={running}>
              {running ? <><RefreshCw size={16} className="spin" /> 运行中</> : <><Play size={16} fill="currentColor" /> 运行场景</>}
            </button>
          </div>
          <input ref={fileInput} type="file" accept="application/json" hidden onChange={(event) => void importReport(event.target.files?.[0])} />
        </section>

        {notice && <div className="notice" role="status"><Check size={15} /> {notice}<button onClick={() => setNotice(null)} aria-label="关闭提示"><X size={15} /></button></div>}

        <div className="workspace-grid">
          <aside className="scenario-panel panel">
            <div className="panel-heading"><span>场景库</span><small>3 个场景</small></div>
            <div className="scenario-list">{SCENARIOS.map((item) => {
              const Icon = scenarioIcon(item.id)
              const active = item.id === scenarioId
              return <button key={item.id} aria-pressed={active} className={`scenario-item ${active ? 'active' : ''}`} onClick={() => chooseScenario(item.id)} disabled={running}>
                <span className="scenario-icon"><Icon size={17} /></span><span><strong>{item.shortName}</strong><small>{item.evidence}</small></span>
                {active && <span className="active-tick"><Check size={13} /></span>}
              </button>
            })}</div>
            <div className="playground-card">
              <div className="playground-head"><span><RadioTower size={15} /> 测试页面</span><span className={`document-state ${playground.documentDestroyed ? 'closed' : ''}`}>{playground.documentDestroyed ? '已关闭' : '活动'}</span></div>
              <div className="mini-browser"><div className="browser-bar"><i /><i /><i /><span>playground.local</span></div><div className="browser-body">
                <span className="device-chip">getDeviceInfo()</span><div><span>页面更新</span><strong>{playground.uiUpdates} 次</strong></div><div><span>等待资源</span><strong>{playground.pendingResources}</strong></div>
              </div></div>
              <p><ShieldCheck size={14} /> 已释放资源 {playground.releasedResources} 个</p>
            </div>
          </aside>

          <section className="timeline-panel panel">
            <div className="panel-heading timeline-heading"><div><span>事件时间线</span><small>{visibleEvents.length} 条事件 · {selectionDirty ? '等待新运行' : report.run.mode === 'fault' ? '故障模式' : '正常模式'}</small></div><span className={`run-state ${running ? 'running' : ''}`}>{running ? '正在采集' : selectionDirty ? '待运行' : '运行完成'}</span></div>
            <div className="timeline" aria-live="polite">
              {visibleEvents.length === 0 && <div className="empty-state">{running ? <RefreshCw size={22} className="spin" /> : <Play size={22} />}<p>{running ? '正在等待第一条事件' : '点击“运行场景”开始采集'}</p></div>}
              {visibleEvents.map((event) => {
                const tone = EVENT_TONES[event.eventType]
                const selected = selectedSequence === event.sequence
                const isEvidence = !running && report.diagnosis.evidenceSequences.includes(event.sequence)
                return <button key={event.sequence} className={`timeline-row ${selected ? 'selected' : ''}`} onClick={() => setSelectedSequence(event.sequence)}>
                  <span className="timeline-rail"><i className={tone} /></span><span className="timeline-time">{formatOffset(event.monotonicTime)}</span>
                  <span className="timeline-copy"><span><strong>{EVENT_LABELS[event.eventType]}</strong>{isEvidence && <em>诊断证据</em>}</span><small>{event.message}</small></span>
                  <span className={`source-badge ${event.source}`}>{event.source === 'simulated-web' ? 'SIM NATIVE' : event.source.toUpperCase()}</span>
                </button>
              })}
            </div>
          </section>

          <aside className="detail-column">
            <section className={`diagnosis-card ${diagnosis.status}`}>
              <div className="diagnosis-icon">{diagnosis.status === 'detected' ? <CircleAlert size={20} /> : <CheckCircle2 size={20} />}</div>
              <div><span className="overline">诊断结果</span><h2>{diagnosis.title}</h2><p>{diagnosis.summary}</p>{!running && !selectionDirty && <span className="evidence-count">{report.diagnosis.evidenceSequences.length} 条关键证据</span>}</div>
            </section>
            <section className="event-detail panel">
              <div className="panel-heading"><span>事件详情</span>{selectedEvent && <small>#{selectedEvent.sequence}</small>}</div>
              {selectedEvent ? <div className="detail-content">
                <div className="detail-title"><span className={`event-dot ${EVENT_TONES[selectedEvent.eventType]}`} /><strong>{EVENT_LABELS[selectedEvent.eventType]}</strong></div>
                <dl><div><dt>eventType</dt><dd>{selectedEvent.eventType}</dd></div><div><dt>requestId</dt><dd>{selectedEvent.requestId ?? '—'}</dd></div><div><dt>documentId</dt><dd>{selectedEvent.documentId}</dd></div><div><dt>sequence</dt><dd>{selectedEvent.sequence}</dd></div><div><dt>monotonic</dt><dd>{selectedEvent.monotonicTime} ms</dd></div><div><dt>source</dt><dd>{selectedEvent.source}</dd></div></dl>
                {selectedEvent.data && <pre>{JSON.stringify(selectedEvent.data, null, 2)}</pre>}
              </div> : <div className="empty-detail">选择一条事件查看详情</div>}
            </section>
          </aside>
        </div>

        <section className="protocol-section" id="protocol">
          <div className="section-heading"><div><span className="eyebrow">Portable by design</span><h2>同一协议，三个事件来源</h2></div><p>模拟、网页实采和原生事件共享 schemaVersion、runId、documentId 与 requestId。</p></div>
          <div className="protocol-grid"><article><RadioTower size={19} /><strong>Simulated Web</strong><p>首版用于稳定复现时序故障。</p></article><article><Activity size={19} /><strong>Web Capture</strong><p>采集页面生命周期与 UI 更新。</p></article><article><FileJson size={19} /><strong>Native Adapter</strong><p>预留 HarmonyOS Runtime 事件出口。</p></article></div>
        </section>

        <section className="validation-section" id="validation">
          <div><CheckCircle2 size={18} /><span><strong>页面未更新</strong>故障模式下无 ui.updated 事件</span></div><div><CheckCircle2 size={18} /><span><strong>资源已释放</strong>pending callback 已清理</span></div><div><CheckCircle2 size={18} /><span><strong>报告可回放</strong>JSON 导出与导入使用同一校验器</span></div>
        </section>
      </main>
      <footer><span>BridgeScope · Local-first diagnostics</span><span>跨端耗时口径：单采集端单调时钟</span></footer>
    </div>
  )
}
