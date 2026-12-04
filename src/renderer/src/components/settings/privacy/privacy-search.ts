import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

export const PRIVACY_SETTING_ANCHORS = {
  overview: 'privacy-overview',
  usageData: 'privacy-usage-data',
  diagnostics: 'privacy-diagnostics'
} as const

export const getPrivacyPaneSearchEntries = createLocalizedCatalog(() => [
  {
    targetSectionId: PRIVACY_SETTING_ANCHORS.overview,
    title: translate('mmp.privacy.heroTitle', 'Zero Telemetry Enforced'),
    description: translate(
      'mmp.privacy.heroDescription',
      'MMP runs strictly in self-hosted, local-only mode. No usage analytics, telemetry pings, or crash reports are ever transmitted to external servers.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.privacy.search.10124159f1', 'privacy'),
      ...translateSearchKeyword('auto.components.settings.privacy.search.77d3180def', 'telemetry'),
      ...translateSearchKeyword('auto.components.settings.privacy.search.4104f6f0f3', 'analytics'),
      ...translateSearchKeyword('auto.components.settings.privacy.search.79c319948b', 'usage'),
      ...translateSearchKeyword('auto.components.settings.privacy.search.3922051573', 'data'),
      ...translateSearchKeyword('auto.components.settings.privacy.search.2b5a5c312f', 'posthog'),
      ...translateSearchKeyword('mmp.privacy.searchZeroTelemetry', 'zero telemetry')
    ]
  },
  {
    targetSectionId: PRIVACY_SETTING_ANCHORS.usageData,
    title: translate('mmp.privacy.analyticsTitle', 'Usage analytics & telemetry'),
    description: translate(
      'mmp.privacy.analyticsDescription',
      'Analytics SDKs such as PostHog are permanently disabled at build and runtime. Saved settings or environment flags cannot re-enable tracking.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.privacy.search.77d3180def', 'telemetry'),
      ...translateSearchKeyword('auto.components.settings.privacy.search.4104f6f0f3', 'analytics'),
      ...translateSearchKeyword('auto.components.settings.privacy.search.2b5a5c312f', 'posthog'),
      ...translateSearchKeyword('mmp.privacy.searchZeroTelemetry', 'zero telemetry')
    ]
  },
  {
    targetSectionId: PRIVACY_SETTING_ANCHORS.diagnostics,
    title: translate('mmp.privacy.crashTitle', 'Crash dumps & diagnostic logs'),
    description: translate(
      'mmp.privacy.crashDescription',
      'Crash recovery files and diagnostic traces stay strictly on this host for local troubleshooting. External upload endpoints are disabled.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.privacy.search.c0494ff48a',
        'diagnostics'
      ),
      ...translateSearchKeyword('auto.components.settings.privacy.search.10124159f1', 'privacy')
    ]
  }
])
