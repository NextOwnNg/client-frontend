import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Link, useLocation, useSearchParams } from 'react-router'
import { Seo } from '@/components/seo/Seo'
import { ActionButton } from '@/components/ui/ActionButton'
import { Banner } from '@/components/ui/Banner'
import { PasswordField } from '@/components/ui/PasswordField'
import { TextField } from '@/components/ui/TextField'
import { useSignIn } from '@/features/account/auth-api'
import { emailSchema } from '@/features/account/auth-schema'
import { authCopy } from '@/features/account/copy'
import { useStartedSession } from '@/features/account/use-started-session'
import { authProblem, errorReason, fieldError, fieldErrorsOf, inputProblem, waitSeconds } from '@/lib/api/error-message'
import { forgotPasswordPath, safeNext, signupPath } from '@/lib/auth/next'

/** What one auth page hands the next: the typed email, and a notice to show on arrival. Never a token. */
export type AuthState = { email?: string; notice?: 'email-confirmed' | 'password-changed' }

export type { VerifyState } from '@/features/account/use-started-session'

const notices = {
  'email-confirmed': { title: 'Your email is confirmed', body: 'Sign in to continue.' },
  'password-changed': { title: 'Password changed', body: 'Sign in with your new password.' },
} as const

const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, authCopy.enterPassword),
})

type SignInInput = z.input<typeof signInSchema>
type SignInForm = z.output<typeof signInSchema>

export function LoginPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const arrived = useLocation().state as AuthState | null
  const carried = arrived?.email ?? ''
  const notice = arrived?.notice ? notices[arrived.notice] : null
  const signIn = useSignIn()
  const startSession = useStartedSession(next)
  const { control, handleSubmit, setError, watch } = useForm<SignInInput, unknown, SignInForm>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: carried, password: '' },
  })
  const email = watch('email')

  const submit = handleSubmit(async (values) => {
    try {
      startSession(values.email, await signIn.mutateAsync(values), 'login')
    } catch (error) {
      for (const field of ['email', 'password'] as const) {
        const message = fieldError(error, field)
        if (message) setError(field, { message })
      }
    }
  })

  const carry: AuthState = { email: email.trim() }

  return (
    <>
      <Seo title="Sign in" noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">Sign in</h1>
      <p className="mt-2 text-body text-muted">Welcome back. Sign in with your email and password.</p>

      <form noValidate onSubmit={(e) => void submit(e)} className="mt-6 flex flex-col gap-5">
        {notice && !signIn.error && (
          <Banner tone="success" title={notice.title}>
            {notice.body}
          </Banner>
        )}
        <SignInError error={signIn.error} email={email.trim()} next={next} />
        <Controller
          control={control}
          name="email"
          render={({ field, fieldState }) => (
            <TextField
              label="Email"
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
        <div className="flex flex-col gap-1">
          <Controller
            control={control}
            name="password"
            render={({ field, fieldState }) => (
              <PasswordField
                autoComplete="current-password"
                name={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />
          <Link
            to={forgotPasswordPath(next)}
            state={carry}
            className="inline-flex min-h-11 items-center self-start text-compact font-semibold text-action underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <ActionButton type="submit" fullWidth isPending={signIn.isPending} pendingLabel="Signing in…">
          Sign in
        </ActionButton>
      </form>

      <p className="mt-6 text-compact text-muted">
        New to NextOwn?{' '}
        <Link
          to={signupPath(next)}
          state={carry}
          className="font-semibold text-action underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </>
  )
}

function SignInError({ error, email, next }: { error: Error | null; email: string; next: string }) {
  // A rejected field shows on the field
  if (!error || fieldErrorsOf(error)) return null
  const problem = authProblem(error, 'sign-in')
  const waiting = !problem && waitSeconds(error) !== undefined
  return (
    <Banner
      tone={waiting || problem?.kind === 'code-sent-recently' ? 'warning' : 'danger'}
      title={problem?.title ?? (waiting ? 'Too many tries' : "We couldn't sign you in")}
      action={
        problem?.kind === 'no-account' ? (
          <Link
            to={signupPath(next)}
            state={{ email } satisfies AuthState}
            className="inline-flex min-h-11 items-center text-compact font-semibold text-action underline-offset-4 hover:underline"
          >
            Create an account instead
          </Link>
        ) : undefined
      }
    >
      {problem?.message ?? inputProblem(error) ?? errorReason(error)}
    </Banner>
  )
}
