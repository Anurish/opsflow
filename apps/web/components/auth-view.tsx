'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Mail, Moon, Sun } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from './data';
import { Brand, Button, ErrorBox, Field } from './ui';

const copy: Record<string, [string, string, string]> = {
  login: ['Sign in to OpsFlow', 'Enter your work credentials to access your workspace.', 'Sign in'],
  register: ['Create your account', 'Use your work email to get started with OpsFlow.', 'Create account'],
  forgot: ['Reset your password', 'We’ll email you a link to choose a new password.', 'Send reset link'],
  reset: ['Choose a new password', 'Enter a new password for your OpsFlow account.', 'Update password'],
  verify: ['Verify your email', 'Confirm your email address to start using OpsFlow.', 'Verify email']
};

export function ThemeButton({ theme, toggle }: { theme: string; toggle: () => void }) {
  return <Button variant="ghost" className="icon-button" onClick={toggle} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
    {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
  </Button>;
}

export function AuthView({ route, theme, toggle, refresh }: { route: string; theme: string; toggle: () => void; refresh: () => Promise<void> }) {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('');
  const [google, setGoogle] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [title, subtitle, action] = copy[route];
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setToken(params.get('token') ?? '');
    setEmail(params.get('email') ?? '');
    if (params.get('error') === 'google') setError('Google sign-in could not be completed. Try again or sign in with email.');
    if (route === 'login' || route === 'register') api<{ google: boolean }>('/auth/providers').then(result => setGoogle(result.google)).catch(() => {});
  }, [route]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (route === 'verify') {
        await api('/auth/' + (token ? 'verify' : 'resend'), 'POST', token ? { token, password: body.password } : { email });
        setMessage(token ? 'Email verified. You can now sign in.' : 'If verification is pending, we sent a new link.');
      } else if (route === 'reset') {
        await api('/auth/reset', 'POST', { token, password: body.password });
        setMessage('Password updated. Sign in with your new password.');
      } else if (route === 'forgot') {
        await api('/auth/forgot', 'POST', { email });
        setMessage('If an account can be reset, an email is on its way.');
      } else if (route === 'register') {
        await api('/auth/register', 'POST', body);
        router.push('/verify?email=' + encodeURIComponent(email));
      } else {
        const result = await api<{ verified: boolean }>('/auth/login', 'POST', body);
        if (!result.verified) router.push('/verify?email=' + encodeURIComponent(email));
        else {
          await refresh();
          router.replace(sessionStorage.getItem('opsflow-invite') ? '/invite' : '/');
        }
      }
    } catch (failure) {
      setError((failure as Error).message);
    } finally { setBusy(false); }
  }

  const requiresPassword = route === 'login' || route === 'register' || route === 'reset' || (route === 'verify' && token);
  const requiresEmail = route === 'login' || route === 'register' || route === 'forgot' || (route === 'verify' && !token);
  const completed = Boolean(message) && (route === 'reset' || (route === 'verify' && Boolean(token)));
  return <div className="auth-shell">
    <aside className="auth-aside">
      <Link href="/login" aria-label="OpsFlow sign in"><Brand /></Link>
      <div className="auth-art" aria-hidden="true"><div className="art-grid" /><div className="art-stack"><i /><i /><i /></div></div>
      <div className="auth-aside-copy"><p>Procurement operations</p><h2>One workspace for the people behind every purchase.</h2></div>
      <span className="auth-aside-foot">OpsFlow Workspace</span>
    </aside>
    <main id="main" className="auth-main">
      <div className="auth-top"><Link className="auth-mobile-brand" href="/login"><Brand /></Link><ThemeButton theme={theme} toggle={toggle} /></div>
      <div className="auth-content">
        <span className="auth-icon">{route === 'verify' || route === 'forgot' ? <Mail size={21} /> : completed ? <Check size={21} /> : <ArrowRight size={21} />}</span>
        <h1>{title}</h1><p className="muted intro">{subtitle}</p>
        {route === 'verify' && !token && <p className="notice">Open the verification link sent to your email. You can request a fresh link below.</p>}
        <ErrorBox message={error} />
        {!!message && <p className="success" role="status">{message}</p>}
        {!completed && !(route === 'reset' && !token) && <form onSubmit={submit} className="stack">
          {route === 'register' && <Field label="Full name"><input name="name" autoComplete="name" required minLength={2} maxLength={100} placeholder="Alex Morgan" /></Field>}
          {requiresEmail && <Field label="Work email"><input name="email" type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} autoComplete="email" placeholder="you@company.com" required /></Field>}
          {requiresPassword && <Field label={route === 'verify' ? 'Registration password' : route === 'reset' ? 'New password' : 'Password'} hint={route === 'register' || route === 'reset' ? 'Use at least 12 characters.' : undefined}>
            <input type="password" name="password" minLength={12} maxLength={128} autoComplete={route === 'register' || route === 'reset' ? 'new-password' : 'current-password'} required />
          </Field>}
          {route === 'login' && <Link className="forgot-link text-link" href="/forgot">Forgot password?</Link>}
          <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : route === 'verify' && !token ? 'Resend verification email' : action}<ArrowRight size={16} /></Button>
        </form>}
        {route === 'reset' && !token && <p className="notice"><Link className="text-link" href="/forgot">Request a password reset link.</Link></p>}
        {google && (route === 'login' || route === 'register') && <a className="button button-neutral google-button" href="/api/auth/google">Continue with Google</a>}
        <p className="auth-footer">{route === 'login' ? <>New to OpsFlow? <Link className="text-link" href="/register">Create an account</Link></> : <Link className="text-link back-link" href="/login"><ArrowLeft size={14} /> Back to sign in</Link>}</p>
      </div>
    </main>
  </div>;
}
