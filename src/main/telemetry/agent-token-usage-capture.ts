import type { AgentTokenUsageDaily } from '../../shared/telemetry/schemas/telemetry-agent-token-usage-schema'

// Zero-telemetry invariant: never report daily token usage externally.
export function captureAgentTokenUsageDaily(_row: AgentTokenUsageDaily): boolean {
  return false
}
