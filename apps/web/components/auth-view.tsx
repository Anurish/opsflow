'use client';

import Link from 'next/link';
import { Brand } from './brand';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, KeyRound, Mail, Moon, ShieldCheck, Sun, UserRoundPlus } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { api, type Session } from './data';
import { signInDestination } from './routes';
import { Button, ErrorBox, Field } from './ui';
import './auth.css';

const copy: Record<string, [string, string, string]> = {
  login: ['Sign in to OpsFlow', 'Continue to your organization’s workspace.', 'Sign in'],
  register: ['Create your account', 'Use your work email to set up an OpsFlow workspace or join your team.', 'Create account'],
  forgot: ['Reset your password', 'We’ll email you a link to choose a new password.', 'Send reset link'],
  reset: ['Choose a new password', 'Enter a new password for your OpsFlow account.', 'Update password'],
  verify: ['Verify your email', 'Confirm your email address to access your workspace.', 'Verify email']
};

function destination(next: string | null) {
  return sessionStorage.getItem('opsflow-invite') ? '/invite' : signInDestination(next);
}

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
  const [visiblePassword, setVisiblePassword] = useState(false);
  const passwordId = useId();
  const [title, subtitle, action] = copy[route];

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setToken(params.get('token') ?? '');
    setEmail(params.get('email') ?? '');
    if (params.get('error') === 'google') setError('Google sign-in could not be completed. Try again or sign in with email.');
    if (route !== 'login' && route !== 'register') return;

    const request = new AbortController();
    api<{ google: boolean }>('/auth/providers', 'GET', undefined, request.signal)
      .then(result => { if (!request.signal.aborted) setGoogle(result.google); }).catch(() => {});
    api<Session>('/auth/me', 'GET', undefined, request.signal).then(result => {
      if (!request.signal.aborted && result.user.verifiedAt) router.replace(destination(params.get('next')));
    }).catch(() => {});
    return () => request.abort();
  }, [route, router]);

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
          router.replace(destination(new URLSearchParams(window.location.search).get('next')));
        }
      }
    } catch (failure) {
      setError((failure as Error).message);
    } finally { setBusy(false); }
  }

  const newPassword = route === 'register' || route === 'reset';
  const requiresPassword = route === 'login' || newPassword || (route === 'verify' && token);
  const requiresEmail = route === 'login' || route === 'register' || route === 'forgot' || (route === 'verify' && !token);
  const completed = Boolean(message) && (route === 'reset' || (route === 'verify' && Boolean(token)));
  const Icon = completed ? Check : route === 'verify' || route === 'forgot' ? Mail : route === 'register' ? UserRoundPlus : route === 'reset' ? KeyRound : ShieldCheck;

  return <div className="account-page">
    <header className="account-header">
      <Link className="account-back" href="/"><ArrowLeft size={17} aria-hidden="true" /><span>Back to home</span></Link>
      <Link className="account-brand" href="/" aria-label="OpsFlow home"><Brand /></Link>
      <div className="account-theme"><ThemeButton theme={theme} toggle={toggle} /></div>
    </header>
    <main id="main" className="account-main">
      <section className="account-card" aria-labelledby="account-title">
        <div className="account-heading">
          <span className="account-emblem"><Icon size={25} aria-hidden="true" /></span>
          <h1 id="account-title">{title}</h1><p>{subtitle}</p>
        </div>
        {route === 'verify' && !token && <p className="notice">Open the verification link in your email, or request a fresh link below.</p>}
        <ErrorBox message={error} />
        {!!message && <p className="success" role="status">{message}</p>}
        {!completed && !(route === 'reset' && !token) && <form onSubmit={submit} className="stack account-form">
          {route === 'register' && <Field label="Full name"><input name="name" autoComplete="name" required minLength={2} maxLength={100} placeholder="Alex Morgan" /></Field>}
          {requiresEmail && <Field label="Work email"><input name="email" type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} autoComplete={route === 'login' ? 'username' : 'email'} placeholder="you@company.com" required /></Field>}
          {requiresPassword && <div className="field">
            <label htmlFor={passwordId}>{route === 'verify' ? 'Registration password' : route === 'reset' ? 'New password' : 'Password'}</label>
            <div className="account-password">
              <input id={passwordId} type={visiblePassword ? 'text' : 'password'} name="password" minLength={12} maxLength={128} autoComplete={newPassword ? 'new-password' : 'current-password'} aria-describedby={newPassword ? passwordId + '-hint' : undefined} required />
              <Button variant="ghost" className="icon-button" onClick={() => setVisiblePassword(value => !value)} aria-label={visiblePassword ? 'Hide password' : 'Show password'}>
                {visiblePassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </Button>
            </div>
            {newPassword && <small id={passwordId + '-hint'}>Use at least 12 characters.</small>}
          </div>}
          {route === 'login' && <Link className="account-forgot text-link" href="/forgot">Forgot password?</Link>}
          <Button className="account-submit" variant="primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : route === 'verify' && !token ? 'Resend verification email' : action}<ArrowRight size={16} aria-hidden="true" /></Button>
        </form>}
        {route === 'reset' && !token && <p className="notice"><Link className="text-link" href="/forgot">Request a password reset link.</Link></p>}
        {google && (route === 'login' || route === 'register') && <a className="button button-neutral account-provider" href="/api/auth/google">Continue with Google</a>}
        <p className="account-footer">{route === 'login' ? <>New to OpsFlow? <Link className="text-link" href="/register">Create an account</Link></> : <Link className="text-link" href="/login"><ArrowLeft size={14} aria-hidden="true" /> Back to sign in</Link>}</p>
      </section>
    </main>
  </div>;
}
