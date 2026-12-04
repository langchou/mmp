import { Server } from 'lucide-react'
import type { RepoIcon } from '../../../../../shared/repository/appearance/repo-icon'
import type { GitHubRepositoryIdentity } from '../../../../../shared/github/repositories/repository-identity'
import type { SettingsNavIcon } from './settings-navigation-types'
import { RepoIconGlyph } from '../../repo/repo-icon'
import { RepoForkIndicator } from '../../repo/repo-fork-indicator'
import { useTranslate } from '@/i18n/use-translate'

export type RepoNavSectionItem = {
  id: string
  title: string
  icon: SettingsNavIcon
  badgeColor?: string
  isRemote?: boolean
  repoIcon?: RepoIcon | null
  upstream?: GitHubRepositoryIdentity | null
}

export function SettingsSidebarProjectList({
  repoSections,
  activeSectionId,
  navItemClassName,
  onSelectSection
}: {
  repoSections: readonly RepoNavSectionItem[]
  activeSectionId: string
  navItemClassName: (isActive: boolean) => string
  onSelectSection: (sectionId: string) => void
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <div className="space-y-1.5">
      <p className="px-3.5 text-[11px] font-medium tracking-wider text-muted-foreground/75 uppercase">
        {t('auto.components.settings.SettingsSidebar.5c9669ff9c', 'Projects')}
      </p>

      {repoSections.length > 0 ? (
        <div className="space-y-1">
          {repoSections.map((section) => {
            const isActive = activeSectionId === section.id
            return (
              <button
                key={section.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                data-current={isActive ? 'true' : undefined}
                onClick={() => onSelectSection(section.id)}
                className={navItemClassName(isActive)}
              >
                <RepoIconGlyph
                  repoIcon={section.repoIcon}
                  color={section.badgeColor}
                  className="size-4 shrink-0 text-muted-foreground"
                  iconClassName="size-3.5"
                />
                <span className="truncate">{section.title}</span>
                <RepoForkIndicator upstream={section.upstream} />
                {section.isRemote ? (
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-secondary/75 px-2 py-0.5 text-2xs text-muted-foreground">
                    <Server className="size-3" />
                    {t('auto.components.settings.SettingsSidebar.e0900f83e7', 'SSH')}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      ) : (
        <p className="px-3.5 text-xs text-muted-foreground">
          {t('auto.components.settings.SettingsSidebar.df38d612b7', 'No projects added yet.')}
        </p>
      )}
    </div>
  )
}
