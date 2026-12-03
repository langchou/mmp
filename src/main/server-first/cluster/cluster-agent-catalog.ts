import {
  AGENT_SESSION_SETUP_COMMANDS,
  agentSessionInstallCommand
} from '../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import type { ClusterAgentCatalogEntry } from './cluster-types'

type AgentCatalogSeed = {
  id: string
  name: string
  binary: string
  versionArgs?: readonly string[]
  posixUpgradeCommand: string | null
  windowsUpgradeCommand?: string | null
  category: 'primary' | 'ecosystem'
}

const AGENT_SEEDS: readonly AgentCatalogSeed[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    binary: 'claude',
    posixUpgradeCommand: 'claude update',
    windowsUpgradeCommand: 'claude update',
    category: 'primary'
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    binary: 'codex',
    posixUpgradeCommand: 'codex update || npm install -g @openai/codex@latest',
    windowsUpgradeCommand: 'codex update',
    category: 'primary'
  },
  {
    id: 'antigravity',
    name: 'Antigravity (agy)',
    binary: 'agy',
    posixUpgradeCommand: 'agy update',
    windowsUpgradeCommand: 'agy update',
    category: 'primary'
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    binary: 'opencode',
    posixUpgradeCommand: 'opencode upgrade',
    category: 'ecosystem'
  },
  {
    id: 'cursor',
    name: 'Cursor Agent',
    binary: 'cursor-agent',
    posixUpgradeCommand: 'cursor-agent update',
    category: 'ecosystem'
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    binary: 'copilot',
    posixUpgradeCommand: 'copilot update',
    category: 'ecosystem'
  },
  {
    id: 'kimi',
    name: 'Kimi Code',
    binary: 'kimi',
    posixUpgradeCommand: 'kimi update --yes',
    category: 'ecosystem'
  },
  {
    id: 'goose',
    name: 'Goose',
    binary: 'goose',
    posixUpgradeCommand: 'goose update',
    category: 'ecosystem'
  },
  {
    id: 'qwen-code',
    name: 'Qwen Code',
    binary: 'qwen',
    posixUpgradeCommand: 'qwen update || npm install -g @qwen-code/qwen-code@latest',
    category: 'ecosystem'
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy',
    binary: 'codebuddy',
    posixUpgradeCommand: 'codebuddy update || npm install -g @tencent-ai/codebuddy-code@latest',
    category: 'ecosystem'
  },
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    binary: 'dsh',
    posixUpgradeCommand: 'npm install -g @deepseek-ai/dsh@latest',
    category: 'ecosystem'
  },
  {
    id: 'kilo',
    name: 'Kilo CLI',
    binary: 'kilo',
    posixUpgradeCommand: 'kilo upgrade',
    category: 'ecosystem'
  },
  {
    id: 'droid',
    name: 'Droid',
    binary: 'droid',
    posixUpgradeCommand: 'curl -fsSL https://app.factory.ai/cli | sh',
    category: 'ecosystem'
  },
  {
    id: 'cline',
    name: 'Cline',
    binary: 'cline',
    posixUpgradeCommand: 'npm install -g cline@latest',
    category: 'ecosystem'
  },
  {
    id: 'aug',
    name: 'Auggie',
    binary: 'auggie',
    posixUpgradeCommand: 'npm install -g @augmentcode/auggie@latest',
    category: 'ecosystem'
  },
  {
    id: 'grok',
    name: 'Grok CLI',
    binary: 'grok',
    posixUpgradeCommand: 'grok update',
    category: 'ecosystem'
  },
  {
    id: 'kiro',
    name: 'Kiro CLI',
    binary: 'kiro-cli',
    posixUpgradeCommand: 'curl -fsSL https://cli.kiro.dev/install | bash',
    category: 'ecosystem'
  },
  {
    id: 'hermes',
    name: 'Hermes Agent',
    binary: 'hermes',
    posixUpgradeCommand: 'hermes update',
    category: 'ecosystem'
  },
  {
    id: 'devin',
    name: 'Devin CLI',
    binary: 'devin',
    posixUpgradeCommand: 'curl -fsSL https://cli.devin.ai/install.sh | bash',
    category: 'ecosystem'
  },
  {
    id: 'mimo-code',
    name: 'MiMo Code',
    binary: 'mimo',
    posixUpgradeCommand: 'mimo upgrade',
    category: 'ecosystem'
  }
]

const AGENT_ALIAS_MAP: Record<string, string> = {
  agy: 'antigravity',
  'claude-code': 'claude',
  auggie: 'aug',
  qwen: 'qwen-code'
}

const CATALOG: readonly ClusterAgentCatalogEntry[] = AGENT_SEEDS.map((seed) => {
  const posixInstallCommand = agentSessionInstallCommand(seed.id, 'linux')
  const windowsInstallCommand = agentSessionInstallCommand(seed.id, 'win32')
  // Fall back to npm install if no setup-command entry defines an installer for grok.
  const hasSetup = AGENT_SESSION_SETUP_COMMANDS.some((entry) => entry.agent === seed.id)
  const effectivePosixInstall =
    posixInstallCommand ??
    (seed.id === 'grok' && hasSetup ? 'npm install -g @xai-official/grok' : null)
  return {
    id: seed.id,
    name: seed.name,
    binary: seed.binary,
    versionArgs: seed.versionArgs ?? ['--version'],
    posixInstallCommand: effectivePosixInstall,
    windowsInstallCommand,
    posixUpgradeCommand: seed.posixUpgradeCommand,
    windowsUpgradeCommand: seed.windowsUpgradeCommand ?? seed.posixUpgradeCommand,
    category: seed.category
  }
})

const CATALOG_BY_ID = new Map(CATALOG.map((entry) => [entry.id, entry]))

export function listClusterAgentCatalog(): readonly ClusterAgentCatalogEntry[] {
  return CATALOG
}

export function normalizeClusterAgentId(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  return AGENT_ALIAS_MAP[trimmed] ?? trimmed
}

export function getClusterAgentCatalogEntry(agentId: string): ClusterAgentCatalogEntry | null {
  return CATALOG_BY_ID.get(normalizeClusterAgentId(agentId)) ?? null
}

export function resolveAgentCommandForPlatform(
  entry: ClusterAgentCatalogEntry,
  action: 'install' | 'upgrade',
  platform: NodeJS.Platform
): string | null {
  if (platform === 'win32') {
    return action === 'install' ? entry.windowsInstallCommand : entry.windowsUpgradeCommand
  }
  return action === 'install' ? entry.posixInstallCommand : entry.posixUpgradeCommand
}
