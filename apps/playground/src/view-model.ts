import type { BridgeEvent } from '../../../packages/protocol/src/index'

export function derivePlaygroundState(events: BridgeEvent[]) {
  const documentDestroyed = events.some((event) => event.eventType === 'document.destroyed')
  const uiUpdates = events.filter((event) => event.eventType === 'ui.updated').length
  const releasedResources = events.filter((event) => event.eventType === 'resource.released').length
  const pendingRequestIds = new Set<string>()
  for (const event of events) {
    if (!event.requestId) continue
    if (event.eventType === 'request.started') pendingRequestIds.add(event.requestId)
    if (['request.succeeded', 'request.failed', 'request.timeout', 'resource.released'].includes(event.eventType)) {
      pendingRequestIds.delete(event.requestId)
    }
  }
  return { documentDestroyed, uiUpdates, releasedResources, pendingResources: pendingRequestIds.size }
}
