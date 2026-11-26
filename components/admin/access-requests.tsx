'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

interface AccessRequest {
  id: string;
  kind: 'access' | 'credits';
  email: string;
  name: string | null;
  note: string | null;
  status: string;
  inviteCode: string | null;
  createdAt: string;
}

export function AccessRequests() {
  const [rows, setRows] = useState<AccessRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const res = await fetch('/api/admin/access-requests');
    if (res.ok) setRows(await res.json() as AccessRequest[]);
    setLoading(false);
  }
  useEffect(() => { Promise.resolve().then(() => load()); }, []);

  async function decide(id: string, action: 'approve' | 'dismiss') {
    setBusy(id);
    setMsg('');
    try {
      const res = await fetch('/api/admin/access-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      const data = await res.json() as { error?: string; code?: string; mailed?: boolean; balance?: number };
      if (!res.ok) setMsg(data.error ?? 'Failed');
      else if (data.code) setMsg(data.mailed ? `Sent ${data.code} by email.` : `Code ${data.code} made, but the email failed. Send it yourself.`);
      else if (data.balance !== undefined) setMsg(`Added credits, balance now ${data.balance}.`);
      await load();
    } finally {
      setBusy(null);
    }
  }

  const pending = rows.filter(r => r.status === 'pending');

  return (
    <section>
      <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
        Requests ({pending.length})
      </h2>
      {msg && <p className="text-xs text-foreground mb-2">{msg}</p>}
      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 size={13} className="animate-spin" /> Loading...</div>
      ) : pending.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nobody waiting.</p>
      ) : (
        <div className="border border-border rounded-lg bg-card divide-y divide-border">
          {pending.map(r => (
            <div key={r.id} className="px-4 py-3 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm text-foreground">
                  {r.name ? `${r.name} · ` : ''}{r.email}
                  <span className="ml-2 text-[10px] text-muted-foreground uppercase tracking-wider">{r.kind === 'credits' ? 'credits' : 'access'}</span>
                </p>
                {r.note && <p className="text-xs text-muted-foreground mt-1 whitespace-pre-wrap">{r.note}</p>}
                <p className="text-[11px] text-muted-foreground mt-1">{new Date(r.createdAt).toLocaleString()}</p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  onClick={() => decide(r.id, 'approve')}
                  disabled={busy === r.id}
                  className="text-xs px-3 py-1.5 bg-foreground text-background rounded-md disabled:opacity-50"
                >
                  {r.kind === 'credits' ? 'Add 1,000 credits' : 'Send invite'}
                </button>
                <button
                  onClick={() => decide(r.id, 'dismiss')}
                  disabled={busy === r.id}
                  className="text-xs px-3 py-1.5 border border-border rounded-md text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
