import type { ContextualTourId } from '../../../../shared/feature-education/contextual-tours/contextual-tours'
import {
  normalizeSetupGuideSource,
  type ContextualTourOutcome,
  type SetupGuideCloseOutcome,
  type SetupGuideSource,
  type TerminalPaneSplitSource
} from '../../../../shared/feature-education/feature-education-telemetry'
import type { FeatureWallSetupStepId } from '../../../../shared/feature-education/explore/feature-wall-setup-steps'

// Zero-telemetry invariant: feature-education telemetry helpers never emit events or write tracking storage.
export function trackContextualTourShown(_args: {
  tourId: ContextualTourId
  source: string | null | undefined
  wasFeaturePreviouslyInteracted: boolean
}): void {}

export function trackContextualTourOutcome(_args: {
  tourId: ContextualTourId
  source: string | null | undefined
  outcome: ContextualTourOutcome
  stepsSeen: number
  totalSteps: number
  furthestStepIndex?: number
  definedStepCount?: number
}): void {}

export function trackSetupGuideOpened(args: {
  source: string | null | undefined
  initialCompletedCount: number
  totalSteps: number
  firstIncompleteStepId: FeatureWallSetupStepId | 'none'
}): SetupGuideSource {
  return normalizeSetupGuideSource(args.source)
}

export function trackSetupGuideClosed(_args: {
  source: SetupGuideSource
  outcome: SetupGuideCloseOutcome
  initialCompletedCount: number
  finalCompletedCount: number
  totalSteps: number
  activeStepId: FeatureWallSetupStepId | 'none'
}): void {}

export function trackSetupGuideStepCompleted(_args: {
  stepId: FeatureWallSetupStepId
  completedCount: number
  totalSteps: number
  setupGuideVisible: boolean
}): void {}

export function trackTerminalPaneSplit(_args: {
  source: TerminalPaneSplitSource
  direction: 'vertical' | 'horizontal'
}): void {}

export function readEmittedSetupGuideStepIds(): Set<FeatureWallSetupStepId> {
  return new Set()
}

export function persistEmittedSetupGuideStepId(_id: FeatureWallSetupStepId): void {}

export function reserveTerminalPaneSplitTelemetry(
  _source: TerminalPaneSplitSource,
  _direction: 'vertical' | 'horizontal'
): boolean {
  return false
}
