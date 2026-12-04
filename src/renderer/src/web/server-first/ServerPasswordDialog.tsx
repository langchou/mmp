import { useState, type FormEvent } from 'react'
import { KeyRound, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { changeServerAdminPassword, ServerAuthClientError } from './server-auth-client'
import { notifyMmpServerSessionExpired, useMmpServerAuth } from './server-bootstrap'

const MIN_LEN = 6
type FieldKey = 'current' | 'next' | 'confirm'
export type ServerPasswordDialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

function formatError(err: unknown, t: Translate): string {
  if (err instanceof ServerAuthClientError) {
    if (err.status === 401) {
      return t('mmp.shell.passwordDialog.errorCurrentIncorrect', 'Current password is incorrect.')
    }
    if (err.status === 429) {
      return err.retryAfterSeconds
        ? t(
            'mmp.shell.passwordDialog.errorRateLimitedWithWait',
            'Too many attempts. Please try again in {{seconds}}s.',
            { seconds: err.retryAfterSeconds }
          )
        : t(
            'mmp.shell.passwordDialog.errorRateLimited',
            'Too many attempts. Please try again later.'
          )
    }
    if (err.status === 400) {
      return (
        err.message ||
        t('mmp.shell.passwordDialog.errorInvalid', 'Password does not meet server requirements.')
      )
    }
    return err.status === 0
      ? t('mmp.shell.passwordDialog.errorUnreachable', 'Unable to reach the MMP server.')
      : err.message
  }
  return err instanceof Error && err.message.trim()
    ? err.message.trim()
    : t('mmp.shell.passwordDialog.errorGeneric', 'Unable to update admin password.')
}

function validate(
  v: Record<FieldKey, string>,
  t: Translate
): { field: FieldKey; message: string } | null {
  if (!v.current) {
    return {
      field: 'current',
      message: t(
        'mmp.shell.passwordDialog.validationCurrentRequired',
        'Please enter your current password.'
      )
    }
  }
  if (v.next.length < MIN_LEN) {
    return {
      field: 'next',
      message: t(
        'mmp.shell.passwordDialog.validationTooShort',
        'New password must be at least {{minLength}} characters.',
        { minLength: MIN_LEN }
      )
    }
  }
  if (v.next === v.current) {
    return {
      field: 'next',
      message: t(
        'mmp.shell.passwordDialog.validationSameAsCurrent',
        'New password must differ from the current password.'
      )
    }
  }
  if (v.next !== v.confirm) {
    return {
      field: 'confirm',
      message: t('mmp.shell.passwordDialog.validationMismatch', 'New passwords do not match.')
    }
  }
  return null
}

export function ServerPasswordDialog({
  open,
  onOpenChange
}: ServerPasswordDialogProps): React.JSX.Element {
  const t = useTranslate()
  const serverAuth = useMmpServerAuth()
  const [values, setValues] = useState<Record<FieldKey, string>>({
    current: '',
    next: '',
    confirm: ''
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<FieldKey | null>(null)
  const identity = `${serverAuth?.status?.username?.trim() || 'admin'} @ ${serverAuth?.status?.serverName?.trim() || 'MMP Server'}`

  const reset = (): void => {
    setValues({ current: '', next: '', confirm: '' })
    setError(null)
    setFieldError(null)
  }

  const handleOpenChange = (nextOpen: boolean): void => {
    if (!nextOpen && !submitting) {
      reset()
    }
    onOpenChange(nextOpen)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (submitting) {
      return
    }
    setError(null)
    setFieldError(null)
    const invalid = validate(values, t)
    if (invalid) {
      setFieldError(invalid.field)
      setError(invalid.message)
      return
    }
    setSubmitting(true)
    try {
      const res = await changeServerAdminPassword(values.current, values.next)
      reset()
      onOpenChange(false)
      toast.success(
        res.revokedSessions > 0
          ? t(
              'mmp.shell.passwordDialog.successRevoked',
              'Admin password updated. Signed out {{count}} other session(s).',
              { count: res.revokedSessions }
            )
          : t('mmp.shell.passwordDialog.success', 'Admin password updated.')
      )
    } catch (err) {
      if (err instanceof ServerAuthClientError && err.status === 401) {
        if (err.code === 'unauthorized') {
          reset()
          onOpenChange(false)
          notifyMmpServerSessionExpired()
          return
        }
        setFieldError('current')
      }
      setError(formatError(err, t))
    } finally {
      setSubmitting(false)
    }
  }

  const fields = [
    {
      key: 'current' as const,
      id: 'mmp-current-password',
      autoComplete: 'current-password',
      autoFocus: true,
      label: t('mmp.shell.passwordDialog.currentPassword', 'Current password'),
      placeholder: t(
        'mmp.shell.passwordDialog.currentPasswordPlaceholder',
        'Enter current password'
      )
    },
    {
      key: 'next' as const,
      id: 'mmp-new-password',
      autoComplete: 'new-password',
      label: t('mmp.shell.passwordDialog.newPassword', 'New password'),
      placeholder: t('mmp.shell.passwordDialog.newPasswordPlaceholder', 'Enter new password'),
      hint: t('mmp.shell.passwordDialog.passwordHint', 'At least {{minLength}} characters.', {
        minLength: MIN_LEN
      })
    },
    {
      key: 'confirm' as const,
      id: 'mmp-confirm-new-password',
      autoComplete: 'new-password',
      label: t('mmp.shell.passwordDialog.confirmPassword', 'Confirm new password'),
      placeholder: t('mmp.shell.passwordDialog.confirmPasswordPlaceholder', 'Re-enter new password')
    }
  ]

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="form" busy={submitting}>
        <DialogHeader>
          <DialogTitle>
            <span className="inline-flex items-center gap-2">
              <KeyRound className="size-4 text-muted-foreground" aria-hidden />
              <span>{t('mmp.shell.passwordDialog.title', 'Change Admin Password')}</span>
            </span>
          </DialogTitle>
          <DialogDescription>
            {t(
              'mmp.shell.passwordDialog.description',
              'Rotate the admin password for {{identity}}. Other active browser sessions will be signed out automatically.',
              { identity }
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
          <div className="mmp-bento-card space-y-3 p-4">
            {fields.map((f) => (
              <div key={f.key} className="space-y-1.5">
                <Label htmlFor={f.id}>{f.label}</Label>
                <Input
                  id={f.id}
                  type="password"
                  value={values[f.key]}
                  onChange={(e) => {
                    setValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                    if (fieldError === f.key) {
                      setFieldError(null)
                    }
                  }}
                  autoComplete={f.autoComplete}
                  autoFocus={f.autoFocus}
                  disabled={submitting}
                  aria-invalid={fieldError === f.key}
                  placeholder={f.placeholder}
                />
                {f.hint ? <p className="text-2xs text-muted-foreground">{f.hint}</p> : null}
              </div>
            ))}
          </div>
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs leading-5 text-destructive"
            >
              {error}
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => handleOpenChange(false)}
            >
              {t('mmp.shell.passwordDialog.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="default" size="sm" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                  <span>{t('mmp.shell.passwordDialog.submitting', 'Updating…')}</span>
                </>
              ) : (
                t('mmp.shell.passwordDialog.submit', 'Update Password')
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
