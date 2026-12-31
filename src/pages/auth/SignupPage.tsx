import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Link, useLocation, useSearchParams } from 'react-router'
import { Seo } from '@/components/seo/Seo'
import { ActionButton } from '@/components/ui/ActionButton'
import { Banner } from '@/components/ui/Banner'
import { PasswordField } from '@/components/ui/PasswordField'
import { TextField } from '@/components/ui/TextField'
import { useSignUp } from '@/features/account/auth-api'
import { emailSchema, newPasswordSchema, PASSWORD_MAX } from '@/features/account/auth-schema'
import { PasswordStrengthMeter } from '@/features/account/components/PasswordStrengthMeter'
import { useStartedSession } from '@/features/account/use-started-session'
import { authProblem, errorReason, fieldError, fieldErrorsOf, waitSeconds } from '@/lib/api/error-message'
import { loginPath, safeNext } from '@/lib/auth/next'
import type { AuthState } from '@/pages/auth/LoginPage'

const signUpSchema = z.object({ email: emailSchema, password: newPasswordSchema })

type SignUpInput = z.input<typeof signUpSchema>
type SignUpForm = z.output<typeof signUpSchema>

export function SignupPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const carried = (useLocation().state as AuthState | null)?.email ?? ''
  const signUp = useSignUp()
  const startSession = useStartedSession(next)
  const { control, handleSubmit, setError, watch } = useForm<SignUpInput, unknown, SignUpForm>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: carried, password: '' },
  })
  const email = watch('email')

  const submit = handleSubmit(async (values) => {
    try {
      startSession(values.email, await signUp.mutateAsync(values), 'signup')
    } catch (error) {
      for (const field of ['email', 'password'] as const) {
        const message = fieldError(error, field)
        if (message) setError(field, { message })
      }
    }
  })

  return (
    <>
      <Seo title="Create an account" noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">Create an account</h1>
      <p className="mt-2 text-body text-muted">We’ll email you a 6-digit code to confirm it’s you.</p>

      <form noValidate onSubmit={(e) => void submit(e)} className="mt-6 flex flex-col gap-5">
        <SignUpError error={signUp.error} email={email.trim()} next={next} />
        <Controller
          control={control}
          name="email"
          render={({ field, fieldState }) => (
            <TextField
              label="Email"
              hint="Never shown on your profile, listings or offers."
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              name={field.name}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={control}
          name="password"
          render={({ field, fieldState }) => (
            <PasswordField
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
        <ActionButton type="submit" fullWidth isPending={signUp.isPending} pendingLabel="Creating account…">
          Create account
        </ActionButton>
      </form>

      <p className="mt-6 text-compact text-muted">
        Already have an account?{' '}
        <Link
          to={loginPath(next)}
          state={{ email: email.trim() } satisfies AuthState}
          className="font-semibold text-action underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
      <p className="mt-2 text-compact text-muted">
        You’ll set up your profile after confirming your email. Read our{' '}
        <Link to="/terms" className="font-semibold text-action underline-offset-4 hover:underline">
          Terms
        </Link>{' '}
        and{' '}
        <Link to="/privacy" className="font-semibold text-action underline-offset-4 hover:underline">
          Privacy Policy
        </Link>
        .
      </p>
    </>
  )
}

function SignUpError({ error, email, next }: { error: Error | null; email: string; next: string }) {
  // A rejected email or password shows on its field instead
  if (!error || fieldErrorsOf(error)) return null
  const problem = authProblem(error, 'sign-up')
  const waiting = !problem && waitSeconds(error) !== undefined
  return (
    <Banner
      tone={problem || waiting ? 'warning' : 'danger'}
      title={problem?.title ?? (waiting ? 'Please wait a moment' : "We couldn't create your account")}
      action={
        problem?.kind === 'existing-account' ? (
          <Link
            to={loginPath(next)}
            state={{ email } satisfies AuthState}
            className="inline-flex min-h-11 items-center text-compact font-semibold text-action underline-offset-4 hover:underline"
          >
            Sign in instead
          </Link>
        ) : undefined
      }
    >
      {problem?.message ?? errorReason(error)}
    </Banner>
  )
}
