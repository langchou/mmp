import type { PreloadApi } from '../../../../../preload/api-types'
import { noopUnsubscribe } from '../web-storage'

// Self-hosted web mode quietly suppresses external star prompts and desktop hook consent dialogs.
export function createWebStarNagApi(): Partial<PreloadApi> {
  return {
    starNag: {
      onShow: () => noopUnsubscribe,
      onHide: () => noopUnsubscribe,
      dismiss: () => Promise.resolve(),
      later: () => Promise.resolve(),
      complete: () => Promise.resolve(),
      disable: () => Promise.resolve(),
      openWeb: () => Promise.resolve(),
      starOrca: () => Promise.resolve(false),
      forceShow: () => Promise.resolve(),
      agentValueMoment: () => Promise.resolve({ status: 'skipped' as const }),
      showAgentValueMoment: () => Promise.resolve(),
      onboardingCompleted: () => Promise.resolve()
    },
    agentHookConsent: {
      offer: () => Promise.resolve({ ask: false, agents: [], configPath: '' }),
      decide: () => Promise.resolve([]),
      statuses: () => Promise.resolve([])
    }
  }
}
