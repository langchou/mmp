import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { nativeChatShowsCiResultLines } from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { useAppStore } from '../../../store/index'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { matchesSettingsSearch } from '../search/settings-search'
import {
  getChatTurnActivityEntriesByKey,
  getChatTurnActivityTitle
} from './chat-turn-activity-search'
import { useTranslate } from '../../../i18n/use-translate'

/** What a turn did, shown under its reply: each switch also has a Hide on its card. */
export function ChatTurnActivitySetting({
  settings,
  updateSettings,
  forceVisible = false
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  forceVisible?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const query = useAppStore((state) => state.settingsSearchQuery)
  const entries = getChatTurnActivityEntriesByKey()
  const visibleEntries = [entries.openedPullRequests, entries.ciResultLines]
  if (!forceVisible && !matchesSettingsSearch(query, visibleEntries)) {
    return null
  }
  const openedPullRequestsShown = settings.nativeChatOpenedPullRequests !== false
  const ciResultLinesShown = nativeChatShowsCiResultLines(settings)
  return (
    <SettingsGroup id="chat-turn-activity" title={getChatTurnActivityTitle(t)}>
      <SearchableSetting
        {...entries.openedPullRequests}
        id={entries.openedPullRequests.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
      >
        <SettingsSwitchRow
          label={entries.openedPullRequests.title}
          description={entries.openedPullRequests.description}
          checked={openedPullRequestsShown}
          ariaLabel={entries.openedPullRequests.title}
          onChange={() =>
            updateSettings({ nativeChatOpenedPullRequests: !openedPullRequestsShown })
          }
        />
      </SearchableSetting>
      <SearchableSetting
        {...entries.ciResultLines}
        id={entries.ciResultLines.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
      >
        <SettingsSwitchRow
          label={entries.ciResultLines.title}
          description={entries.ciResultLines.description}
          checked={ciResultLinesShown}
          ariaLabel={entries.ciResultLines.title}
          onChange={() => updateSettings({ nativeChatCiResultLines: !ciResultLinesShown })}
        />
      </SearchableSetting>
    </SettingsGroup>
  )
}
