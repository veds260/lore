'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';

const INPUT = 'w-full px-3 py-2 rounded-md border border-border bg-card text-foreground text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-colors';

// Ask for an invite (or, signed in, for more credits). Email is asked for only when signed out.
export function RequestAccess({ kind = 'access', signedIn = false, label }: { kind?: 'access' | 'credits'; signedIn?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    setError('');
    try {
      const res = await fetch('/api/access-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, email: signedIn ? undefined : email.trim(), note: note.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not send that. Try again.');
      setState('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send that. Try again.');
      setState('error');
    }
  }

  if (state === 'done') {
    return (
      <p className="text-xs text-muted-foreground leading-relaxed">
        {kind === 'credits'
          ? "Sent. You'll get an email when the credits are added."
          : "Got it. If there's room you'll get an email with a code, usually within a day."}
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors">
        {label ?? (kind === 'credits' ? 'Ask for more credits' : "No code? Ask for one")}
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3 text-left">
      {!signedIn && (
        <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className={INPUT} />
      )}
      <textarea
        value={note}
        onChange={e => setNote(e.target.value)}
        rows={3}
        maxLength={1000}
        placeholder={kind === 'credits' ? 'What are you using them for? (optional)' : 'Your X or LinkedIn, and what you post about (optional)'}
        className={INPUT}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <button
        type="submit"
        disabled={state === 'sending'}
        className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-md border border-border bg-card text-foreground text-sm font-medium hover:bg-accent transition-colors disabled:opacity-50"
      >
        {state === 'sending' && <Loader2 size={14} className="animate-spin" />}
        {kind === 'credits' ? 'Ask for credits' : 'Ask for an invite'}
      </button>
    </form>
  );
}
