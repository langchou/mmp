/** Zero-telemetry invariant: mobile client chat/view telemetry is permanently disabled. */

type ClientKind = 'mobile' | 'runtime' | undefined

export function recordMobileChatSend(
  _clientKind: ClientKind,
  _agent: string | null,
  _result: { ok: true; replayed: boolean } | { ok: false }
): void {}

export function recordMobileViewOpened(
  _caller: { clientKind?: ClientKind; pairedDeviceId?: string },
  _args: {
    surface: 'chat' | 'terminal'
    viewKey: string
    agent: () => string | null
    now?: Date
  }
): void {}
