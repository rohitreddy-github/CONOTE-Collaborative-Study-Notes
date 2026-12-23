import { IconMoon } from '@tabler/icons-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { authResponseSchema, forgotSchema, loginSchema, resetSchema, signupSchema } from '@conote/shared';
import { api, ApiError } from '../../lib/api';
import { useAuth } from './authStore';

function AuthLayout({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 flex items-center justify-center gap-2.5">
          <IconMoon size={28} stroke={1.7} className="text-frame-text" aria-hidden="true" />
          <span className="font-serif text-2xl font-bold">CoNote</span>
        </Link>
        <div className="card p-6">
          <h1 className="mb-5 text-xl font-semibold">{title}</h1>
          {children}
        </div>
        {footer && <p className="mt-5 text-center text-sm text-text-2">{footer}</p>}
      </div>
    </main>
  );
}

function Field(props: { id: string; label: string; type?: string; value: string; onChange(v: string): void; autoComplete?: string }) {
  return (
    <div>
      <label className="label" htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        name={props.id}
        className="input"
        type={props.type ?? 'text'}
        value={props.value}
        autoComplete={props.autoComplete}
        onChange={(e) => props.onChange(e.target.value)}
        required
      />
    </div>
  );
}

/** Validates with the shared zod schema, then submits. */
function useAuthForm<S extends z.ZodType>(schema: S, submit: (data: z.output<S>) => Promise<void>) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const onSubmit = (values: unknown) => async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const parsed = schema.safeParse(values);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the form');
    setBusy(true);
    try {
      await submit(parsed.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, onSubmit };
}

const afterLogin = (params: URLSearchParams) => params.get('next') || '/';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const form = useAuthForm(loginSchema, async (body) => {
    const res = await api('/auth/login', { method: 'POST', body, anonymous: true, schema: authResponseSchema });
    useAuth.getState().setSession(res.accessToken, res.user);
    navigate(afterLogin(params), { replace: true });
  });
  return (
    <AuthLayout
      title="Log in"
      footer={<>New here? <Link className="text-accent hover:underline" to={`/signup?${params}`}>Create an account</Link></>}
    >
      <form className="space-y-4" onSubmit={form.onSubmit({ email, password })}>
        <Field id="email" label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" />
        <Field id="password" label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        {form.error && <p className="text-sm text-danger" role="alert">{form.error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={form.busy}>Log in</button>
        <Link to="/forgot-password" className="block text-center text-sm text-text-2 hover:text-text">Forgot password?</Link>
      </form>
    </AuthLayout>
  );
}

export function SignupPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const form = useAuthForm(signupSchema, async (body) => {
    const res = await api('/auth/signup', { method: 'POST', body, anonymous: true, schema: authResponseSchema });
    useAuth.getState().setSession(res.accessToken, res.user);
    navigate(afterLogin(params), { replace: true });
  });
  return (
    <AuthLayout
      title="Create your account"
      footer={<>Already have one? <Link className="text-accent hover:underline" to={`/login?${params}`}>Log in</Link></>}
    >
      <form className="space-y-4" onSubmit={form.onSubmit({ name, email, password })}>
        <Field id="name" label="Name" value={name} onChange={setName} autoComplete="name" />
        <Field id="email" label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" />
        <Field id="password" label="Password (at least 8 characters)" type="password" value={password} onChange={setPassword} autoComplete="new-password" />
        {form.error && <p className="text-sm text-danger" role="alert">{form.error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={form.busy}>Sign up</button>
      </form>
    </AuthLayout>
  );
}

export function ForgotPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const form = useAuthForm(forgotSchema, async (body) => {
    await api('/auth/forgot', { method: 'POST', body, anonymous: true });
    setSent(true);
  });
  return (
    <AuthLayout title="Reset your password" footer={<Link className="text-accent hover:underline" to="/login">Back to log in</Link>}>
      {sent ? (
        <p className="text-sm text-text-2">If an account exists for {email}, we sent a link. It works once, for 30 minutes.</p>
      ) : (
        <form className="space-y-4" onSubmit={form.onSubmit({ email })}>
          <Field id="email" label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" />
          {form.error && <p className="text-sm text-danger" role="alert">{form.error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={form.busy}>Send reset link</button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPage() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const form = useAuthForm(resetSchema, async (body) => {
    await api('/auth/reset', { method: 'POST', body, anonymous: true });
    setDone(true);
  });
  return (
    <AuthLayout title="Choose a new password">
      {done ? (
        <p className="text-sm text-text-2">
          Password changed. <Link className="text-accent hover:underline" to="/login">Log in</Link>
        </p>
      ) : (
        <form className="space-y-4" onSubmit={form.onSubmit({ token: params.get('token') ?? '', password })}>
          <Field id="password" label="New password" type="password" value={password} onChange={setPassword} autoComplete="new-password" />
          {form.error && <p className="text-sm text-danger" role="alert">{form.error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={form.busy}>Save password</button>
        </form>
      )}
    </AuthLayout>
  );
}
