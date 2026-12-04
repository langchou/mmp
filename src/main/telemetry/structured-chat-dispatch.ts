import type {
  StructuredChatStartTelemetryEvent,
  StructuredChatTelemetryEvent
} from '../../shared/agent-session/requests/structured-chat-dispatch-telemetry'
import type { EventProps } from '../../shared/telemetry/telemetry-event-classification'

type TelemetryListener = (event: StructuredChatTelemetryEvent, callerKey: string) => void

// Zero-telemetry invariant: never relay or record structured-chat telemetry events.
export function subscribeStructuredChatTelemetry(_listener: TelemetryListener): () => void {
  return () => {}
}

export function recordRemoteStructuredChatTelemetry(_value: unknown): boolean {
  return false
}

export function recordStructuredChatPromptAccepted(
  _source: EventProps<'native_chat_prompt_submitted'>,
  _ownerKey: string | undefined
): void {}

export function recordStructuredChatAgentStart(
  _telemetry: Pick<
    StructuredChatStartTelemetryEvent,
    'agent_kind' | 'launch_source' | 'request_kind'
  >,
  _readCaller: () => string | undefined
): void {}
