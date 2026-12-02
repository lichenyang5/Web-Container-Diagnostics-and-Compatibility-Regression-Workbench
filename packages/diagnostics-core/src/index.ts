import {
  SCHEMA_VERSION,
  type BridgeEvent,
  type Diagnosis,
  type EventSource,
  type EventType,
  type RunMode,
  type ScenarioId,
} from '../../protocol/src/index'

interface RequestState {
  documentId: string
  deadlineMs: number
  state: 'pending' | 'succeeded' | 'timed-out' | 'released'
}

export interface RecorderOptions {
  runId: string
  sessionId: string
  documentId: string
  startedAtEpoch: number
  onEvent?: (event: BridgeEvent) => void
}

export class DiagnosticsRecorder {
  readonly events: BridgeEvent[] = []
  private readonly options: RecorderOptions
  private readonly requests = new Map<string, RequestState>()
  private sequence = 0
  private activeDocumentId: string
  private documentActive = true

  constructor(options: RecorderOptions) {
    this.options = options
    this.activeDocumentId = options.documentId
  }

  private record(
    atMs: number,
    eventType: EventType,
    message: string,
    source: EventSource,
    requestId?: string,
    data?: Record<string, unknown>,
  ) {
    const event: BridgeEvent = {
      schemaVersion: SCHEMA_VERSION,
      runId: this.options.runId,
      sessionId: this.options.sessionId,
      documentId: this.activeDocumentId,
      requestId,
      eventType,
      source,
      sequence: ++this.sequence,
      timestamp: new Date(this.options.startedAtEpoch + atMs).toISOString(),
      monotonicTime: atMs,
      message,
      data,
    }
    this.events.push(event)
    this.options.onEvent?.(event)
    return event
  }

  startRequest(atMs: number, requestId: string, timeoutMs: number) {
    this.requests.set(requestId, {
      documentId: this.activeDocumentId,
      deadlineMs: atMs + timeoutMs,
      state: 'pending',
    })
    return this.record(
      atMs,
      'request.started',
      'Bridge 请求已发送',
      'web',
      requestId,
      { method: 'getDeviceInfo', timeoutMs, deadlineMs: atMs + timeoutMs },
    )
  }

  receiveResult(atMs: number, requestId: string, payload: Record<string, unknown>) {
    this.record(atMs, 'response.received', '收到模拟 Native 回包', 'simulated-web', requestId, payload)
    const request = this.requests.get(requestId)

    if (!request) {
      return this.record(atMs + 1, 'result.discarded', '未知请求结果已丢弃', 'web', requestId, {
        reason: 'unknown-request',
      })
    }

    if (request.state === 'succeeded') {
      return this.record(atMs + 1, 'result.discarded', '重复回包已忽略', 'web', requestId, {
        reason: 'duplicate-result',
      })
    }

    if (!this.documentActive || request.documentId !== this.activeDocumentId || request.state === 'released') {
      return this.record(atMs + 1, 'result.discarded', '旧文档结果已丢弃', 'web', requestId, {
        reason: 'stale-document',
        requestDocumentId: request.documentId,
        activeDocumentId: this.documentActive ? this.activeDocumentId : null,
      })
    }

    if (request.state === 'timed-out' || atMs > request.deadlineMs) {
      request.state = 'timed-out'
      return this.record(atMs + 1, 'result.discarded', '超时后的迟到结果已丢弃', 'web', requestId, {
        reason: 'after-timeout',
      })
    }

    request.state = 'succeeded'
    this.record(atMs + 1, 'request.succeeded', '请求成功完成', 'web', requestId, { elapsedMs: atMs })
    return this.record(atMs + 2, 'ui.updated', '测试页面已应用返回结果', 'web', requestId, {
      updatedFields: ['deviceModel', 'osVersion'],
    })
  }

  destroyDocument(atMs: number) {
    this.record(atMs, 'document.destroyed', '测试页面已关闭，文档失效', 'web', undefined, {
      reason: 'navigation',
    })
    this.documentActive = false
    for (const [requestId, request] of this.requests.entries()) {
      if (request.state !== 'pending') continue
      request.state = 'released'
      this.record(atMs + 1, 'resource.released', '等待资源已释放', 'web', requestId, {
        resource: 'pending-callback',
      })
    }
  }

  timeoutRequest(atMs: number, requestId: string) {
    const request = this.requests.get(requestId)
    if (!request || request.state !== 'pending') return
    request.state = 'timed-out'
    this.record(atMs, 'request.timeout', '截止时间内没有收到回包', 'web', requestId, {
      deadlineMs: request.deadlineMs,
    })
    this.record(atMs + 1, 'resource.released', '超时等待资源已释放', 'web', requestId, {
      resource: 'pending-callback',
    })
  }
}

export function diagnoseRun(scenarioId: ScenarioId, mode: RunMode, events: BridgeEvent[]): Diagnosis {
  const ofType = (type: EventType) => events.filter((event) => event.eventType === type)
  const evidence = (...types: EventType[]) =>
    events.filter((event) => types.includes(event.eventType)).map((event) => event.sequence)

  if (scenarioId === 'late-result') {
    const staleDiscard = ofType('result.discarded').find((event) => event.data?.reason === 'stale-document')
    return staleDiscard
      ? {
          code: 'STALE_DOCUMENT_RESULT',
          status: 'detected',
          title: '旧文档结果已丢弃',
          summary: '页面销毁后回包才到达；未更新页面，等待资源已释放。',
          evidenceSequences: evidence('document.destroyed', 'resource.released', 'response.received', 'result.discarded'),
        }
      : {
          code: 'DOCUMENT_RESULT_OK',
          status: 'healthy',
          title: '回包在页面关闭前完成',
          summary: '结果已应用，随后页面正常销毁，没有迟到回调。',
          evidenceSequences: evidence('request.succeeded', 'ui.updated', 'document.destroyed'),
        }
  }

  if (scenarioId === 'timeout') {
    const timedOut = ofType('request.timeout').length > 0
    return timedOut
      ? {
          code: 'BRIDGE_TIMEOUT',
          status: 'detected',
          title: 'Bridge 请求超时',
          summary: '请求已发出，但在截止时间内没有收到回包。',
          evidenceSequences: evidence('request.started', 'request.timeout', 'resource.released'),
        }
      : {
          code: 'BRIDGE_RESPONSE_OK',
          status: 'healthy',
          title: 'Bridge 在截止时间内响应',
          summary: '请求成功完成，结果已应用到测试页面。',
          evidenceSequences: evidence('request.started', 'response.received', 'request.succeeded'),
        }
  }

  const duplicate = ofType('result.discarded').find((event) => event.data?.reason === 'duplicate-result')
  return duplicate
    ? {
        code: 'DUPLICATE_RESULT',
        status: 'detected',
        title: '重复回包已忽略',
        summary: '同一 requestId 收到两次结果，仅第一次触发页面更新。',
        evidenceSequences: evidence('response.received', 'request.succeeded', 'result.discarded'),
      }
    : {
        code: mode === 'normal' ? 'SINGLE_RESULT_OK' : 'NO_DUPLICATE_FOUND',
        status: 'healthy',
        title: '请求只处理了一次',
        summary: '只收到一个回包，页面更新一次。',
        evidenceSequences: evidence('response.received', 'request.succeeded', 'ui.updated'),
      }
}
