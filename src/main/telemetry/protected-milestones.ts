// Zero-telemetry invariant: never derive, enqueue, or persist telemetry milestones.

import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { EventName, EventProps } from '../../shared/telemetry/telemetry-event-classification'
import type { Store } from '../persistence/loading-store/store'

export type ProtectedMilestone =
  | { name: 'first_agent_interaction'; props: EventProps<'first_agent_interaction'> }
  | { name: 'meaningful_activity_day'; props: EventProps<'meaningful_activity_day'> }

type Observation = EventName | 'terminal_input'
type Enqueue = (name: ProtectedMilestone['name'], props: ProtectedMilestone['props']) => void

export function bindSession(_store: Store, _enqueue: Enqueue, _isEnabled: () => boolean): void {}

export function observationDay(_name: EventName, _now = Date.now()): number | null {
  return null
}

export function record(
  _name: Observation,
  _props: unknown,
  _settings: GlobalSettings,
  _day: number
): void {}

export function observeTerminalUserInput(_now = Date.now()): void {}
