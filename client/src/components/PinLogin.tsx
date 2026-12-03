import { useState, type FormEvent } from 'react';
import { KeyRound, ShieldAlert } from 'lucide-react';
import type { AuthLoginResponse } from '../../../shared/types';
import { api, errorMessage, staffAuth } from '../lib/api';
import { Link } from '../lib/router';
import { AppHeader } from './AppHeader';
import { Button, Card, Notice } from './ui';

/** PIN sign-in for staff. The server decides the role from the PIN; voice can never sign anyone in. */
export function PinLogin({ title, need, demoAuth }: { title: string; need: 'staff' | 'owner'; demoAuth?: boolean }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await api<AuthLoginResponse>('/auth/login', { body: { pin } });
      staffAuth.set(res.token, res.staff);
    } catch (err) { setError(errorMessage(err)); setPin(''); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-full">
      <AppHeader />
      <main className="mx-auto mt-12 max-w-md px-4">
        <Card className="p-6">
          <div className="mb-6 flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary-soft text-primary-ink"><KeyRound className="h-6 w-6" aria-hidden /></span>
            <div>
              <h1 className="text-2xl font-bold">{title}</h1>
              <p className="text-fg-soft">{need === 'owner' ? 'Enter the owner’s PIN' : 'Enter your staff PIN'}</p>
            </div>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <label className="block">
              <span className="mb-1.5 block font-semibold">PIN</span>
              <input
                autoFocus inputMode="numeric" autoComplete="current-password" type="password" maxLength={8} value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                className="w-full min-h-16 rounded-lg border-2 border-line bg-canvas px-4 text-center text-3xl tracking-[0.6em] outline-none focus:border-primary"
                aria-describedby="pin-hint"
              />
            </label>
            {error && <Notice tone="bad">{error}</Notice>}
            <Button type="submit" size="lg" className="w-full" disabled={pin.length < 4 || busy}>Sign in</Button>
          </form>
          <p id="pin-hint" className="mt-5 flex gap-2 text-sm text-fg-soft">
            <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />
            {demoAuth
              ? 'This shop still uses the shared demo PIN 2468. After signing in, the owner should create a personal owner account.'
              : 'Each person has their own PIN. Voice can never unlock staff controls. Forgot your PIN? Ask the owner to set a new one under Employees.'}
          </p>
        </Card>
        <p className="mt-6 text-center"><Link to="/modes" className="font-semibold text-accent-ink underline underline-offset-4">Back to modes</Link></p>
      </main>
    </div>
  );
}
