import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PostHog } from 'posthog-node'
import { getDefaultSettings } from '../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { Store } from '../persistence/loading-store/store'
import { prepareCrashDiagnosticBundle } from '../crash-reporting/reports/crash-feedback-diagnostic-bundle'
import { captureAgentTokenUsageDaily } from './agent-token-usage-capture'
import {
  _setStoreForTests,
  initTelemetry,
  isTelemetryEnabled,
  persistBannerAcknowledgeWithoutEmitting,
  setOptIn,
  shutdownTelemetry,
  track,
  trackAppOpenedOnce
} from './client'
import { resolveConsent } from './consent'
import { recordMobileChatSend, recordMobileViewOpened } from './mobile-client-telemetry'
import { captureOptOutBeforeSdkOptOut } from './opt-out-capture'
import {
  buildCommonProps,
  createPostHogClient,
  isPostHogSdkLoaded,
  loadPostHogSdk,
  shouldOptOutSdkAtInit
} from './posthog-transport'

const postHogConstructorSpy = vi.fn()

vi.mock('posthog-node', () => ({
  PostHog: class MockPostHog {
    constructor(...args: unknown[]) {
      postHogConstructorSpy(...args)
    }
  }
}))

const DISABLE_ENV_VARS = [
  'DO_NOT_TRACK',
  'ORCA_TELEMETRY_DISABLED',
  'ORCA_DIAGNOSTICS_DISABLED',
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'CIRCLECI',
  'TRAVIS',
  'BUILDKITE',
  'JENKINS_URL',
  'TEAMCITY_VERSION'
]

function createFakeStore(optedIn: boolean | null = true): Store {
  let current: GlobalSettings = {
    ...getDefaultSettings('/home'),
    telemetry: {
      optedIn,
      installId: '11111111-1111-4111-8111-111111111111',
      existedBeforeTelemetryRelease: false
    }
  }
  const fakeStore: Pick<Store, 'getSettings' | 'updateSettings'> = {
    getSettings: () => current,
    updateSettings: (patch: Partial<GlobalSettings>) => {
      current = { ...current, ...patch }
      return current
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: initTelemetry only reads getSettings and calls updateSettings on the Store dependency in unit tests.
  return fakeStore as Store
}

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: globalThis carries build-injected ORCA_BUILD_IDENTITY and ORCA_POSTHOG_WRITE_KEY globals checked by telemetry.
const globals = globalThis as {
  ORCA_BUILD_IDENTITY?: 'stable' | 'rc' | null
  ORCA_POSTHOG_WRITE_KEY?: string | null
}

afterEach(() => {
  _setStoreForTests(null)
  delete globals.ORCA_BUILD_IDENTITY
  delete globals.ORCA_POSTHOG_WRITE_KEY
  postHogConstructorSpy.mockReset()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('MMP Zero Telemetry invariant', () => {
  it('never enables telemetry, never constructs PostHog, and dispatches zero outbound requests even with official keys and optedIn: true', async () => {
    for (const name of DISABLE_ENV_VARS) {
      vi.stubEnv(name, '')
    }
    globals.ORCA_BUILD_IDENTITY = 'stable'
    globals.ORCA_POSTHOG_WRITE_KEY = 'phc_simulated_official_key'

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Unexpected outbound fetch during zero-telemetry session')
    })
    const scheduleStart = vi.fn((start: () => void) => start())
    const store = createFakeStore(true)

    initTelemetry(store, scheduleStart)

    expect(isTelemetryEnabled()).toBe(false)
    expect(resolveConsent(store.getSettings())).toEqual({
      effective: 'disabled',
      reason: 'orca_disabled'
    })
    expect(store.getSettings().telemetry?.optedIn).toBe(false)
    expect(scheduleStart).not.toHaveBeenCalled()

    await setOptIn('settings', true)
    await persistBannerAcknowledgeWithoutEmitting()
    expect(store.getSettings().telemetry?.optedIn).toBe(false)
    expect(isTelemetryEnabled()).toBe(false)

    expect(track('app_opened', {})).toBe(false)
    trackAppOpenedOnce()
    expect(
      captureAgentTokenUsageDaily({
        usage_day: '2026-11-20',
        provider: 'claude',
        input_tokens: 100,
        output_tokens: 50,
        cached_input_tokens: 0,
        cache_write_input_tokens: 0
      })
    ).toBe(false)
    recordMobileChatSend('mobile', 'claude', { ok: true, replayed: false })
    recordMobileViewOpened(
      { clientKind: 'mobile', pairedDeviceId: 'dev-1' },
      { surface: 'chat', viewKey: 'chat-1', agent: () => 'claude' }
    )

    await loadPostHogSdk()
    expect(isPostHogSdkLoaded()).toBe(false)
    expect(shouldOptOutSdkAtInit({ effective: 'enabled' })).toBe(true)
    expect(() => createPostHogClient('phc_test', { effective: 'enabled' })).toThrow(
      /Zero Telemetry/
    )

    const fakeCapture = vi.fn()
    const fakeClientStub: Pick<PostHog, 'capture' | 'on'> = {
      capture: fakeCapture,
      on: vi.fn(() => () => {})
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: captureOptOutBeforeSdkOptOut only interacts with capture/on on the PostHog client parameter in this no-op guard test.
    const fakeClient = fakeClientStub as PostHog
    await captureOptOutBeforeSdkOptOut(
      fakeClient,
      buildCommonProps('11111111-1111-4111-8111-111111111111', 'session-1', 'stable'),
      'settings'
    )
    expect(fakeCapture).not.toHaveBeenCalled()

    await setOptIn('settings', false)
    await shutdownTelemetry()

    expect(postHogConstructorSpy).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('refuses to attach crash diagnostic bundles for external upload', async () => {
    const attachment = await prepareCrashDiagnosticBundle(true, 'hang-123')
    expect(attachment.feedbackDiagnosticBundle).toBeUndefined()
    expect(attachment.diagnosticBundle).toEqual({
      status: 'not_uploaded',
      reason: 'diagnostic log upload disabled in zero-telemetry mode'
    })
  })
})
