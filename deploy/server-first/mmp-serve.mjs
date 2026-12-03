#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { constants as osConstants } from 'node:os'
import process from 'node:process'
import {
  formatStartupBanner,
  MMP_SERVE_USAGE,
  resolveServeConfig,
  validateBuildArtifacts
} from './mmp-serve-config.mjs'

function main() {
  let config
  try {
    config = resolveServeConfig({
      argv: process.argv.slice(2),
      env: process.env,
      cwd: process.cwd()
    })
  } catch (error) {
    console.error(`[MMP Server] ${error instanceof Error ? error.message : String(error)}`)
    process.exit(2)
  }

  if (config.help) {
    process.stdout.write(`${MMP_SERVE_USAGE}\n`)
    process.exit(0)
  }

  const artifacts = validateBuildArtifacts(config)
  if (!artifacts.ok) {
    console.error('[MMP Server] Missing required build artifacts:')
    for (const file of artifacts.missing) {
      console.error(`  - ${file}`)
    }
    console.error('\nBuild them from the repository root before launching:')
    console.error(`  ${artifacts.buildCommand}`)
    process.exit(1)
  }

  mkdirSync(config.dataDir, { recursive: true })
  console.log(formatStartupBanner(config))

  const child = spawn(process.execPath, config.orcadArgs, {
    env: config.childEnv,
    stdio: 'inherit'
  })

  const forwardSignal = (signal) => {
    if (!child.killed && child.exitCode === null && child.signalCode === null) {
      child.kill(signal)
    }
  }

  const onSigint = () => forwardSignal('SIGINT')
  const onSigterm = () => forwardSignal('SIGTERM')

  process.on('SIGINT', onSigint)
  process.on('SIGTERM', onSigterm)

  const cleanup = () => {
    process.off('SIGINT', onSigint)
    process.off('SIGTERM', onSigterm)
  }

  child.once('error', (error) => {
    cleanup()
    console.error(`[MMP Server] Failed to start runtime: ${error.message}`)
    process.exit(1)
  })

  child.once('exit', (code, signal) => {
    cleanup()
    if (code !== null) {
      process.exit(code)
    }
    const signalNumber = signal ? osConstants.signals[signal] : undefined
    process.exit(signalNumber ? 128 + signalNumber : 1)
  })
}

main()
