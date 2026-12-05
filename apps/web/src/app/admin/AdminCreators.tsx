'use client';

import { useCallback, useEffect, useState } from 'react';
import { inputClass } from '@/components/Pickers';
import { api } from '@/lib/client-api';

interface Row {
  id: string; about: string; links: string | null; country: string | null; createdAt: string;
  user: { id: string; email: string; displayName: string | null; channelHandle: string | null };
}
interface Invite { id: string; email: string | null; note: string | null; expiresAt: string; usedAt: string | null }

/**
 * Who may upload. Applications wait here for a decision (approving lets the person upload at once; rejecting needs a
 * reason they will see), and invitation codes can be made for people you want to bring in directly. A code is shown
 * once, so copy it before leaving.
 */
export function AdminCreators() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [email, setEmail] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [fresh, setFresh] = useState<{ code: string; email: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [a, i] = await Promise.all([api<{ applications: Row[] }>('/admin/creators/applications'), api<{ invites: Invite[] }>('/admin/creators/invites')]);
      setRows(a.applications); setInvites(i.invites);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const decide = async (r: Row, decision: 'APPROVED' | 'REJECTED') => {
    setError(null);
    try { await api(`/admin/creators/applications/${r.id}/review`, { body: { decision, note: notes[r.id] ?? '' } }); await load(); } catch (e) { setError((e as Error).message); }
  };
  const makeInvite = async () => {
    setError(null);
    try {
      const r = await api<{ code: string; email: string | null }>('/admin/creators/invites', { body: { email: email.trim() || undefined, note: inviteNote.trim() || undefined } });
      setFresh(r); setEmail(''); setInviteNote(''); await load();
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <section>
      <h2 className="text-[18px] font-semibold">Creators asking to upload ({rows?.length ?? 0})</h2>
      <p className="text-[13px] text-muted">Look at their links before approving. Approving lets the person upload at once; a rejection needs a reason, which they will see.</p>
      {error && <p role="alert" className="mt-2 rounded-xl bg-danger/10 px-3 py-2 text-[14px] text-danger">{error}</p>}
      <ul className="mt-2 space-y-2">
        {rows?.map((r) => (
          <li key={r.id} className="rounded-2xl border border-line p-4">
            <p className="font-semibold">{r.user.displayName ?? r.user.email} <span className="font-normal text-muted">· {r.user.email}{r.user.channelHandle ? ` · @${r.user.channelHandle}` : ''}{r.country ? ` · ${r.country}` : ''}</span></p>
            <p className="mt-1 whitespace-pre-wrap text-[14px]">{r.about}</p>
            {r.links && <p className="mt-1 whitespace-pre-wrap break-all text-[13px] text-muted">{r.links}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <input aria-label="Note for the applicant" className={`${inputClass} max-w-sm`} placeholder="Note (required to reject)" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
              <button type="button" onClick={() => void decide(r, 'APPROVED')} className="h-10 rounded-xl bg-brand px-4 text-sm font-semibold text-on-brand">Approve</button>
              <button type="button" onClick={() => void decide(r, 'REJECTED')} className="h-10 rounded-xl border border-line px-4 text-sm font-semibold text-danger">Reject</button>
            </div>
          </li>
        ))}
        {rows?.length === 0 && <li className="text-[14px] text-muted">No applications waiting.</li>}
      </ul>

      <h3 className="mt-6 text-[16px] font-semibold">Invite a creator</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        <input aria-label="Their email (optional)" className={`${inputClass} max-w-xs`} placeholder="Their email (optional: only they can use it)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input aria-label="Note for yourself" className={`${inputClass} max-w-xs`} placeholder="Note for yourself" value={inviteNote} onChange={(e) => setInviteNote(e.target.value)} />
        <button type="button" onClick={() => void makeInvite()} className="h-10 rounded-xl bg-brand px-4 text-sm font-semibold text-on-brand">Make code</button>
      </div>
      {fresh && <p role="status" className="mt-2 rounded-xl bg-brand-soft px-3 py-2 text-[14px] text-brand">Code{fresh.email ? ` for ${fresh.email}` : ''}: <b className="select-all font-mono">{fresh.code}</b>. It is shown only now. It works once and expires in 14 days.</p>}
      <ul className="mt-2 space-y-1 text-[13px] text-muted">
        {invites.slice(0, 10).map((i) => <li key={i.id}>{i.email ?? 'anyone'}{i.note ? ` · ${i.note}` : ''} · {i.usedAt ? 'used' : new Date(i.expiresAt) < new Date() ? 'expired' : 'open'}</li>)}
      </ul>
    </section>
  );
}
