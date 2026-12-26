import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Seo } from '@/components/seo/Seo'
import { ActionButton } from '@/components/ui/ActionButton'
import { Banner } from '@/components/ui/Banner'
import { useRequestEmailCode, useResendEmailCode, useVerifyEmail } from '@/features/account/auth-api'
import { codeSchema } from '@/features/account/auth-schema'
import { useChallengeStore } from '@/features/account/challenge'
import { CodeField } from '@/features/account/components/CodeField'
import { ResendCode } from '@/features/account/components/ResendCode'
import { authCopy } from '@/features/account/copy'
import { useCountdown } from '@/features/account/use-countdown'
import { authProblem, errorReason, inputProblem, waitSeconds } from '@/lib/api/error-message'
import { loginPath, onboardingPath, safeNext, signupPath } from '@/lib/auth/next'
import type { AuthState, VerifyState } from '@/pages/auth/LoginPage'

export function VerifyPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const state = useLocation().state as VerifyState | null
  const token = useChallengeStore((s) => (state?.email ? s.tokenFor('verify', state.email) : undefined))

  if (!state?.email) return <Navigate to={signupPath(next)} replace />
  // A reload keeps the email (router state) but loses the token (memory only): ask for a new code first
  if (!token) return <SendCodeStep email={state.email} from={state.from} next={next} />
  return <CodeStep email={state.email} token={token} from={state.from} next={next} />
}

type StepProps = { email: string; from: VerifyState['from']; next: string }

function DifferentEmail({ email, from, next }: StepProps) {
  return (
    <Link
      to={from === 'login' ? loginPath(next) : signupPath(next)}
      state={{ email } satisfies AuthState}
      replace
      className="mt-1 inline-flex min-h-11 items-center text-compact font-semibold text-action underline-offset-4 hover:underline"
    >
      Use a different email
    </Link>
  )
}

/** After a reload: the code that was emailed can't be checked without its token, so send a new one. */
function SendCodeStep({ email, from, next }: StepProps) {
  const request = useRequestEmailCode()
  const setChallenge = useChallengeStore((s) => s.set)
  const problem = authProblem(request.error, 'verify')

  function send() {
    request.mutate(email, {
      onSuccess: ({ token, resendAfterSeconds }) =>
        setChallenge({ purpose: 'verify', email, token, resendAt: Date.now() + resendAfterSeconds * 1000 }),
    })
  }

  return (
    <>
      <Seo title="Confirm your email" noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">Confirm your email</h1>
      <p className="mt-2 text-body text-muted">
        To finish, we’ll email a new 6-digit code to <span className="font-semibold break-all text-ink">{email}</span>
      </p>
      <DifferentEmail email={email} from={from} next={next} />
      <div className="mt-4 flex flex-col gap-5">
        {request.error && (
          <Banner tone="warning" title={problem?.title ?? "We couldn't send a new code"}>
            {problem?.message ?? errorReason(request.error)}
          </Banner>
        )}
        <ActionButton fullWidth isPending={request.isPending} pendingLabel="Sending…" onPress={send}>
          Send a new code
        </ActionButton>
      </div>
    </>
  )
}

const codeFormSchema = z.object({ code: codeSchema })

type CodeForm = z.infer<typeof codeFormSchema>

type BannerProblem = { title: string; body: string }

function CodeStep({ email, token, from, next }: StepProps & { token: string }) {
  const navigate = useNavigate()
  const resendAt = useChallengeStore((s) => s.challenge?.resendAt ?? 0)
  const setToken = useChallengeStore((s) => s.setToken)
  const [banner, setBanner] = useState<BannerProblem | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { control, handleSubmit, setError, reset } = useForm<CodeForm>({
    resolver: zodResolver(codeFormSchema),
    defaultValues: { code: '' },
  })
  const verify = useVerifyEmail()
  const resend = useResendEmailCode()
  const secondsLeft = useCountdown(resendAt)

  const submit = handleSubmit(async ({ code }) => {
    setNotice(null)
    setBanner(null)
    try {
      const result = await verify.mutateAsync({ challengeToken: token, code })
      if (result.kind === 'done') {
        // Confirmed, but the server didn't sign the person in: they sign in with the email filled in
        const state: AuthState = { email, notice: 'email-confirmed' }
        void navigate(loginPath(next), { replace: true, state })
        return
      }
      // A confirmed email always has its profile to set up, unless this was an older account finishing up
      void navigate(result.me.onboarded ? next : onboardingPath(next), { replace: true, state: { confirmed: true } })
    } catch (error) {
      const wait = waitSeconds(error)
      if (wait !== undefined) return setBanner({ title: 'Too many tries', body: errorReason(error) })
      const field = authProblem(error, 'verify')?.message ?? inputProblem(error)
      if (!field) return setBanner({ title: "We couldn't check the code", body: errorReason(error) })
      setError('code', { message: field })
    }
  })

  function sendAgain() {
    setNotice(null)
    resend.mutate(token, {
      onSuccess: ({ resendAfterSeconds }) => {
        reset()
        setBanner(null)
        setToken(token, Date.now() + resendAfterSeconds * 1000)
        setNotice(authCopy.codeResent)
      },
      onError: (error) => {
        const problem = authProblem(error, 'verify')
        const wait = waitSeconds(error)
        if (wait !== undefined) setToken(token, Date.now() + wait * 1000)
        setBanner({
          title:
            problem?.title ??
            (wait !== undefined ? 'Please wait before asking for another code' : "We couldn't send a new code"),
          body: problem?.message ?? errorReason(error),
        })
      },
    })
  }

  return (
    <>
      <Seo title="Confirm your email" noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">Check your email</h1>
      <p className="mt-2 text-body text-muted">
        We sent a 6-digit code to <span className="font-semibold break-all text-ink">{email}</span>
      </p>
      <DifferentEmail email={email} from={from} next={next} />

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
        <ActionButton type="submit" fullWidth isPending={verify.isPending} pendingLabel="Confirming…">
          Confirm email
        </ActionButton>
      </form>

      <ResendCode secondsLeft={secondsLeft} isPending={resend.isPending} onSend={sendAgain} notice={notice} />
    </>
  )
}
