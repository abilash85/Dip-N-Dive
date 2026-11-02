import { useState } from 'preact/hooks';
import { signIn, signOut, errorText } from '../lib/api.js';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err.status === 400 ? 'That email and password do not match.' : errorText(err));
      setBusy(false);
    }
  };

  return (
    <div class="auth">
      <div class="auth-brand">
        <img src="/logo.jpg" alt="Dip'N'Dive — Good Food, Happy Mood" width="220" height="220" />
      </div>
      <form class="auth-form" onSubmit={submit}>
        <p class="eyebrow">Counter sign-in</p>
        <h1>Dip'N'Dive POS</h1>
        <label class="field">
          <span class="field-label">Email</span>
          <input
            type="email"
            autocomplete="username"
            inputMode="email"
            required
            value={email}
            onInput={(e) => setEmail(e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span class="field-label">Password</span>
          <input
            type="password"
            autocomplete="current-password"
            required
            value={password}
            onInput={(e) => setPassword(e.currentTarget.value)}
          />
        </label>
        {error && <p class="form-error">{error}</p>}
        <button class="btn btn-primary btn-lg" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p class="auth-note">Accounts are created by the owner in Supabase. Ask them if you don't have one.</p>
      </form>
    </div>
  );
}

export function Pending({ email, onRetry }) {
  return (
    <div class="auth">
      <div class="auth-brand">
        <img src="/logo.jpg" alt="" width="160" height="160" />
      </div>
      <div class="auth-form">
        <p class="eyebrow">Almost there</p>
        <h1>Waiting for approval</h1>
        <p class="muted">
          <b>{email}</b> is signed in but doesn't have access yet. Ask the owner to open
          <b> Settings → Staff</b> and set your role to Cashier or Admin.
        </p>
        <button class="btn btn-primary btn-lg" onClick={onRetry}>
          Check again
        </button>
        <button class="btn btn-ghost" onClick={signOut}>
          Use a different account
        </button>
      </div>
    </div>
  );
}

export function NotConfigured() {
  return (
    <div class="auth">
      <div class="auth-form" style="max-width:520px">
        <p class="eyebrow">Setup needed</p>
        <h1>Connect Supabase</h1>
        <p class="muted">
          This build doesn't know which Supabase project to use. Add these two environment variables in Vercel
          (Project → Settings → Environment Variables), then redeploy:
        </p>
        <pre class="code">
          VITE_SUPABASE_URL{'\n'}VITE_SUPABASE_ANON_KEY
        </pre>
        <p class="muted">Full steps are in the README.</p>
      </div>
    </div>
  );
}
