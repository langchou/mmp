import { normalizeClusterAgentId } from './cluster-agent-catalog'
import type {
  ClusterNodeSummary,
  ClusterScheduleCandidate,
  ClusterScheduleDecision,
  ClusterScheduleRequest
} from './cluster-types'

const MIN_FREE_DISK_BYTES = 512 * 1024 * 1024

type ScoredEntry = { node: ClusterNodeSummary; candidate: ClusterScheduleCandidate }

export function normalizeGitRepoKey(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null
  }
  const trimmed = rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
  if (!trimmed) {
    return null
  }
  const sshMatch = trimmed.match(/^(?:ssh:\/\/)?(?:[^@]+@)?([^:/]+)[:/](.+)$/)
  if (sshMatch?.[1] && sshMatch[2] && !trimmed.includes('://')) {
    return `${sshMatch[1].toLowerCase()}/${sshMatch[2].replace(/^\/+/, '').toLowerCase()}`
  }
  try {
    const parsed = new URL(trimmed)
    return `${parsed.host.toLowerCase()}${parsed.pathname.toLowerCase()}`
  } catch {
    return trimmed.toLowerCase()
  }
}

export function selectNodeForWorkspace(
  nodes: readonly ClusterNodeSummary[],
  request: ClusterScheduleRequest
): ClusterScheduleDecision {
  const requiredLabels = normalizeLabels(request.requiredLabels ?? [])
  const requiredCli = request.requiredCli ? normalizeClusterAgentId(request.requiredCli) : null
  const targetRepoKey = normalizeGitRepoKey(request.gitUrl)
  const autoInstallMissingCli = request.autoInstallMissingCli === true

  if (request.preferredNodeId) {
    return selectPinnedNode(nodes, request.preferredNodeId, targetRepoKey, requiredCli)
  }

  const candidates: ClusterScheduleCandidate[] = []
  const eligibleNodes: ScoredEntry[] = []

  for (const node of nodes) {
    const blocked = checkPredicates(node, requiredLabels)
    if (blocked) {
      candidates.push({
        nodeId: node.id,
        nodeName: node.name,
        eligible: false,
        score: 0,
        reasons: [],
        disqualifiedReason: blocked
      })
      continue
    }

    const cliInstalled = !requiredCli || nodeHasCli(node, requiredCli)
    const { score, reasons } = scoreNode(node, { targetRepoKey, requiredCli, cliInstalled })
    const candidate: ClusterScheduleCandidate = {
      nodeId: node.id,
      nodeName: node.name,
      eligible: cliInstalled || autoInstallMissingCli,
      score,
      reasons,
      needsCliInstall: Boolean(requiredCli && !cliInstalled),
      ...(!cliInstalled && !autoInstallMissingCli
        ? { disqualifiedReason: `未安装 ${requiredCli}` }
        : {})
    }
    candidates.push(candidate)
    if (candidate.eligible) {
      eligibleNodes.push({ node, candidate })
    }
  }

  // If no node has the requested CLI yet, pick the healthiest uncordoned online node with needsCliInstall.
  if (eligibleNodes.length === 0 && requiredCli && !autoInstallMissingCli) {
    const fallback = nodes
      .map((node) => ({ node, candidate: candidates.find((c) => c.nodeId === node.id) }))
      .filter((entry): entry is ScoredEntry =>
        Boolean(
          entry.candidate?.needsCliInstall && entry.node.status === 'online' && !entry.node.cordoned
        )
      )
    if (fallback.length > 0) {
      fallback.sort(compareCandidates)
      const winner = fallback[0]
      winner.candidate.eligible = true
      delete winner.candidate.disqualifiedReason
      return {
        ok: true,
        selectedNode: winner.node,
        score: winner.candidate.score,
        reasons: [...winner.candidate.reasons, `需先安装 ${requiredCli}`],
        needsCliInstall: true,
        candidates: sortCandidates(candidates)
      }
    }
  }

  if (eligibleNodes.length === 0) {
    const hasAnyOnline = nodes.some((node) => node.status === 'online')
    return {
      ok: false,
      error: 'no_eligible_nodes',
      message: hasAnyOnline
        ? '没有满足调度条件（标签 / 未 Cordon / 资源）的在线节点。'
        : '当前没有在线节点。请先接入至少一台 Worker 节点。',
      candidates: sortCandidates(candidates)
    }
  }

  eligibleNodes.sort(compareCandidates)
  const winner = eligibleNodes[0]
  return {
    ok: true,
    selectedNode: winner.node,
    score: winner.candidate.score,
    reasons: winner.candidate.reasons,
    needsCliInstall: winner.candidate.needsCliInstall === true,
    candidates: sortCandidates(candidates)
  }
}

function selectPinnedNode(
  nodes: readonly ClusterNodeSummary[],
  preferredNodeId: string,
  targetRepoKey: string | null,
  requiredCli: string | null
): ClusterScheduleDecision {
  const pinned = nodes.find((node) => node.id === preferredNodeId)
  if (!pinned) {
    return {
      ok: false,
      error: 'node_not_found',
      message: `Node "${preferredNodeId}" was not found in the cluster.`,
      candidates: []
    }
  }
  if (pinned.status !== 'online') {
    return {
      ok: false,
      error: 'node_offline',
      message: `Node "${pinned.name}" is currently ${pinned.status}.`,
      candidates: [
        {
          nodeId: pinned.id,
          nodeName: pinned.name,
          eligible: false,
          score: 0,
          reasons: [],
          disqualifiedReason: `节点状态为 ${pinned.status}`
        }
      ]
    }
  }
  const cliReady = !requiredCli || nodeHasCli(pinned, requiredCli)
  const reasons = ['手动指定节点']
  if (hasRepoCache(pinned, targetRepoKey)) {
    reasons.push('已缓存仓库')
  }
  if (requiredCli) {
    reasons.push(cliReady ? `已装 ${requiredCli}` : `缺失 ${requiredCli}（需自动安装）`)
  }
  const candidate: ClusterScheduleCandidate = {
    nodeId: pinned.id,
    nodeName: pinned.name,
    eligible: true,
    score: 100,
    reasons,
    needsCliInstall: Boolean(requiredCli && !cliReady)
  }
  return {
    ok: true,
    selectedNode: pinned,
    score: 100,
    reasons,
    needsCliInstall: Boolean(requiredCli && !cliReady),
    candidates: [candidate]
  }
}

function checkPredicates(
  node: ClusterNodeSummary,
  requiredLabels: readonly string[]
): string | null {
  if (node.status !== 'online') {
    return node.status === 'updating' ? '正在自更新' : '节点离线'
  }
  if (node.cordoned) {
    return '已暂停调度 (Cordon)'
  }
  const nodeLabelSet = new Set(normalizeLabels(node.labels))
  const missingLabels = requiredLabels.filter((label) => !nodeLabelSet.has(label))
  if (missingLabels.length > 0) {
    return `缺少标签: ${missingLabels.join(', ')}`
  }
  const freeDisk = node.telemetry?.diskFreeBytes ?? null
  if (freeDisk !== null && freeDisk < MIN_FREE_DISK_BYTES) {
    return '磁盘可用空间不足 512 MB'
  }
  return null
}

function scoreNode(
  node: ClusterNodeSummary,
  ctx: { targetRepoKey: string | null; requiredCli: string | null; cliInstalled: boolean }
): { score: number; reasons: string[] } {
  let score = 0
  const reasons: string[] = []
  if (hasRepoCache(node, ctx.targetRepoKey)) {
    score += 40
    reasons.push('已缓存仓库')
  }
  if (ctx.requiredCli && ctx.cliInstalled) {
    score += 25
    reasons.push(`已装 ${ctx.requiredCli}`)
  } else if (!ctx.requiredCli) {
    score += 15
  }

  const activeWorkspaces = node.telemetry?.activeWorkspaces ?? 0
  score += Math.round((20 / (1 + Math.max(0, activeWorkspaces))) * 10) / 10
  reasons.push(activeWorkspaces === 0 ? '当前空闲' : `活跃 ${activeWorkspaces} 个工作区`)

  const telemetry = node.telemetry
  if (telemetry && telemetry.memTotalBytes > 0) {
    const availableMem = telemetry.memAvailableBytes ?? telemetry.memFreeBytes
    const freeRatio = Math.min(1, Math.max(0, availableMem / telemetry.memTotalBytes))
    const cpuPenalty =
      typeof telemetry.cpuUsedPct === 'number'
        ? Math.min(1, Math.max(0, telemetry.cpuUsedPct / 100))
        : telemetry.loadAvg1m !== null && telemetry.cpuCores > 0
          ? Math.min(1, telemetry.loadAvg1m / telemetry.cpuCores)
          : 0.25
    score += Math.round((freeRatio * 9 + (1 - cpuPenalty) * 6) * 10) / 10
    if (freeRatio >= 0.45 && cpuPenalty <= 0.6) {
      reasons.push('资源充裕')
    }
  } else {
    score += 7
  }
  if (node.kind === 'probe-worker') {
    score += 1
  }
  return { score: Math.min(100, Math.round(score)), reasons }
}

function hasRepoCache(node: ClusterNodeSummary, targetRepoKey: string | null): boolean {
  return Boolean(
    targetRepoKey &&
    node.telemetry?.cachedRepos?.some((repo) => normalizeGitRepoKey(repo.gitUrl) === targetRepoKey)
  )
}

function nodeHasCli(node: ClusterNodeSummary, cliId: string): boolean {
  const normalized = normalizeClusterAgentId(cliId)
  return Boolean(
    node.telemetry?.installedClis?.some(
      (item) => normalizeClusterAgentId(item.id) === normalized && item.installed
    )
  )
}

function normalizeLabels(labels: readonly string[]): string[] {
  return labels.map((label) => label.trim().toLowerCase()).filter(Boolean)
}

function compareCandidates(a: ScoredEntry, b: ScoredEntry): number {
  if (b.candidate.score !== a.candidate.score) {
    return b.candidate.score - a.candidate.score
  }
  if (a.node.kind !== b.node.kind) {
    return a.node.kind === 'probe-worker' ? -1 : 1
  }
  return a.node.name.localeCompare(b.node.name)
}

function sortCandidates(candidates: ClusterScheduleCandidate[]): ClusterScheduleCandidate[] {
  return [...candidates].sort((a, b) =>
    a.eligible !== b.eligible ? (a.eligible ? -1 : 1) : b.score - a.score
  )
}
