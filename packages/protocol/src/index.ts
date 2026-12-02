export const SCHEMA_VERSION = '1.0.0' as const

export type ScenarioId = 'late-result' | 'timeout' | 'duplicate-result'
export type RunMode = 'normal' | 'fault'
export type EventSource = 'simulated-web' | 'web' | 'native'

export type EventType =
  | 'request.started'
  | 'response.received'
  | 'request.succeeded'
  | 'request.failed'
  | 'request.timeout'
  | 'result.discarded'
  | 'document.destroyed'
  | 'resource.released'
  | 'ui.updated'

export interface BridgeEvent {
  schemaVersion: typeof SCHEMA_VERSION
  runId: string
  sessionId: string
  documentId: string
  requestId?: string
  eventType: EventType
  source: EventSource
  sequence: number
  timestamp: string
  monotonicTime: number
  message: string
  data?: Record<string, unknown>
}

export interface Diagnosis {
  code: string
  status: 'healthy' | 'detected'
  title: string
  summary: string
  evidenceSequences: number[]
}

export interface RunReport {
  schemaVersion: typeof SCHEMA_VERSION
  exportedAt: string
  run: {
    runId: string
    scenarioId: ScenarioId
    mode: RunMode
    startedAt: string
    durationMs: number
    timingBasis: 'single-origin-monotonic'
    timingNote: string
  }
  events: BridgeEvent[]
  diagnosis: Diagnosis
}

const scenarioIds: ScenarioId[] = ['late-result', 'timeout', 'duplicate-result']
const runModes: RunMode[] = ['normal', 'fault']
const eventTypes: EventType[] = [
  'request.started', 'response.received', 'request.succeeded', 'request.failed',
  'request.timeout', 'result.discarded', 'document.destroyed', 'resource.released', 'ui.updated',
]
const eventSources: EventSource[] = ['simulated-web', 'web', 'native']

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isIsoDate(value: unknown) {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value))
}

export function isRunReport(value: unknown): value is RunReport {
  if (!isRecord(value)) return false
  const report = value as Partial<RunReport>
  if (report.schemaVersion !== SCHEMA_VERSION || !isIsoDate(report.exportedAt) || !isRecord(report.run)) return false
  if (
    typeof report.run.runId !== 'string' || !report.run.runId ||
    !scenarioIds.includes(report.run.scenarioId as ScenarioId) ||
    !runModes.includes(report.run.mode as RunMode) ||
    !isIsoDate(report.run.startedAt) ||
    !Number.isFinite(report.run.durationMs) || report.run.durationMs < 0 ||
    report.run.timingBasis !== 'single-origin-monotonic' ||
    typeof report.run.timingNote !== 'string'
  ) return false
  if (!Array.isArray(report.events) || report.events.length === 0) return false

  let previousSequence = 0
  let previousTime = -1
  const validEvents = report.events.every((event) => {
    if (!isRecord(event)) return false
    const requestIdValid = event.requestId === undefined || (typeof event.requestId === 'string' && event.requestId.length > 0)
    const dataValid = event.data === undefined || isRecord(event.data)
    const valid =
      event.schemaVersion === SCHEMA_VERSION &&
      event.runId === report.run!.runId &&
      typeof event.sessionId === 'string' && event.sessionId.length > 0 &&
      typeof event.documentId === 'string' && event.documentId.length > 0 &&
      requestIdValid && eventTypes.includes(event.eventType as EventType) &&
      eventSources.includes(event.source as EventSource) &&
      Number.isInteger(event.sequence) && event.sequence > previousSequence &&
      isIsoDate(event.timestamp) && Number.isFinite(event.monotonicTime) &&
      event.monotonicTime >= previousTime && typeof event.message === 'string' && dataValid
    previousSequence = event.sequence
    previousTime = event.monotonicTime
    return valid
  })
  if (!validEvents || !isRecord(report.diagnosis)) return false

  const eventSequences = new Set(report.events.map((event) => event.sequence))
  return (
    typeof report.diagnosis.code === 'string' && report.diagnosis.code.length > 0 &&
    ['healthy', 'detected'].includes(report.diagnosis.status) &&
    typeof report.diagnosis.title === 'string' && report.diagnosis.title.length > 0 &&
    typeof report.diagnosis.summary === 'string' &&
    Array.isArray(report.diagnosis.evidenceSequences) &&
    report.diagnosis.evidenceSequences.every((sequence) => Number.isInteger(sequence) && eventSequences.has(sequence))
  )
}
