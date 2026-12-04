import { runProcess } from '@orca/process-host'
import { access, readFile, statfs } from 'node:fs/promises'
import os from 'node:os'

const CPU_SAMPLE_WINDOW_MS = 200

function readCpuTotals(): { idle: number; total: number } {
  const cpus = os.cpus()
  let idle = 0
  let total = 0
  for (const cpu of cpus) {
    idle += cpu.times.idle
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq
  }
  return { idle, total }
}

export async function sampleCpuUsedPct(windowMs = CPU_SAMPLE_WINDOW_MS): Promise<number | null> {
  const start = readCpuTotals()
  if (start.total <= 0) {
    return null
  }
  await new Promise((resolve) => setTimeout(resolve, windowMs))
  const end = readCpuTotals()
  const totalDelta = end.total - start.total
  const idleDelta = end.idle - start.idle
  if (totalDelta <= 0) {
    return null
  }
  const used = ((totalDelta - idleDelta) / totalDelta) * 100
  return Math.round(Math.min(100, Math.max(0, used)) * 10) / 10
}

export function parseDarwinVmStatAvailableBytes(stdout: string): number | null {
  const pageSizeMatch = stdout.match(/page size of (\d+) bytes/i)
  const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 4096
  if (!Number.isFinite(pageSize) || pageSize <= 0) {
    return null
  }
  const readPages = (label: string): number => {
    const match = stdout.match(new RegExp(`${label}:\\s+(\\d+)\\.?`, 'i'))
    return match ? Number(match[1]) : 0
  }
  const free = readPages('Pages free')
  const inactive = readPages('Pages inactive')
  const speculative = readPages('Pages speculative')
  const pages = free + inactive + speculative
  return Number.isFinite(pages) && pages > 0 ? pages * pageSize : null
}

export function parseLinuxMeminfoAvailableBytes(content: string): number | null {
  const availMatch = content.match(/^MemAvailable:\s+(\d+)\s+kB/m)
  if (availMatch) {
    return Number(availMatch[1]) * 1024
  }
  return null
}

export async function readMemoryMetrics(): Promise<{
  totalBytes: number
  availableBytes: number
  usedBytes: number
}> {
  const totalBytes = os.totalmem()
  let availableBytes = os.freemem()

  if (process.platform === 'darwin') {
    try {
      const result = await runProcess({ program: 'vm_stat', args: [], timeoutMs: 2_000 })
      const parsed =
        result.code === 0 && !result.timedOut
          ? parseDarwinVmStatAvailableBytes(result.stdout)
          : null
      if (parsed !== null) {
        availableBytes = Math.min(totalBytes, Math.max(availableBytes, parsed))
      }
    } catch {
      // Fall back to os.freemem().
    }
  } else if (process.platform === 'linux') {
    try {
      const meminfo = await readFile('/proc/meminfo', 'utf8')
      const parsed = parseLinuxMeminfoAvailableBytes(meminfo)
      if (parsed !== null) {
        availableBytes = Math.min(totalBytes, Math.max(0, parsed))
      }
    } catch {
      // Fall back to os.freemem().
    }
  }

  const clampedAvailable = Math.min(totalBytes, Math.max(0, availableBytes))
  return {
    totalBytes,
    availableBytes: clampedAvailable,
    usedBytes: Math.max(0, totalBytes - clampedAvailable)
  }
}

export async function readDiskMetrics(targetDir: string): Promise<{
  totalBytes: number | null
  freeBytes: number | null
  usedBytes: number | null
  mountPath: string
}> {
  const probePath = await access(targetDir).then(
    () => targetDir,
    () => os.homedir()
  )
  try {
    const stats = await statfs(probePath)
    const blockSize = Number(stats.bsize)
    const total = Number(stats.blocks) * blockSize
    const free = Number(stats.bavail) * blockSize
    const totalBytes = Number.isFinite(total) ? total : null
    const freeBytes = Number.isFinite(free) ? free : null
    const usedBytes =
      totalBytes !== null && freeBytes !== null ? Math.max(0, totalBytes - freeBytes) : null
    return { totalBytes, freeBytes, usedBytes, mountPath: probePath }
  } catch {
    return { totalBytes: null, freeBytes: null, usedBytes: null, mountPath: probePath }
  }
}
