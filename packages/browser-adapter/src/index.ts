import { DiagnosticsRecorder, diagnoseRun } from '../../diagnostics-core/src/index'
import {
  SCHEMA_VERSION,
  type BridgeEvent,
  type RunMode,
  type RunReport,
  type ScenarioId,
} from '../../protocol/src/index'

interface ScenarioAction {
  atMs: number
  run: (recorder: DiagnosticsRecorder, requestId: string) => void
}

export interface ScenarioDefinition {
  id: ScenarioId
  name: string
  shortName: string
  description: string
  evidence: string
  durationMs: number
}

export const SCENARIOS: ScenarioDefinition[] = [
  { id: 'late-result', name: '页面关闭后的迟到回包', shortName: '页面关闭后返回', description: '销毁文档后，让模拟 Native 延迟返回。', evidence: '旧页面失效，迟到结果被丢弃', durationMs: 920 },
  { id: 'timeout', name: 'Bridge 请求超时', shortName: '请求超时', description: '验证截止时间与等待资源释放。', evidence: '请求已发出，截止时间内没有回包', durationMs: 1010 },
  { id: 'duplicate-result', name: '重复回包', shortName: '重复回包', description: '同一 requestId 模拟返回两次。', evidence: '只处理第一次，后续结果被忽略', durationMs: 820 },
]

function createIds(scenarioId: ScenarioId) {
  const suffix = Math.random().toString(36).slice(2, 8)
  return { runId: `run_${scenarioId}_${suffix}`, sessionId: `session_${suffix}`, documentId: `doc_${suffix}`, requestId: `req_${suffix}` }
}

function actionsFor(scenarioId: ScenarioId, mode: RunMode): ScenarioAction[] {
  const request = (recorder: DiagnosticsRecorder, requestId: string) => recorder.startRequest(0, requestId, 1000)
  if (scenarioId === 'late-result') {
    return mode === 'fault'
      ? [
          { atMs: 0, run: request },
          { atMs: 320, run: (recorder) => recorder.destroyDocument(320) },
          { atMs: 900, run: (recorder, requestId) => recorder.receiveResult(900, requestId, { deviceModel: 'HUAWEI Mate 70', osVersion: 'HarmonyOS' }) },
        ]
      : [
          { atMs: 0, run: request },
          { atMs: 260, run: (recorder, requestId) => recorder.receiveResult(260, requestId, { deviceModel: 'HUAWEI Mate 70', osVersion: 'HarmonyOS' }) },
          { atMs: 900, run: (recorder) => recorder.destroyDocument(900) },
        ]
  }

  if (scenarioId === 'timeout') {
    return mode === 'fault'
      ? [{ atMs: 0, run: request }, { atMs: 1000, run: (recorder, requestId) => recorder.timeoutRequest(1000, requestId) }]
      : [{ atMs: 0, run: request }, { atMs: 460, run: (recorder, requestId) => recorder.receiveResult(460, requestId, { ok: true, latencyMs: 460 }) }]
  }

  return mode === 'fault'
    ? [
        { atMs: 0, run: request },
        { atMs: 350, run: (recorder, requestId) => recorder.receiveResult(350, requestId, { ok: true, attempt: 1 }) },
        { atMs: 800, run: (recorder, requestId) => recorder.receiveResult(800, requestId, { ok: true, attempt: 2 }) },
      ]
    : [{ atMs: 0, run: request }, { atMs: 350, run: (recorder, requestId) => recorder.receiveResult(350, requestId, { ok: true, attempt: 1 }) }]
}

function buildReport(scenarioId: ScenarioId, mode: RunMode, startedAtEpoch: number, recorder: DiagnosticsRecorder): RunReport {
  const durationMs = recorder.events.at(-1)?.monotonicTime ?? 0
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    run: {
      runId: recorder.events[0]?.runId ?? 'empty',
      scenarioId,
      mode,
      startedAt: new Date(startedAtEpoch).toISOString(),
      durationMs,
      timingBasis: 'single-origin-monotonic',
      timingNote: '浏览器模拟事件共用 performance-style 单调时钟；真机跨端耗时需由适配层校准时钟偏差。',
    },
    events: [...recorder.events],
    diagnosis: diagnoseRun(scenarioId, mode, recorder.events),
  }
}

function createRecorder(scenarioId: ScenarioId, onEvent?: (event: BridgeEvent) => void) {
  const ids = createIds(scenarioId)
  const startedAtEpoch = Date.now()
  return { ids, startedAtEpoch, recorder: new DiagnosticsRecorder({ ...ids, startedAtEpoch, onEvent }) }
}

export function simulateScenario(scenarioId: ScenarioId, mode: RunMode) {
  const { ids, startedAtEpoch, recorder } = createRecorder(scenarioId)
  for (const action of actionsFor(scenarioId, mode)) action.run(recorder, ids.requestId)
  return buildReport(scenarioId, mode, startedAtEpoch, recorder)
}

export function runScenario(
  scenarioId: ScenarioId,
  mode: RunMode,
  handlers: { onEvent: (event: BridgeEvent) => void; onComplete: (report: RunReport) => void },
) {
  const { ids, startedAtEpoch, recorder } = createRecorder(scenarioId, handlers.onEvent)
  const actions = actionsFor(scenarioId, mode)
  const timers = actions.map((action) => globalThis.setTimeout(() => action.run(recorder, ids.requestId), action.atMs))
  const endAt = Math.max(...actions.map((action) => action.atMs)) + 40
  timers.push(globalThis.setTimeout(() => handlers.onComplete(buildReport(scenarioId, mode, startedAtEpoch, recorder)), endAt))
  return () => timers.forEach((timer) => globalThis.clearTimeout(timer))
}
