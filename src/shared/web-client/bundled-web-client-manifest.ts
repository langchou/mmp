import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const WEB_CLIENT_FILES_FILENAME = '.orca-web-client-files.json'

function parseBundledWebClientFiles(raw: string): ReadonlySet<string> {
  const files: unknown = JSON.parse(raw)
  if (
    !Array.isArray(files) ||
    !files.every(
      (file): file is string =>
        typeof file === 'string' &&
        (file === 'web-index.html' || /^(?:assets|cmaps|standard_fonts|wasm)\//.test(file)) &&
        !file.includes('\\') &&
        !file.includes('\0') &&
        file.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..') &&
        !file.endsWith('.map')
    ) ||
    !files.includes('web-index.html')
  ) {
    throw new Error('Invalid bundled web client file manifest')
  }
  return new Set(files)
}

/** Limits HTTP access when desktop and browser assets share one installed directory. */
export function readBundledWebClientFiles(root: string): ReadonlySet<string> | undefined {
  const manifestPath = join(root, WEB_CLIENT_FILES_FILENAME)
  if (!existsSync(manifestPath)) {
    return undefined
  }
  return parseBundledWebClientFiles(readFileSync(manifestPath, 'utf8'))
}

/** Async manifest loader for HTTP listeners so event-loop startup never reads synchronously. */
export async function readBundledWebClientFilesAsync(
  root: string
): Promise<ReadonlySet<string> | undefined> {
  const manifestPath = join(root, WEB_CLIENT_FILES_FILENAME)
  let raw: string
  try {
    raw = await readFile(manifestPath, 'utf8')
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return undefined
    }
    throw error
  }
  return parseBundledWebClientFiles(raw)
}
