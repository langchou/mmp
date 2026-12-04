import { sanitizeCrashReportString } from '../../../shared/crash-reporting/crash-report-redaction'
import type { CrashReportDiagnosticBundle } from '../../../shared/crash-reporting/crash-reporting-diagnostic-bundle'
import type { FeedbackDiagnosticBundleAttachment } from '../../ipc/feedback/feedback-request'
import type { FeedbackSubmitResult } from '../../../shared/feedback/feedback-submit-contract'

export type CrashDiagnosticBundleAttachment = {
  readonly diagnosticBundle: CrashReportDiagnosticBundle
  readonly feedbackDiagnosticBundle?: FeedbackDiagnosticBundleAttachment
}

function formatUnknownError(error: unknown): string {
  return sanitizeCrashReportString(error instanceof Error ? error.message : String(error))
}

// Zero-telemetry invariant: never collect or attach crash diagnostic bundles for external upload.
export async function prepareCrashDiagnosticBundle(
  _includeDiagnosticLogs: boolean,
  _nativeHangCaptureId?: string
): Promise<CrashDiagnosticBundleAttachment> {
  return {
    diagnosticBundle: {
      status: 'not_uploaded',
      reason: 'diagnostic log upload disabled in zero-telemetry mode'
    }
  }
}

export function diagnosticBundleForReportOnlyRetry(
  attachment: CrashDiagnosticBundleAttachment
): CrashReportDiagnosticBundle | undefined {
  const bundle = attachment.feedbackDiagnosticBundle
  if (!bundle) {
    return undefined
  }
  return {
    status: 'not_uploaded',
    reason: 'diagnostic log attachment could not be sent; report retried without logs',
    bundleSubmissionId: bundle.bundleSubmissionId,
    bytes: bundle.bytes,
    spanCount: bundle.spanCount
  }
}

export function resolveSubmittedDiagnosticBundle(
  attachment: CrashDiagnosticBundleAttachment,
  result: FeedbackSubmitResult
): CrashReportDiagnosticBundle {
  const bundle = attachment.feedbackDiagnosticBundle
  if (!bundle) {
    return attachment.diagnosticBundle
  }
  const failure =
    result.diagnosticBundleFailure ??
    (!result.ok ? { status: result.status, error: result.error } : undefined)
  if (!failure) {
    return attachment.diagnosticBundle
  }
  return {
    status: 'not_uploaded',
    reason: `diagnostic log attachment failed: ${formatUnknownError(failure.error)}`,
    bundleSubmissionId: bundle.bundleSubmissionId,
    bytes: bundle.bytes,
    spanCount: bundle.spanCount
  }
}
