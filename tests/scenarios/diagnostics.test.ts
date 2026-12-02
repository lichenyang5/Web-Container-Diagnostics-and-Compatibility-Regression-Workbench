import { describe, expect, it, vi } from 'vitest'
import { derivePlaygroundState } from '../../apps/playground/src/view-model'
import { runScenario, simulateScenario } from '../../packages/browser-adapter/src/index'
import { isRunReport, type BridgeEvent } from '../../packages/protocol/src/index'

describe('Bridge 诊断场景', () => {
  it('页面关闭后的迟到回包不会更新旧页面，并释放等待资源', () => {
    const report = simulateScenario('late-result', 'fault')
    const destroyed = report.events.find((event) => event.eventType === 'document.destroyed')
    const arrived = report.events.find((event) => event.eventType === 'response.received')
    const discarded = report.events.find((event) => event.eventType === 'result.discarded')
    expect(destroyed!.monotonicTime).toBeLessThan(arrived!.monotonicTime)
    expect(discarded?.data?.reason).toBe('stale-document')
    expect(report.events.filter((event) => event.eventType === 'ui.updated')).toHaveLength(0)
    expect(report.events.some((event) => event.eventType === 'resource.released')).toBe(true)
    expect(report.diagnosis.code).toBe('STALE_DOCUMENT_RESULT')
  })

  it('正常回包在页面关闭前更新一次', () => {
    const report = simulateScenario('late-result', 'normal')
    expect(report.events.filter((event) => event.eventType === 'ui.updated')).toHaveLength(1)
    expect(report.events.some((event) => event.eventType === 'result.discarded')).toBe(false)
    expect(report.diagnosis.status).toBe('healthy')
  })

  it('超时场景证明截止时间内没有回包', () => {
    const report = simulateScenario('timeout', 'fault')
    expect(report.events.map((event) => event.eventType)).toEqual(['request.started','request.timeout','resource.released'])
    expect(report.diagnosis.code).toBe('BRIDGE_TIMEOUT')
  })

  it('超时场景的正常模式在截止时间前完成', () => {
    const report = simulateScenario('timeout', 'normal')
    expect(report.events.some((event) => event.eventType === 'request.timeout')).toBe(false)
    expect(report.events.filter((event) => event.eventType === 'ui.updated')).toHaveLength(1)
    expect(report.diagnosis.code).toBe('BRIDGE_RESPONSE_OK')
  })

  it('重复回包只更新页面一次', () => {
    const report = simulateScenario('duplicate-result', 'fault')
    expect(report.events.filter((event) => event.eventType === 'response.received')).toHaveLength(2)
    expect(report.events.filter((event) => event.eventType === 'ui.updated')).toHaveLength(1)
    expect(report.events.find((event) => event.data?.reason === 'duplicate-result')).toBeTruthy()
    expect(report.diagnosis.code).toBe('DUPLICATE_RESULT')
  })

  it('重复回包场景的正常模式只收到一次结果', () => {
    const report = simulateScenario('duplicate-result', 'normal')
    expect(report.events.filter((event) => event.eventType === 'response.received')).toHaveLength(1)
    expect(report.events.filter((event) => event.eventType === 'ui.updated')).toHaveLength(1)
    expect(report.events.some((event) => event.eventType === 'result.discarded')).toBe(false)
    expect(report.diagnosis.code).toBe('SINGLE_RESULT_OK')
  })

  it('导出的 JSON 可以往返校验，残缺诊断会被拒绝', () => {
    const report = simulateScenario('late-result', 'fault')
    expect(isRunReport(JSON.parse(JSON.stringify(report)))).toBe(true)
    expect(isRunReport({ ...report, diagnosis: {} })).toBe(false)
    expect(isRunReport({ ...report, events: report.events.map((event) => ({ ...event, runId: 'wrong' })) })).toBe(false)
  })

  it('按 requestId 计算并发等待资源，不会把另一请求误判为已释放', () => {
    const base = simulateScenario('timeout', 'fault').events
    const started = base[0]
    const timedOut = base[1]
    const released = base[2]
    const events: BridgeEvent[] = [
      { ...started, requestId: 'req-a', sequence: 1, monotonicTime: 0 },
      { ...started, requestId: 'req-b', sequence: 2, monotonicTime: 1 },
      { ...timedOut, requestId: 'req-a', sequence: 3, monotonicTime: 1000 },
      { ...released, requestId: 'req-a', sequence: 4, monotonicTime: 1001 },
    ]
    expect(derivePlaygroundState(events).pendingResources).toBe(1)
  })

  it('取消实时运行会清除定时器，不再发出旧回调', async () => {
    vi.useFakeTimers()
    const events: BridgeEvent[] = []
    const onComplete = vi.fn()
    const cancel = runScenario('late-result', 'fault', { onEvent: (event) => events.push(event), onComplete })
    cancel()
    await vi.runAllTimersAsync()
    expect(events).toHaveLength(0)
    expect(onComplete).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})
