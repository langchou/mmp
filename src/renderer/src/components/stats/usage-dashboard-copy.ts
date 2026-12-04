import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

export type UsageDashboardCopy = {
  backToTasks: string
  pageTitle: string
  overviewTab: string
  weeklyQuota: string
  sessionQuota: string
  cacheEfficiency: string
  tokenUtilization: string
  remaining: string
  cached: string
  usedPrefix: string
  uncachedPrefix: string
  recent1dTokens: string
  recent30dTokens: string
  allTimeTokens: string
  account: string
  credits: string
  quotaResets: string
  sessionsCount: string
  activeDays: string
  estimatedCost: string
  tokenVolume: string
  last30Days: string
  last1Day: string
  estimatedValue: string
  dailyTokensUnit: string
  tokenActivity: string
  modeDaily: string
  modeWeekly: string
  modeCumulative: string
  updatedAtPrefix: string
  notScannedYet: string
  weeklyCapsulePrefix: string
  providersCapsulePrefix: string
  resetTimesSuffix: string
  toggleSummary: string
}

const ZH_COPY: UsageDashboardCopy = {
  backToTasks: '返回任务',
  pageTitle: '用量统计',
  overviewTab: '总览',
  weeklyQuota: '每周额度',
  sessionQuota: '会话额度',
  cacheEfficiency: '缓存复用率',
  tokenUtilization: '输出占比',
  remaining: '剩余',
  cached: '命中',
  usedPrefix: '已用',
  uncachedPrefix: '新输入',
  recent1dTokens: '近 1 天 Tokens',
  recent30dTokens: '30 天 Tokens',
  allTimeTokens: '累计 Tokens',
  account: '账户',
  credits: '积分',
  quotaResets: '额度重置',
  sessionsCount: '会话数',
  activeDays: '活跃天数',
  estimatedCost: '成本估算',
  tokenVolume: 'Token 吞吐',
  last30Days: '近 30 天',
  last1Day: '近 1 天',
  estimatedValue: '估算值',
  dailyTokensUnit: '当日总量',
  tokenActivity: 'Token 活动',
  modeDaily: '每天',
  modeWeekly: '每周',
  modeCumulative: '累计',
  updatedAtPrefix: '更新于',
  notScannedYet: '尚未扫描',
  weeklyCapsulePrefix: '周额度',
  providersCapsulePrefix: '缓存复用',
  resetTimesSuffix: '次',
  toggleSummary: '展开或收起活动概览'
}

const EN_COPY: UsageDashboardCopy = {
  backToTasks: 'Back',
  pageTitle: 'Usage Statistics',
  overviewTab: 'Overview',
  weeklyQuota: 'Weekly quota',
  sessionQuota: 'Session quota',
  cacheEfficiency: 'Cache efficiency',
  tokenUtilization: 'Output share',
  remaining: 'remaining',
  cached: 'cached',
  usedPrefix: 'Used',
  uncachedPrefix: 'New input',
  recent1dTokens: '1d Tokens',
  recent30dTokens: '30d Tokens',
  allTimeTokens: 'All-time Tokens',
  account: 'Account',
  credits: 'Credits',
  quotaResets: 'Quota resets',
  sessionsCount: 'Sessions',
  activeDays: 'Active days',
  estimatedCost: 'Estimated cost',
  tokenVolume: 'Token volume',
  last30Days: 'Last 30 days',
  last1Day: 'Last 1 day',
  estimatedValue: 'Estimated',
  dailyTokensUnit: 'Daily total',
  tokenActivity: 'Token activity',
  modeDaily: 'Daily',
  modeWeekly: 'Weekly',
  modeCumulative: 'Total',
  updatedAtPrefix: 'Updated',
  notScannedYet: 'Not scanned yet',
  weeklyCapsulePrefix: 'Weekly quota',
  providersCapsulePrefix: 'Cache reuse',
  resetTimesSuffix: 'x',
  toggleSummary: 'Toggle activity summary'
}

export function getUsageDashboardCopy(intlLocale: string): UsageDashboardCopy {
  return intlLocale.toLowerCase().startsWith('zh') ? ZH_COPY : EN_COPY
}

export function formatResetCountdown(
  resetsAt: number | null | undefined,
  resetDescription: string | null | undefined,
  intlLocale: string,
  shortForm = false
): string | null {
  const isZh = intlLocale.toLowerCase().startsWith('zh')
  if (typeof resetsAt === 'number' && resetsAt > Date.now()) {
    const diffMs = Math.max(0, resetsAt - Date.now())
    const totalHours = Math.floor(diffMs / 3_600_000)
    const days = Math.floor(totalHours / 24)
    const hours = totalHours % 24
    const minutes = Math.max(1, Math.floor((diffMs % 3_600_000) / 60_000))
    if (days > 0) {
      if (shortForm) {
        return isZh ? `${days}天重置` : `resets in ${days}d`
      }
      return isZh ? `${days}天 ${hours}时重置` : `Resets in ${days}d ${hours}h`
    }
    if (hours > 0) {
      return isZh ? `${hours}时 ${minutes}分重置` : `Resets in ${hours}h ${minutes}m`
    }
    return isZh ? `${minutes}分重置` : `Resets in ${minutes}m`
  }
  if (resetDescription && resetDescription.trim().length > 0) {
    return resetDescription
  }
  return null
}

export function formatClockTimestamp(timestamp: number | null, intlLocale: string): string {
  const copy = getUsageDashboardCopy(intlLocale)
  if (!timestamp) {
    return copy.notScannedYet
  }
  const time = new Date(timestamp).toLocaleTimeString(intlLocale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
  return `${copy.updatedAtPrefix} ${time}`
}

export function formatPlanTierName(
  rateLimit: ProviderRateLimits | null | undefined,
  fallbackTier: string
): string {
  const raw = rateLimit?.planType?.trim()
  if (!raw) {
    return fallbackTier
  }
  if (raw.toLowerCase() === 'pro') {
    return 'Pro'
  }
  if (raw.toLowerCase() === 'plus') {
    return 'Plus'
  }
  if (raw.toLowerCase() === 'max') {
    return 'Max'
  }
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

export function summarizeRecentDayTokens<T extends { day: string }>(
  daily: readonly T[],
  getTokens: (entry: T) => number
): { last1dTokens: number; last30dTokens: number } {
  if (daily.length === 0) {
    return { last1dTokens: 0, last30dTokens: 0 }
  }
  const sorted = [...daily].sort((a, b) => a.day.localeCompare(b.day))
  const latest = sorted.at(-1)
  const last1dTokens = latest ? getTokens(latest) : 0
  const recent30 = sorted.slice(-30)
  const last30dTokens = recent30.reduce((sum, entry) => sum + getTokens(entry), 0)
  return { last1dTokens, last30dTokens }
}
