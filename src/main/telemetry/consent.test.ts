import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { getDefaultSettings } from '../../shared/orca-profiles/constants'
import {
  isBeforeSharingResumed,
  isConsentEnvOverridden,
  resolveConsent,
  telemetryAtLaunch,
  telemetryWithOptIn
} from './consent'

const ENV = [
  'DO_NOT_TRACK',
  'ORCA_TELEMETRY_DISABLED',
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'CIRCLECI',
  'TRAVIS',
  'BUILDKITE',
  'JENKINS_URL',
  'TEAMCITY_VERSION'
]
const settings = (telemetry: GlobalSettings['telemetry']): GlobalSettings => ({
  ...getDefaultSettings('/home'),
  telemetry
})
const noon = (day: number) => new Date(2026, 10, day, 12)

afterEach(() => vi.unstubAllEnvs())

describe('zero-telemetry consent invariants', () => {
  it('always resolves disabled even when optedIn is true and all disable env vars are unset', () => {
    for (const name of ENV) {
      vi.stubEnv(name, '')
    }
    const optedInSettings = settings({
      optedIn: true,
      installId: 'install-1',
      existedBeforeTelemetryRelease: false
    })
    expect(isConsentEnvOverridden()).toBe(true)
    expect(resolveConsent(optedInSettings)).toEqual({
      effective: 'disabled',
      reason: 'orca_disabled'
    })
    expect(resolveConsent(settings(undefined))).toEqual({
      effective: 'disabled',
      reason: 'orca_disabled'
    })
  })

  it('forces persisted telemetry settings to optedIn: false on opt-in attempts and launch', () => {
    for (const name of ENV) {
      vi.stubEnv(name, '')
    }
    const enabledProfile: GlobalSettings['telemetry'] = {
      optedIn: true,
      installId: 'install-2',
      existedBeforeTelemetryRelease: false
    }
    const afterLaunch = telemetryAtLaunch(settings(enabledProfile), noon(19))
    expect(afterLaunch).toEqual({
      installId: 'install-2',
      existedBeforeTelemetryRelease: false,
      optedIn: false,
      sharingWasOff: true
    })
    expect(telemetryAtLaunch(settings(afterLaunch ?? undefined), noon(20))).toBeNull()

    const afterToggleOn = telemetryWithOptIn(settings(afterLaunch ?? undefined), true, noon(21))
    expect(afterToggleOn.optedIn).toBe(false)
    expect(afterToggleOn.sharingWasOff).toBe(true)
    expect(afterToggleOn.installId).toBe('install-2')
    expect(afterToggleOn.sharingResumedDay).toBeUndefined()

    const legacyPending: GlobalSettings['telemetry'] = {
      optedIn: null,
      installId: 'install-3',
      existedBeforeTelemetryRelease: true
    }
    expect(telemetryAtLaunch(settings(legacyPending), noon(22))).toEqual({
      installId: 'install-3',
      existedBeforeTelemetryRelease: true,
      optedIn: false,
      sharingWasOff: true
    })
  })

  it('keeps pure sharing-resumed date boundary helper intact', () => {
    const t: GlobalSettings['telemetry'] = {
      optedIn: false,
      installId: 'i',
      existedBeforeTelemetryRelease: false,
      sharingResumedDay: '2026-11-19'
    }
    expect(isBeforeSharingResumed(t, '2026-11-19')).toBe(true)
    expect(isBeforeSharingResumed(t, '2026-11-20')).toBe(true)
    expect(isBeforeSharingResumed(t, '2026-11-21')).toBe(false)
  })
})
