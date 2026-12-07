'use client';

import { useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { Dialog, buttonClass } from '@/components/Dialog';
import { api } from '@/lib/client-api';
import { useT } from '@/components/shell/ShellContext';

interface Balance { allowance: number; used: number; left: number; resetsAt: string; perSpace: number }
interface Sent { given: number; left: number; toThisSpace: number; reason: 'ok' | 'own' | 'empty' | 'space-limit'; perSpace: number }

/**
 * Send more than one Spark to a video. Sparks come from the month's allowance; with watch time and views they decide
 * each creator's part of the monthly community pool.
 */
export function SendSparks({ videoId, open, onClose, onSent }: { videoId: string; open: boolean; onClose: () => void; onSent?: (given: number) => void }) {
  const t = useT();
  const [balance, setBalance] = useState<Balance | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setResult(null); setError(null);
    api<Balance>('/me/sparks').then(setBalance).catch((e: Error) => setError(e.message));
  }, [open]);

  const send = async (amount: number) => {
    setBusy(true); setError(null);
    try {
      const r = await api<Sent>(`/videos/${videoId}/sparks`, { body: { amount } });
      setBalance((b) => (b ? { ...b, left: r.left, used: b.allowance - r.left } : b));
      setResult(r.reason === 'ok' ? t('sparks.given', { given: r.given, left: r.left })
        : r.reason === 'empty' ? t('sparks.empty') : r.reason === 'space-limit' ? t('sparks.spaceLimit', { max: r.perSpace }) : t('sparks.own'));
      if (r.given) onSent?.(r.given);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} title={t('sparks.send')} footer={<button type="button" className={buttonClass.primary} onClick={onClose}>{t('sparks.done')}</button>}>
      <p className="text-[14px] leading-6 text-muted">{balance ? t('sparks.help', { left: balance.left, allowance: balance.allowance, max: balance.perSpace }) : t('upload.preparing')}</p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {[5, 10, 20].map((n) => (
          <button key={n} type="button" disabled={busy || !balance || balance.left === 0} onClick={() => void send(n)}
            className="flex h-14 flex-col items-center justify-center rounded-2xl border border-line text-[15px] font-bold hover:border-brand hover:bg-brand-soft disabled:opacity-50">
            <span className="flex items-center gap-1"><Icon.Spark size={16} filled className="text-brand" />{n}</span>
          </button>
        ))}
      </div>
      {result && <p role="status" className="mt-4 rounded-xl bg-brand-soft px-3 py-2 text-[14px] text-brand">{result}</p>}
      {error && <p role="alert" className="mt-4 text-[14px] text-danger">{error}</p>}
    </Dialog>
  );
}
