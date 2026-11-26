'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoothDraft, BoothRead, BoothRedraft, BoothRule } from '@/lib/booth/types';

type Stage = 'attract' | 'read' | 'draft' | 'rule' | 'ask' | 'end';

interface QrCode { path: string; size: number; text: string }

interface Props {
  model: { label: string; warn: boolean };
  qr: QrCode[];
}

const STEP_MS = 8000;
const ABORT_MS = 8600;

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ABORT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: (body as { error?: string }).error ?? `request failed (${res.status})` };
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, error: 'the request ran past 8 seconds and was dropped' };
  } finally {
    clearTimeout(timer);
  }
}

type Pending = { pending?: boolean };

/**
 * A step that is still running comes back marked pending with a stand-in on
 * screen. Ask again until the real one lands, so nothing waits and nothing is
 * thrown away.
 */
async function poll<T extends Pending>(
  fetcher: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>,
  onData: (data: T) => void,
  maxMs = 45000,
): Promise<string | null> {
  const until = Date.now() + maxMs;
  for (;;) {
    const res = await fetcher();
    if (!res.ok) return res.error;
    onData(res.data);
    if (!res.data.pending || Date.now() > until) return null;
    await new Promise((r) => setTimeout(r, 1200));
  }
}

function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return '?';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function secs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

// ─── pieces ─────────────────────────────────────────────────────────────────

function Card({ children, accent = false, className = '' }: { children: React.ReactNode; accent?: boolean; className?: string }) {
  return (
    <div
      className={`rounded-2xl bg-card border ${accent ? 'border-primary/40' : 'border-border'} shadow-[0_1px_2px_rgba(55,53,47,0.04),0_8px_24px_-16px_rgba(55,53,47,0.18)] ${className}`}
    >
      {children}
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] tracking-wide text-muted-foreground lowercase">{children}</p>;
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="px-6 py-5">
      <Label>{label}</Label>
      <p className="mt-2 font-semibold tabular-nums" style={{ fontSize: 'clamp(30px, 3.2vw, 48px)', lineHeight: 1.05 }}>{value}</p>
      {note ? <p className="mt-1 text-[15px] text-muted-foreground">{note}</p> : null}
    </Card>
  );
}

function Waiting({ since, what }: { since: number; what: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  const elapsed = now - since;
  return (
    <p className="text-[17px] text-muted-foreground tabular-nums">
      {what} {secs(elapsed)}
      {elapsed > STEP_MS ? ', past the eight second cap, falling back' : ''}
    </p>
  );
}

function draftSize(a: string, b: string): string {
  const n = Math.max(a.length, b.length);
  if (n > 1100) return 'clamp(13px, 1.02vw, 17px)';
  if (n > 850) return 'clamp(14px, 1.12vw, 19px)';
  if (n > 600) return 'clamp(15px, 1.25vw, 21px)';
  return 'clamp(17px, 1.45vw, 24px)';
}

function clamp(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}...` : text;
}

function Note({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <p className="text-[15px] text-muted-foreground">{children}</p>;
}

function Qr({ code, caption }: { code: QrCode; caption: string }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <Card className="p-4">
        <svg viewBox={`0 0 ${code.size} ${code.size}`} width={190} height={190} shapeRendering="crispEdges" role="img" aria-label={code.text}>
          <rect width={code.size} height={code.size} fill="#FFFFFF" />
          <path d={code.path} fill="#37352F" />
        </svg>
      </Card>
      <p className="text-[16px] text-muted-foreground">{caption}</p>
    </div>
  );
}

// ─── screen ─────────────────────────────────────────────────────────────────

export function BoothScreen({ model, qr }: Props) {
  const [stage, setStage] = useState<Stage>('attract');
  const [handle, setHandle] = useState('');
  const [safe, setSafe] = useState(false);
  const [primed, setPrimed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [read, setRead] = useState<BoothRead | null>(null);
  const [lines, setLines] = useState<string[] | null>(null);
  const [linesNote, setLinesNote] = useState<string | null>(null);
  const [draft, setDraft] = useState<BoothDraft | null>(null);
  const [edited, setEdited] = useState('');
  const [rule, setRule] = useState<BoothRule | null>(null);
  const [redraft, setRedraft] = useState<{ text: string; note: string | null } | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [spoken, setSpoken] = useState<{ text: string; ms: number } | null>(null);
  const [contact, setContact] = useState('');
  const [saved, setSaved] = useState(false);

  const [waitSince, setWaitSince] = useState(0);
  const [timing, setTiming] = useState<{ read?: number; draft?: number }>({});
  const busy = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const contactRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    busy.current = false;
    setStage('attract');
    setHandle('');
    setPrimed(null);
    setError(null);
    setRead(null);
    setLines(null);
    setLinesNote(null);
    setDraft(null);
    setEdited('');
    setRule(null);
    setRedraft(null);
    setQuestion(null);
    setAnswer('');
    setSpoken(null);
    setContact('');
    setSaved(false);
    setWaitSince(0);
    setTiming({});
    setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  const loadDraft = useCallback(async (h: string, isSafe: boolean, from: number) => {
    const err = await poll<BoothDraft>(
      () => call<BoothDraft>(`/api/booth/draft?handle=${encodeURIComponent(h)}${isSafe ? '&safe=1' : ''}`),
      (data) => {
        setDraft(data);
        setEdited(data.theirs);
        if (!data.pending) setTiming((t) => ({ ...t, draft: t.draft ?? Date.now() - from }));
      },
    );
    if (err) setError(err);
  }, []);

  /** Fetched while they are still reading the numbers, so the interview opens instantly. */
  const primeQuestion = useCallback(async (h: string, isSafe: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 40000);
    try {
      const res = await fetch(`/api/booth/question?handle=${encodeURIComponent(h)}${isSafe ? '&safe=1' : ''}`, { signal: controller.signal });
      const data = await res.json().catch(() => null) as { question?: string } | null;
      if (data?.question) setQuestion(data.question);
    } catch {
      // The fallback question in ask() covers this.
    } finally {
      clearTimeout(timer);
    }
  }, []);

  const go = useCallback(async () => {
    const h = handle.trim().replace(/^@/, '');
    if (!h || busy.current) return;
    busy.current = true;
    const from = Date.now();
    setWaitSince(from);
    setError(null);
    setStage('read');

    const res = await call<{ read: BoothRead }>('/api/booth/read', { method: 'POST', body: JSON.stringify({ handle: h, safe }) });
    busy.current = false;
    if (!res.ok) {
      setError(res.error);
      setStage('attract');
      return;
    }
    setRead(res.data.read);
    setLines(res.data.read.lines);
    void primeQuestion(h, safe);
    setTiming({ read: Date.now() - from });

    void poll<{ lines: string[]; note: string | null; pending?: boolean }>(
      () => call(`/api/booth/voice?handle=${encodeURIComponent(h)}${safe ? '&safe=1' : ''}`),
      (data) => { setLines(data.lines); setLinesNote(data.note); },
      35000,
    );
    void loadDraft(h, safe, from);
  }, [handle, safe, loadDraft, primeQuestion]);

  const prime = useCallback(async () => {
    const h = handle.trim().replace(/^@/, '');
    if (!h || busy.current || stage !== 'attract') return;
    busy.current = true;
    setPrimed(`pulling @${h}`);
    const res = await call<{ handle: string; postsRead: number; ms: number; live: boolean }>('/api/booth/prime', { method: 'POST', body: JSON.stringify({ handle: h }) });
    busy.current = false;
    setPrimed(res.ok
      ? `primed @${res.data.handle}, ${res.data.postsRead} posts in ${secs(res.data.ms)}${res.data.live ? '' : ', from cache'}`
      : `prime failed, ${res.error}`);
  }, [handle, stage]);

  const teach = useCallback(async () => {
    if (!read || !draft || busy.current) return;
    if (edited.trim() === draft.theirs.trim()) {
      setError('change a line first, then hit cmd enter');
      return;
    }
    busy.current = true;
    setError(null);
    setWaitSince(Date.now());
    const body = JSON.stringify({ handle: read.handle, original: draft.theirs, revised: edited });
    const seen: BoothRule[] = [];
    const ruleErr = await poll<BoothRule>(
      () => call<BoothRule>('/api/booth/rule', { method: 'POST', body }),
      (data) => { setRule(data); seen.push(data); },
    );
    busy.current = false;
    if (ruleErr) { setError(ruleErr); return; }
    const learned = seen.at(-1);
    if (!learned || (!learned.stored && !learned.rule)) return;

    setWaitSince(Date.now());
    busy.current = true;
    const redraftErr = await poll<BoothRedraft>(
      () => call<BoothRedraft>('/api/booth/redraft', { method: 'POST', body: JSON.stringify({ handle: read.handle, previous: edited }) }),
      (data) => setRedraft({ text: data.text, note: data.note }),
    );
    busy.current = false;
    if (redraftErr) setRedraft({ text: edited, note: redraftErr });
    // Hand the keyboard back, so enter moves to the last screen instead of
    // typing another line into their draft.
    editRef.current?.blur();
  }, [read, draft, edited]);

  const saveLead = useCallback(async () => {
    if (!contact.trim() || busy.current) return;
    busy.current = true;
    const res = await call<{ saved: boolean }>('/api/booth/lead', { method: 'POST', body: JSON.stringify({ handle: read?.handle ?? '', contact, note: rule?.rule ?? null }) });
    busy.current = false;
    if (res.ok) setSaved(true);
    else setError(res.error);
  }, [contact, read, rule]);

  const askRef = useRef<HTMLTextAreaElement>(null);

  /** The interview beat. One question from their own account, then what they say becomes a post. */
  const ask = useCallback(async () => {
    const h = read?.handle ?? handle.trim().replace(/^@/, '');
    if (!h) return;
    setStage('ask');
    setSpoken(null);
    setAnswer('');
    setTimeout(() => askRef.current?.focus(), 0);
    if (!question) await primeQuestion(h, safe);
  }, [read, handle, safe, question, primeQuestion]);

  const speak = useCallback(async () => {
    const h = read?.handle ?? handle.trim().replace(/^@/, '');
    if (!answer.trim() || busy.current) return;
    busy.current = true;
    const from = Date.now();
    setWaitSince(from);
    setSpoken(null);
    const res = await call<{ text: string; ms: number }>('/api/booth/interview', {
      method: 'POST',
      body: JSON.stringify({ handle: h, question, answer, safe }),
    });
    busy.current = false;
    if (res.ok) setSpoken({ text: res.data.text, ms: Date.now() - from });
    else setError(res.error);
  }, [answer, question, read, handle, safe]);

  const advance = useCallback(() => {
    if (stage === 'attract') void go();
    else if (stage === 'read') { setWaitSince(Date.now()); setStage('draft'); }
    else if (stage === 'draft') { setStage('rule'); setTimeout(() => editRef.current?.focus(), 0); }
    else if (stage === 'rule') { setStage('end'); setTimeout(() => contactRef.current?.focus(), 0); }
    else if (stage === 'ask') { setStage('end'); setTimeout(() => contactRef.current?.focus(), 0); }
    else if (stage === 'end') void saveLead();
  }, [stage, go, saveLead]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');

      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (stage === 'rule') void teach();
        else if (stage === 'ask') void speak();
        return;
      }
      if (e.key === 'Escape') { reset(); return; }
      if (typing) {
        // A textarea is where he edits their draft, so Enter has to stay Enter.
        if (e.key === 'Enter' && el.tagName !== 'TEXTAREA') { e.preventDefault(); advance(); }
        return;
      }
      if (e.key === 'Enter') { e.preventDefault(); advance(); return; }
      const k = e.key.toLowerCase();
      if (k === 'r') { e.preventDefault(); reset(); }
      else if (k === 'p') { e.preventDefault(); void prime(); }
      else if (k === 's') { e.preventDefault(); setSafe((v) => !v); }
      else if (k === 'i') { e.preventDefault(); void ask(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advance, prime, reset, teach, ask, speak, stage]);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const metricWord = read?.metric === 'views' ? 'views' : 'likes';

  return (
    <main className="h-screen overflow-hidden bg-background text-foreground flex flex-col">
      <div className="flex-1 min-h-0 flex flex-col px-[5vw] py-[4vh] max-w-[1600px] w-full mx-auto">

        {/* ── attract ─────────────────────────────────────────────────── */}
        {stage === 'attract' && (
          <div className="flex-1 flex flex-col justify-center gap-10">
            <h1 className="font-semibold max-w-[20ch]" style={{ fontSize: 'clamp(40px, 5.4vw, 82px)', lineHeight: 1.04, letterSpacing: '-0.02em' }}>
              lore reads your last 10 posts and writes the next one in your voice
            </h1>
            <div className="flex items-center gap-4">
              <span className="text-muted-foreground" style={{ fontSize: 'clamp(28px, 3vw, 44px)' }}>@</span>
              <input
                ref={inputRef}
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="handle"
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                className="bg-transparent border-0 border-b-2 border-border focus:border-primary outline-none py-2 w-[min(620px,60vw)] font-medium"
                style={{ fontSize: 'clamp(28px, 3vw, 44px)' }}
              />
            </div>
            {primed ? <Note>{primed}</Note> : null}
            {error ? <p className="text-[17px] text-destructive">{error}</p> : null}
          </div>
        )}

        {/* ── read ────────────────────────────────────────────────────── */}
        {stage === 'read' && (
          <div className="flex-1 flex flex-col gap-7">
            <div className="flex items-baseline gap-5 flex-wrap">
              <h1 className="font-semibold" style={{ fontSize: 'clamp(32px, 3.6vw, 56px)', lineHeight: 1 }}>@{read?.handle ?? handle}</h1>
              {read?.span ? <span className="text-[18px] text-muted-foreground">{read.span}</span> : null}
            </div>

            {!read ? (
              <Waiting since={waitSince} what={`reading @${handle} through the X api,`} />
            ) : (
              <>
                <div className="grid grid-cols-3 gap-5">
                  <Stat label="followers" value={fmt(read.followers)} />
                  <Stat label="posts read" value={String(read.postsRead)} note={read.live ? 'pulled just now' : 'from cache'} />
                  <Stat label={`median ${metricWord}`} value={fmt(read.median)} note={read.best ? `best one did ${fmt(read.metric === 'views' ? read.best.views : read.best.likes)}` : undefined} />
                </div>

                {read.best ? (
                  <Card className="px-7 py-6">
                    <Label>their best post of the ten</Label>
                    <p className="mt-3 whitespace-pre-wrap line-clamp-5" style={{ fontSize: 'clamp(17px, 1.35vw, 22px)', lineHeight: 1.45 }}>{clamp(read.best.text, 420)}</p>
                  </Card>
                ) : null}

                <div>
                  <Label>what it picked up</Label>
                  <ul className="mt-3 space-y-2">
                    {(lines ?? read.lines).map((line, i) => (
                      <li key={i} className="flex gap-3" style={{ fontSize: 'clamp(17px, 1.45vw, 24px)', lineHeight: 1.4 }}>
                        <span className="text-primary">{i + 1}</span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 space-y-1">
                    <Note>{linesNote}</Note>
                    <Note>{read.note}</Note>
                  </div>
                </div>

                <p className="text-[15px] text-muted-foreground mt-auto">
                  this is running on my laptop, off your public posts, and it gets deleted after the event
                </p>
              </>
            )}
          </div>
        )}

        {/* ── draft ───────────────────────────────────────────────────── */}
        {stage === 'draft' && (
          <div className="flex-1 min-h-0 flex flex-col gap-6">
            <div>
              <Label>same topic, both sides{draft ? `, ${draft.topicSource}` : ''}</Label>
              <h1 className="font-semibold mt-1 truncate" style={{ fontSize: 'clamp(20px, 1.9vw, 30px)', lineHeight: 1.2 }}>{draft ? clamp(draft.topic, 78) : 'picking a topic from their own posts'}</h1>
            </div>

            {!draft ? (
              <Waiting since={waitSince} what="writing both versions," />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-6 flex-1 min-h-0">
                  <Card className="px-7 py-6 flex flex-col min-h-0">
                    <Label>generic ai</Label>
                    <p className="mt-4 whitespace-pre-wrap overflow-y-auto min-h-0 pr-1" style={{ fontSize: draftSize(draft.generic, draft.theirs), lineHeight: 1.5 }}>{draft.generic}</p>
                  </Card>
                  <Card accent className="px-7 py-6 flex flex-col min-h-0">
                    <Label>written through @{read?.handle}</Label>
                    <p className="mt-4 whitespace-pre-wrap overflow-y-auto min-h-0 pr-1" style={{ fontSize: draftSize(draft.generic, draft.theirs), lineHeight: 1.5 }}>{draft.theirs}</p>
                  </Card>
                </div>
                <div className="space-y-1">
                  <Note>{draft.note}</Note>
                  <p className="text-[15px] text-muted-foreground">press enter and change one line of theirs</p>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── rule ────────────────────────────────────────────────────── */}
        {stage === 'rule' && (
          <div className="flex-1 min-h-0 flex flex-col gap-6">
            <div>
              <Label>change one line, then press cmd enter</Label>
              <h1 className="font-semibold mt-1" style={{ fontSize: 'clamp(24px, 2.4vw, 38px)' }}>teach it something</h1>
            </div>

            <div className="grid grid-cols-2 gap-6 flex-1 min-h-0">
              <Card accent className="px-7 py-6 flex flex-col min-h-0">
                <Label>their draft, yours to edit</Label>
                <textarea
                  ref={editRef}
                  value={edited}
                  onChange={(e) => setEdited(e.target.value)}
                  spellCheck={false}
                  className="mt-4 flex-1 w-full bg-transparent outline-none resize-none"
                  style={{ fontSize: 'clamp(17px, 1.45vw, 24px)', lineHeight: 1.5 }}
                />
              </Card>

              <div className="flex flex-col gap-6 min-h-0 overflow-y-auto pr-1">
                {!rule ? (
                  <Card className="px-7 py-6">
                    <Label>what lore learns</Label>
                    <p className="mt-4 text-[18px] text-muted-foreground">nothing yet. edit a line on the left and press cmd enter</p>
                  </Card>
                ) : (
                  <Card className="px-7 py-6 border-l-4 border-l-primary">
                    <Label>{rule.stored ? 'stored as a rule on this brand' : 'not stored'}</Label>
                    <p className="mt-3" style={{ fontSize: 'clamp(17px, 1.4vw, 23px)', lineHeight: 1.4 }}>{rule.rule || rule.note}</p>
                    <p className="mt-3 text-[15px] text-muted-foreground">{rule.kind ? `${rule.kind.replace(/_/g, ' ')}, ${secs(rule.ms)}` : ''}</p>
                  </Card>
                )}

                {rule && !redraft ? <Waiting since={waitSince} what="writing it again with the rule applied," /> : null}

                {redraft ? (
                  <Card className="px-7 py-6">
                    <Label>same topic again, rule applied</Label>
                    <p className="mt-4 whitespace-pre-wrap" style={{ fontSize: 'clamp(17px, 1.4vw, 23px)', lineHeight: 1.5 }}>{redraft.text}</p>
                    <div className="mt-3"><Note>{redraft.note}</Note></div>
                  </Card>
                ) : null}
              </div>
            </div>
            {error ? <p className="text-[16px] text-destructive">{error}</p> : null}
          </div>
        )}

        {/* ── interview ───────────────────────────────────────────────── */}
        {stage === 'ask' && (
          <div className="flex-1 min-h-0 flex flex-col gap-6">
            <div>
              <Label>talk for thirty seconds, then press cmd enter</Label>
              <h1 className="font-semibold mt-1" style={{ fontSize: 'clamp(30px, 3.4vw, 54px)', lineHeight: 1.15 }}>
                {question ?? 'picking a question from their own posts'}
              </h1>
            </div>

            <div className="grid grid-cols-2 gap-6 flex-1 min-h-0">
              <Card accent className="px-7 py-6 flex flex-col min-h-0">
                <Label>what you said</Label>
                <textarea
                  ref={askRef}
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  spellCheck={false}
                  placeholder="type it or dictate it"
                  className="mt-4 flex-1 w-full bg-transparent outline-none resize-none placeholder:text-muted-foreground"
                  style={{ fontSize: 'clamp(17px, 1.45vw, 24px)', lineHeight: 1.5 }}
                />
              </Card>

              <div className="flex flex-col gap-6 min-h-0 overflow-y-auto pr-1">
                {!spoken && waitSince ? <Waiting since={waitSince} what="writing it in their voice," /> : null}
                {spoken ? (
                  <Card className="px-7 py-6 border-l-4 border-l-primary">
                    <Label>their post, from what they just said</Label>
                    <p className="mt-4 whitespace-pre-wrap" style={{ fontSize: 'clamp(17px, 1.4vw, 23px)', lineHeight: 1.5 }}>{spoken.text}</p>
                    <p className="mt-3 text-[15px] text-muted-foreground tabular-nums">{secs(spoken.ms)}, nothing else typed</p>
                  </Card>
                ) : null}
                {!spoken && !waitSince ? (
                  <Card className="px-7 py-6">
                    <Label>what lore does with it</Label>
                    <p className="mt-4 text-[18px] text-muted-foreground">answer the question on the left and press cmd enter</p>
                  </Card>
                ) : null}
              </div>
            </div>
          </div>
        )}

        {/* ── end ─────────────────────────────────────────────────────── */}
        {stage === 'end' && (
          <div className="flex-1 flex flex-col gap-8">
            <h1 className="font-semibold" style={{ fontSize: 'clamp(30px, 3.2vw, 50px)', lineHeight: 1.1 }}>
              it is free and it runs on your own machine
            </h1>
            <div className="flex gap-12 flex-wrap">
              <Qr code={qr[0]} caption="trylore.xyz" />
              <Qr code={qr[1]} caption="github.com/veds260/lore" />
              <div className="flex-1 min-w-[320px] flex flex-col justify-center gap-4">
                <Label>where do I send this draft</Label>
                <input
                  ref={contactRef}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="email or handle"
                  spellCheck={false}
                  className="bg-transparent border-0 border-b-2 border-border focus:border-primary outline-none py-2 w-full"
                  style={{ fontSize: 'clamp(22px, 2vw, 32px)' }}
                />
                <p className="text-[16px] text-muted-foreground">
                  {saved ? 'saved to the leads file, press r for the next person' : 'press enter to save it'}
                </p>
              </div>
            </div>
            {error ? <p className="text-[16px] text-destructive">{error}</p> : null}
          </div>
        )}
      </div>

      {/* ── footer ────────────────────────────────────────────────────── */}
      <footer className="px-[5vw] py-4 border-t border-border flex items-center justify-between gap-6 text-[14px] text-muted-foreground">
        <span>enter go · r reset · p prime · s safe mode · i interview · cmd enter send</span>
        <span className="flex items-center gap-5 tabular-nums">
          {timing.read ? <span>read {secs(timing.read)}</span> : null}
          {timing.draft ? <span>draft {secs(timing.draft)}</span> : null}
          {safe ? <span className="text-primary">safe mode on</span> : null}
          <span className={model.warn ? 'text-destructive' : ''}>{model.label}</span>
        </span>
      </footer>
    </main>
  );
}
