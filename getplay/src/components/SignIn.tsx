import { useEffect, useRef, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Mail, X } from 'lucide-react';
import { api } from '../api';
import { GlassButton } from './GlassCard';
import { Logo } from './Logo';

const RESEND_AFTER = 30;

/**
 * Sign in or create an account with a six-digit code sent by email (no password). The same sheet does both: the
 * account is created at the first sign-in.
 */
export function SignIn({ reason, onDone, onClose }: { reason: string | null; onDone: () => void; onClose: () => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const codeBox = useRef<HTMLInputElement>(null);
  const emailBox = useRef<HTMLInputElement>(null);

  // Focused without scrolling: the sheet is still sliding in from below the screen.
  useEffect(() => { (step === 'email' ? emailBox : codeBox).current?.focus({ preventScroll: true }); }, [step]);
  useEffect(() => { if (wait <= 0) return; const t = window.setTimeout(() => setWait((w) => w - 1), 1000); return () => window.clearTimeout(t); }, [wait]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try { const r = await api.requestCode(email.trim()); setEmail(r.email); setStep('code'); setCode(''); setWait(RESEND_AFTER); }
    catch (err) { setError(err instanceof Error ? err.message : 'The code could not be sent.'); }
    finally { setBusy(false); }
  };

  const verify = async (value = code) => {
    if (busy || value.length !== 6) return;
    setBusy(true); setError(null);
    try { await api.verifyCode(email, value); onDone(); }
    catch (err) { setError(err instanceof Error ? err.message : 'That code did not work.'); setCode(''); codeBox.current?.focus(); }
    finally { setBusy(false); }
  };

  const field = 'min-h-12 w-full rounded-2xl border border-white/25 bg-white/10 px-4 text-[16px] placeholder:text-white/55 focus:border-lime focus:outline-none';
  const primary = 'mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-lime font-semibold text-base shadow-[0_0_24px_rgba(198,255,61,0.35)] transition disabled:opacity-50';

  return (
    <motion.div role="dialog" aria-modal="true" aria-labelledby="signin-title" className="glass glass-reading absolute inset-x-2 bottom-2 z-50 overflow-hidden rounded-[28px] p-6 pt-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:w-[400px] sm:-translate-x-1/2 sm:-translate-y-1/2"
      initial={{ y: '105%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '105%', opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
      {/* The Imigongo band along the top of the sheet. */}
      <div aria-hidden className="imigongo-band absolute inset-x-0 top-0" />
      <div className="flex items-center justify-between">
        {step === 'code'
          ? <GlassButton label="Use another email" onClick={() => { setStep('email'); setError(null); }} className="rounded-full"><ArrowLeft size={20} /></GlassButton>
          : <Logo size={36} />}
        <GlassButton label="Close" onClick={onClose} className="rounded-full"><X size={20} /></GlassButton>
      </div>

      {step === 'email' ? (
        <form onSubmit={send} className="mt-5">
          <h2 id="signin-title" className="font-display text-[22px] font-bold leading-tight">{reason ?? 'Sign in to Getplay'}</h2>
          <p className="mt-2 text-[15px] text-white/85">We email you a six-digit code. New here? The same code creates your account.</p>
          <label className="mt-5 block text-[13px] font-semibold text-white/85" htmlFor="gp-email">Email</label>
          <input id="gp-email" ref={emailBox} type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={`${field} mt-1.5`} />
          {error && <p role="alert" className="mt-3 text-[14px] font-semibold text-pink">{error}</p>}
          <button type="submit" disabled={busy || !email.trim()} className={primary}>{busy ? 'Sending…' : 'Email me a code'}</button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void verify(); }} className="mt-5">
          <h2 id="signin-title" className="font-display text-[22px] font-bold leading-tight">Check your email</h2>
          <p className="mt-2 flex items-start gap-2 text-[15px] text-white/85"><Mail size={18} className="mt-0.5 shrink-0" aria-hidden /><span>Enter the code we sent to <span className="break-all font-semibold text-white">{email}</span>. It works for 10 minutes.</span></p>
          <label className="sr-only" htmlFor="gp-code">Six-digit code</label>
          <input id="gp-code" ref={codeBox} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code}
            onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) void verify(v); }}
            placeholder="000000" className={`${field} mt-5 text-center font-display text-[28px] tracking-[0.5em]`} />
          {error && <p role="alert" className="mt-3 text-[14px] font-semibold text-pink">{error}</p>}
          <button type="submit" disabled={busy || code.length !== 6} className={primary}>{busy ? 'Checking…' : 'Sign in'}</button>
          <button type="button" disabled={wait > 0 || busy} onClick={() => void send()} className="mt-2 min-h-11 w-full text-[14px] font-semibold text-white/85 disabled:text-white/50">
            {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
          </button>
        </form>
      )}
    </motion.div>
  );
}
