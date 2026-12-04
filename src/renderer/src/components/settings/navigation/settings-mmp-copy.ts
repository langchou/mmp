import { i18n } from '@/i18n/i18n'

function isChineseLocale(localeHint?: string, sampleText?: string): boolean {
  const candidate = (localeHint ?? i18n.language ?? '').toLowerCase()
  if (candidate.startsWith('zh')) {
    return true
  }
  return sampleText ? /[\u4e00-\u9fff]/.test(sampleText) : false
}

export function resolveBackToWorkbenchLabel(intlLocale: string, fallback: string): string {
  if (isChineseLocale(intlLocale, fallback)) {
    return '返回工作台'
  }
  return fallback === 'Back to app' ? 'Back to workbench' : fallback
}

export function resolveRemoteRuntimeServersTitle(fallback: string): string {
  return isChineseLocale(undefined, fallback) ? 'MMP 远程节点' : 'MMP Runtime Servers'
}

export function resolveRemoteRuntimeServersDescription(
  isWebClient: boolean,
  fallback: string
): string {
  if (isChineseLocale(undefined, fallback)) {
    return isWebClient
      ? '连接并管理已配对的 MMP 远程运行时节点。'
      : '从当前工作台连接并管理远程机器上的 MMP 节点。'
  }
  return isWebClient ? 'Connect to and manage paired MMP runtime servers.' : fallback
}
