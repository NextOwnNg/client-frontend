import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from '@heroui/react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Seo } from '@/components/seo/Seo'
import { ActionButton } from '@/components/ui/ActionButton'
import { Banner } from '@/components/ui/Banner'
import { PasswordField } from '@/components/ui/PasswordField'
import {
  useCompletePasswordReset,
  useRequestPasswordReset,
  useResendPasswordReset,
  type CodeSent,
} from '@/features/account/auth-api'
import { codeSchema, newPasswordSchema, PASSWORD_MAX } from '@/features/account/auth-schema'
import { resetChallenge, useChallengeStore } from '@/features/account/challenge'
import { CodeField } from '@/features/account/components/CodeField'
import { PasswordStrengthMeter } from '@/features/account/components/PasswordStrengthMeter'
import { ResendCode } from '@/features/account/components/ResendCode'
import { authCopy } from '@/features/account/copy'
import { useCountdown } from '@/features/account/use-countdown'
import {
  authProblem,
  authProblemFor,
  errorReason,
  fieldError,
  inputProblem,
  waitSeconds,
} from '@/lib/api/error-message'
import { forgotPasswordPath, loginPath, onboardingPath, safeNext } from '@/lib/auth/next'
import type { ResetState } from '@/pages/auth/ForgotPasswordPage'
import type { AuthState } from '@/pages/auth/LoginPage'

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const state = useLocation().state as ResetState | null
  // undefined: not in memory (a reload). null: an email without an account, which must look the same.
  const token = useChallengeStore((s) => (state?.email ? s.tokenFor('reset', state.email) : undefined))

  if (!state?.email) return <Navigate to={forgotPasswordPath(next)} replace />
  if (token === undefined) return <SendCodeStep email={state.email} next={next} />
  return <ResetStep email={state.email} token={token} next={next} />
}

function DifferentEmail({ email, next }: { email: string; next: string }) {
  return (
    <Link
      to={forgotPasswordPath(next)}
      state={{ email } satisfies AuthState}
      replace
      className="mt-1 inline-flex min-h-11 items-center text-compact font-semibold text-action underline-offset-4 hover:underline"
    >
      Use a different email
    </Link>
  )
}

/** After a reload: the emailed code can't be checked without its token, so send a new one. */
function SendCodeStep({ email, next }: { email: string; next: string }) {
  const request = useRequestPasswordReset()
  const setChallenge = useChallengeStore((s) => s.set)
  const problem = authProblem(request.error, 'forgot')

  return (
    <>
      <Seo title="Reset your password" noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">Reset your password</h1>
      <p className="mt-2 text-body text-muted">
        To choose a new password, we’ll email a new 6-digit code to{' '}
        <span className="font-semibold break-all text-ink">{email}</span> if it has an account.
      </p>
      <DifferentEmail email={email} next={next} />
      <div className="mt-4 flex flex-col gap-5">
        {request.error && (
          <Banner tone="warning" title={problem?.title ?? "We couldn't send a new code"}>
            {problem?.message ?? errorReason(request.error)}
          </Banner>
        )}
        <ActionButton
          fullWidth
          isPending={request.isPending}
          pendingLabel="Sending…"
          onPress={() => request.mutate(email, { onSuccess: (sent) => setChallenge(resetChallenge(email, sent)) })}
        >
          Send a new code
        </ActionButton>
      </div>
    </>
  )
}

const resetSchema = z.object({ code: codeSchema, password: newPasswordSchema })

type ResetForm = z.infer<typeof resetSchema>

type BannerProblem = { title: string; body: string }

function ResetStep({ email, token, next }: { email: string; token: string | null; next: string }) {
  const navigate = useNavigate()
  const resendAt = useChallengeStore((s) => s.challenge?.resendAt ?? 0)
  const setChallenge = useChallengeStore((s) => s.set)
  const [banner, setBanner] = useState<BannerProblem | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { control, handleSubmit, setError, resetField } = useForm<ResetForm>({
    resolver: zodResolver(resetSchema),
    defaultValues: { code: '', password: '' },
  })
  const complete = useCompletePasswordReset()
  const resend = useResendPasswordReset()
  const request = useRequestPasswordReset()
  const secondsLeft = useCountdown(resendAt)
  const wrongCode = authProblemFor('wrong-code').message

  const submit = handleSubmit(async (values) => {
    setNotice(null)
    setBanner(null)
    // An email without an account has no token: no code can work, and the screen says so like any wrong code
    if (token === null) return setError('code', { message: wrongCode })
    try {
      const result = await complete.mutateAsync({ challengeToken: token, ...values })
      if (result.kind === 'done') {
        const state: AuthState = { email, notice: 'password-changed' }
        void navigate(loginPath(next), { replace: true, state })
        return
      }
      toast.success('Password changed. You’re signed in.')
      void navigate(result.me.onboarded ? next : onboardingPath(next), { replace: true })
    } catch (error) {
      const wait = waitSeconds(error)
      if (wait !== undefined) return setBanner({ title: 'Too many tries', body: errorReason(error) })
      const password = fieldError(error, 'password')
      if (password) setError('password', { message: password })
      const code = authProblem(error, 'reset')?.message ?? inputProblem(error, 'code')
      if (code) setError('code', { message: code })
      if (!password && !code) setBanner({ title: "We couldn't change your password", body: errorReason(error) })
    }
  })

  function sendAgain() {
    setNotice(null)
    const handlers = {
      // A reset resend hands out a new token; the old one stops working
      onSuccess: (sent: CodeSent) => {
        resetField('code')
        setBanner(null)
        setChallenge(resetChallenge(email, sent))
        setNotice(authCopy.codeResent)
      },
      onError: (error: Error) => {
        const problem = authProblem(error, 'reset')
        const wait = waitSeconds(error)
        setBanner({
          title:
            problem?.title ??
            (wait !== undefined ? 'Please wait before asking for another code' : "We couldn't send a new code"),
          body: problem?.message ?? errorReason(error),
        })
      },
    }
    // Without a token (no account) the request is repeated, so both cases look the same
    if (token === null) request.mutate(email, handlers)
    else resend.mutate(token, handlers)
  }

  return (
    <>
      <Seo title="Choose a new password" noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">Choose a new password</h1>
      <p className="mt-2 text-body text-muted">
        If <span className="font-semibold break-all text-ink">{email}</span> has an account, we sent it a 6-digit code.
      </p>
      <DifferentEmail email={email} next={next} />

      <form noValidate onSubmit={(e) => void submit(e)} className="mt-4 flex flex-col gap-5">
        {banner && (
          <Banner tone="warning" title={banner.title}>
            {banner.body}
          </Banner>
        )}
        <Controller
          control={control}
          name="code"
          render={({ field, fieldState }) => (
            <CodeField value={field.value} onChange={field.onChange} error={fieldState.error?.message} />
          )}
        />
        <Controller
          control={control}
          name="password"
          render={({ field, fieldState }) => (
            <PasswordField
              label="New password"
              autoComplete="new-password"
              hint={field.value ? <PasswordStrengthMeter password={field.value} /> : undefined}
              maxLength={PASSWORD_MAX}
              name={field.name}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
            />
          )}
        />
        <ActionButton type="submit" fullWidth isPending={complete.isPending} pendingLabel="Changing password…">
          Change password
        </ActionButton>
      </form>

      <ResendCode
        secondsLeft={secondsLeft}
        isPending={resend.isPending || request.isPending}
        onSend={sendAgain}
        notice={notice}
      />
    </>
  )
}
