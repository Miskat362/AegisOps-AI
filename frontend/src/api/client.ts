import type {
  CreateTicketPayload,
  CreateTicketResponse,
  DecisionPayload,
  HealthStatus,
  HitlQueueItem,
  InspectorSnapshot,
  ScenarioPreset,
  TicketDetail,
  TicketStreamEvent,
} from '../types/aegis'

const API_PREFIX = '/api'

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(`${API_PREFIX}${path}`, { ...init, headers })
  } catch {
    throw new ApiError('Cannot reach the AegisOps API. Check that the backend is running.', 0)
  }

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`
    try {
      const body = (await response.json()) as { detail?: unknown }
      if (typeof body.detail === 'string') {
        message = body.detail
      } else if (Array.isArray(body.detail)) {
        const details = body.detail
          .map((entry) =>
            typeof entry === 'object' && entry !== null && 'msg' in entry
              ? String((entry as { msg: unknown }).msg)
              : null,
          )
          .filter(Boolean)
        if (details.length > 0) message = details.join('; ')
      }
    } catch {
      // Keep the status-based fallback when the response is not JSON.
    }
    throw new ApiError(message, response.status)
  }

  return (await response.json()) as T
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Something went wrong. Please try again.'
}

export const api = {
  getHealth: () => request<HealthStatus>('/health'),
  getScenarios: () => request<ScenarioPreset[]>('/scenarios'),
  createTicket: (payload: CreateTicketPayload) =>
    request<CreateTicketResponse>('/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getTicket: (ticketId: string) =>
    request<TicketDetail>(`/tickets/${encodeURIComponent(ticketId)}`),
  getHitlQueue: () => request<HitlQueueItem[]>('/hitl/queue'),
  decideTicket: (ticketId: string, payload: DecisionPayload) =>
    request<TicketDetail>(`/tickets/${encodeURIComponent(ticketId)}/decision`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getInspectorSnapshot: () => request<InspectorSnapshot>('/inspector/snapshot'),
  resetDemoDatabase: () =>
    request<{ status: string; message: string }>('/demo/reset', { method: 'POST' }),
}

const TICKET_EVENT_TYPES: TicketStreamEvent['type'][] = [
  'step_started',
  'step_completed',
  'rag_citations',
  'fraud_scored',
  'gate_decision',
  'ticket_paused',
  'ticket_completed',
  'error',
]

export interface TicketStreamHandlers {
  onEvent: (event: TicketStreamEvent) => void
  onError?: (message: string) => void
  onOpen?: () => void
}

export function connectTicketStream(
  ticketId: string,
  handlers: TicketStreamHandlers,
): () => void {
  const source = new EventSource(
    `${API_PREFIX}/tickets/${encodeURIComponent(ticketId)}/stream`,
  )
  let closed = false

  const close = () => {
    if (closed) return
    closed = true
    source.close()
  }

  const handleEvent = (rawEvent: Event) => {
    if (closed) return
    const message = rawEvent as MessageEvent<string>
    try {
      const event = JSON.parse(message.data) as TicketStreamEvent
      handlers.onEvent(event)
      if (event.type === 'ticket_completed' || event.type === 'ticket_paused') {
        close()
      }
    } catch {
      handlers.onError?.('Received an unreadable trace event from the server.')
    }
  }

  for (const eventType of TICKET_EVENT_TYPES) {
    source.addEventListener(eventType, handleEvent)
  }

  source.onopen = () => {
    if (!closed) handlers.onOpen?.()
  }

  source.onerror = () => {
    if (!closed) {
      handlers.onError?.('Live trace connection interrupted. Reconnecting…')
    }
  }

  return close
}
