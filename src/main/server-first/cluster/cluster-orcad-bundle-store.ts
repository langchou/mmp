import { runProcess } from '@orca/process-host'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  isNodeRuntimeTarget,
  nodeRuntimeAsset,
  type NodeRuntimeTarget
} from '../../../shared/node-runtime/node-runtime-pin'
import {
  ORCAD_NODE_RUNTIME_MARKER_FILENAME,
  ORCAD_SERVER_TARGET_FILENAME,
  ORCAD_TEMPLATE_TARGETS_DIR,
  ORCAD_VERSION_FILENAME
} from '../../../shared/remote-runtime/orcad-distribution/orcad-artifacts'
import { assembleOrcadArtifact } from '../../orcad/artifact-slots/orcad-artifact-materializer'

export type ResolvedOrcadBundle = {
  target: NodeRuntimeTarget
  version: string
  archivePath: string
  sha256: string
  sizeBytes: number
  runtimeNodeSha256: string | null
}

const bundleCache = new Map<string, ResolvedOrcadBundle>()
const inflightBundleBuilds = new Map<string, Promise<ResolvedOrcadBundle | null>>()

const fileExists = (filePath: string): Promise<boolean> =>
  access(filePath).then(
    () => true,
    () => false
  )

const readTrimmed = (filePath: string): Promise<string | null> =>
  readFile(filePath, 'utf8').then(
    (text) => text.trim() || null,
    () => null
  )

async function resolveLocalOrcadDir(env: NodeJS.ProcessEnv): Promise<string | null> {
  const candidates = [env.MMP_ORCAD_DIR, path.resolve(process.cwd(), 'out/orcad'), '/app/out/orcad']
  for (const dir of candidates) {
    if (dir && (await fileExists(path.join(dir, 'orcad.js')))) {
      return dir
    }
  }
  return null
}

export async function detectLocalOrcadTarget(
  env: NodeJS.ProcessEnv = process.env
): Promise<NodeRuntimeTarget | null> {
  const localDir = await resolveLocalOrcadDir(env)
  const target = localDir
    ? await readTrimmed(path.join(localDir, ORCAD_SERVER_TARGET_FILENAME))
    : null
  return target && isNodeRuntimeTarget(target) ? target : null
}

export async function resolveOrcadBundleForTarget(
  target: NodeRuntimeTarget,
  env: NodeJS.ProcessEnv = process.env
): Promise<ResolvedOrcadBundle | null> {
  const bundlesDir = env.MMP_ORCAD_BUNDLES_DIR?.trim()
  if (bundlesDir) {
    for (const name of [`orcad-${target}.tar.gz`, `${target}.tar.gz`]) {
      const archivePath = path.join(bundlesDir, name)
      if (await fileExists(archivePath)) {
        const [info, sha256] = await Promise.all([stat(archivePath), hashFileSha256(archivePath)])
        return {
          target,
          version: `staged-${sha256.slice(0, 12)}`,
          archivePath,
          sha256,
          sizeBytes: info.size,
          runtimeNodeSha256: nodeRuntimeAsset(target)?.executableSha256 ?? null
        }
      }
    }
  }
  const cacheKey = `${target}::${env.MMP_ORCAD_DIR ?? ''}::${env.ORCA_ORCAD_TEMPLATE_PATH ?? ''}`
  const inflight = inflightBundleBuilds.get(cacheKey)
  if (inflight) {
    return inflight
  }
  const pending = buildOrReuseBundleArchive(target, env).finally(() => {
    inflightBundleBuilds.delete(cacheKey)
  })
  inflightBundleBuilds.set(cacheKey, pending)
  return pending
}

async function buildOrReuseBundleArchive(
  target: NodeRuntimeTarget,
  env: NodeJS.ProcessEnv
): Promise<ResolvedOrcadBundle | null> {
  const cacheDir = path.join(os.tmpdir(), 'mmp-orcad-bundle-cache')
  const sourceDir = await resolveSourceSlotDir(target, cacheDir, env)
  if (!sourceDir) {
    return null
  }
  const [versionRaw, runtimeNodeSha256] = await Promise.all([
    readTrimmed(path.join(sourceDir, ORCAD_VERSION_FILENAME)),
    readTrimmed(path.join(sourceDir, ORCAD_NODE_RUNTIME_MARKER_FILENAME))
  ])
  const version = versionRaw ?? 'dev'
  const safeKey = `${target}-${version.replace(/[^a-zA-Z0-9._-]+/g, '_')}`
  const cached = bundleCache.get(safeKey)
  if (cached && (await fileExists(cached.archivePath))) {
    return cached
  }
  await mkdir(cacheDir, { recursive: true })
  const archivePath = path.join(cacheDir, `orcad-${safeKey}.tar.gz`)
  const tmpPath = `${archivePath}.tmp-${process.pid}-${randomUUID()}`
  try {
    const tarResult = await runProcess({
      program: 'tar',
      args: ['-czf', tmpPath, '-C', sourceDir, '.'],
      timeoutMs: 120_000
    })
    if (tarResult.timedOut || tarResult.code !== 0) {
      throw new Error(
        tarResult.stderr.trim() || `tar failed with code ${String(tarResult.code ?? 'timeout')}`
      )
    }
    await rename(tmpPath, archivePath)
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw error
  }
  const [info, sha256] = await Promise.all([stat(archivePath), hashFileSha256(archivePath)])
  const entry: ResolvedOrcadBundle = {
    target,
    version,
    archivePath,
    sha256,
    sizeBytes: info.size,
    runtimeNodeSha256
  }
  bundleCache.set(safeKey, entry)
  return entry
}

async function resolveSourceSlotDir(
  target: NodeRuntimeTarget,
  cacheDir: string,
  env: NodeJS.ProcessEnv
): Promise<string | null> {
  const localDir = await resolveLocalOrcadDir(env)
  if (
    localDir &&
    (await readTrimmed(path.join(localDir, ORCAD_SERVER_TARGET_FILENAME))) === target
  ) {
    return localDir
  }
  const templateDirs = [
    env.ORCA_ORCAD_TEMPLATE_PATH,
    path.resolve(process.cwd(), 'out/orcad-template'),
    '/app/out/orcad-template'
  ]
  for (const dir of templateDirs) {
    const marker = dir
      ? path.join(dir, ORCAD_TEMPLATE_TARGETS_DIR, target, ORCAD_SERVER_TARGET_FILENAME)
      : null
    if (dir && marker && (await fileExists(marker))) {
      return assembleOrcadArtifact({
        templateDir: dir,
        cacheRoot: path.join(cacheDir, 'slots'),
        target
      })
    }
  }
  return null
}

function hashFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(filePath)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}
