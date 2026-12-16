'use client';

import { useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { timeAgo } from '@/lib/format';

interface SecretRow { name: string; label: string; purpose: string; hint: string; set: boolean; source: 'app' | 'environment' | null; updatedAt: string | null }
interface Connection { ok: boolean; mode: 'sandbox' | 'live' | null; message: string; checkedAt: string; madeSandboxKeys?: boolean }
interface MobileMoney { momo?: Connection; airtel?: Connection }
type SecretsReply = { secrets: SecretRow[]; mobileMoney?: MobileMoney; saved?: string[] };

/** Keys set up in their own section (MTN MoMo and Airtel Money), not in the general list. */
const isMobileMoney = (name: string) => name.startsWith('MOMO_') || name.startsWith('AIRTEL_');

/**
 * Administration → Secrets: keys for outside services (the AI moderator's Anthropic key and others). Write-only:
 * the server stores them encrypted and never sends a value back. After Save the form closes at once and what was
 * typed is dropped from the page.
 */
export function AdminSecrets() {
  const [rows, setRows] = useState<SecretRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [test, setTest] = useState<Array<{ model: string; ok: boolean; ms: number; decision?: string; error?: string }> | 'busy' | null>(null);

  const [mobile, setMobile] = useState<MobileMoney>({});

  useEffect(() => { api<SecretsReply>('/admin/secrets').then((r) => { setRows(r.secrets); setMobile(r.mobileMoney ?? {}); }).catch((e) => setError((e as Error).message)); }, []);
  const onMobile = (r: SecretsReply) => { setRows(r.secrets); setMobile(r.mobileMoney ?? {}); };

  const close = () => { setValues({}); setOpen(false); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const given = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
    if (!Object.keys(given).length) { close(); return; }
    setBusy(true); setError(null);
    try {
      const r = await api<SecretsReply>('/admin/secrets', { method: 'PUT', body: { values: given } });
      close();
      setRows(r.secrets);
      setMobile(r.mobileMoney ?? {});
      setSaved(r.saved ?? []);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const remove = async (row: SecretRow) => {
    if (!window.confirm(`Remove the saved ${row.label}?`)) return;
    setBusy(true); setError(null);
    try { const r = await api<SecretsReply>('/admin/secrets', { method: 'PUT', body: { values: { [row.name]: '' } } }); setRows(r.secrets); setMobile(r.mobileMoney ?? {}); setSaved(null); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const testAi = async () => {
    setTest('busy'); setError(null);
    try { setTest((await api<{ models: Exclude<typeof test, 'busy' | null> }>('/admin/secrets/test-ai', { method: 'POST' })).models); }
    catch (err) { setTest(null); setError((err as Error).message); }
  };

  if (!rows) return error ? <p role="alert" className="mt-4 rounded-xl bg-danger/10 px-4 py-3 text-danger">{error}</p> : <Icon.Spinner className="mx-auto mt-10 animate-spin text-muted" />;
  return (
    <div className="mt-5 max-w-3xl space-y-4">
      <p className="text-[14px] text-muted">Keys for outside services. They are stored encrypted and are never shown again, not even here: this page only says whether each one is set.</p>
      {saved && <p role="status" className="rounded-xl bg-brand-soft px-4 py-3 text-[14px] text-brand">Saved{saved.length ? ` (${saved.length})` : ''}. Stored encrypted; the values will never be shown again. They take effect within a minute.</p>}
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}

      <ul className="divide-y divide-line rounded-2xl border border-line">
        {rows.filter((r) => !r.name.startsWith('GPU_') && !isMobileMoney(r.name)).map((r) => (
          <li key={r.name} className="flex flex-wrap items-start gap-3 p-4">
            <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${r.set ? 'bg-brand text-on-brand' : 'bg-surface text-muted'}`}>{r.set ? <Icon.Check size={14} /> : null}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">{r.label}</p>
              <p className="text-[13px] text-muted">{r.purpose}</p>
              <p className="mt-1 text-[13px]">{r.source === 'app' ? `Set here${r.updatedAt ? ` ${timeAgo(r.updatedAt)}` : ''}` : r.source === 'environment' ? 'Set in the server environment' : 'Not set'}</p>
            </div>
            {r.name === 'ANTHROPIC_API_KEY' && r.set && (
              <button type="button" disabled={test === 'busy'} onClick={testAi} className="h-9 rounded-xl px-3 text-[13px] font-semibold text-brand hover:bg-brand-soft disabled:opacity-60">{test === 'busy' ? 'Testing…' : 'Test'}</button>
            )}
            {r.source === 'app' && <button type="button" disabled={busy} onClick={() => remove(r)} className="h-9 rounded-xl px-3 text-[13px] font-semibold text-danger hover:bg-danger/10">Remove</button>}
            {r.name === 'ANTHROPIC_API_KEY' && Array.isArray(test) && (
              <ul role="status" aria-label="AI moderator test" className="w-full space-y-1 pl-9 text-[13px]">
                {test.map((m) => (
                  <li key={m.model} className={m.ok ? 'text-brand' : 'text-danger'}>
                    <span className="font-mono">{m.model}</span>: {m.ok ? `works (answered in ${(m.ms / 1000).toFixed(1)} s)` : m.error}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      <MobileMoneySetup rows={rows} state={mobile} onChange={onMobile} />

      <GpuSetup rows={rows} onPassword={(token) => { setSaved(null); setError(null); setValues((v) => ({ ...v, GPU_START_TOKEN: token })); setOpen(true); }} />

      {open ? (
        <form onSubmit={save} autoComplete="off" className="space-y-4 rounded-2xl border border-line p-4" aria-label="Add or replace keys">
          {rows.filter((r) => !isMobileMoney(r.name)).map((r) => (
            <label key={r.name} className="block">
              <span className="text-[14px] font-medium">{r.label}</span>
              <input type="password" name={`secret-${r.name}`} autoComplete="new-password" spellCheck={false} placeholder={r.set ? 'Leave empty to keep the current key' : r.hint}
                value={values[r.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [r.name]: e.target.value }))}
                className="mt-1 h-11 w-full rounded-xl border border-line bg-elevated px-3 font-mono text-[14px]" />
            </label>
          ))}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="h-10 rounded-xl bg-ink px-4 text-[14px] font-semibold text-bg disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" disabled={busy} onClick={close} className="h-10 rounded-xl px-4 text-[14px] font-semibold">Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => { setSaved(null); setError(null); setOpen(true); }} className="h-10 rounded-xl bg-ink px-4 text-[14px] font-semibold text-bg">Add or replace keys</button>
      )}
    </div>
  );
}

const MODAL_STEPS: Array<{ title: string; body: React.ReactNode; code?: string }> = [
  { title: 'Make a free Modal account', body: <>Sign up at <a href="https://modal.com/signup" target="_blank" rel="noreferrer" className="font-semibold text-brand underline">modal.com</a>. The free monthly credit pays for many hours of a small GPU; it only runs while videos are waiting.</> },
  { title: 'Connect your computer to Modal', body: 'On the computer that has the Getplay code, in a terminal:', code: 'pip install modal\nmodal setup' },
  { title: 'Let the GPU reach your database safely', body: 'On the main server (once). This makes a user that can only forward the database and Redis ports, nothing else. Use the addresses from DATABASE_URL and REDIS_URL in /etc/freeme/freeme.env:',
    code: 'sudo adduser --disabled-password --gecos "" gpu-tunnel\nssh-keygen -t ed25519 -N "" -f gpu_key\nsudo mkdir -p ~gpu-tunnel/.ssh\necho "restrict,port-forwarding,permitopen=\\"10.0.1.20:5432\\",permitopen=\\"10.0.1.20:6379\\" $(cat gpu_key.pub)" | sudo tee ~gpu-tunnel/.ssh/authorized_keys\nsudo chown -R gpu-tunnel: ~gpu-tunnel/.ssh\nbase64 -w0 gpu_key   # this is GPU_SSH_KEY_B64' },
  { title: 'Give Modal your server settings', body: <>Make a password with the button below (it goes into this page’s form, ready to save). Copy your server’s /etc/freeme/freeme.env to a file named gpu.env on your computer, add the three lines at the end, and create the Modal secret <b>getplay-gpu</b> from it. Delete gpu.env afterwards.</>,
    code: 'GPU_START_TOKEN=<the password>\nGPU_SSH_TARGET=gpu-tunnel@<your server address>\nGPU_SSH_KEY_B64=<the base64 line from step 3>\n\nmodal secret create getplay-gpu --from-dotenv gpu.env' },
  { title: 'Deploy the GPU worker', body: 'From the Getplay code folder. Modal prints a link ending in -start.modal.run: that is the GPU start link.', code: 'modal deploy deploy/modal/getplay_gpu.py' },
  { title: 'Save the link here and test', body: 'Paste the link and the password in “Add or replace keys”, Save, then press Test GPU. The first test takes a few minutes while Modal builds the GPU image.' },
];

/** Administration → Secrets → GPU on demand: a step-by-step Modal set-up, the two keys' status, and a test. */
function GpuSetup({ rows, onPassword }: { rows: SecretRow[]; onPassword: (token: string) => void }) {
  const url = rows.find((r) => r.name === 'GPU_START_URL');
  const token = rows.find((r) => r.name === 'GPU_START_TOKEN');
  const ready = !!url?.set && !!token?.set;
  const [expanded, setExpanded] = useState(!ready);
  const [made, setMade] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: boolean; message: string; gpu?: string; ms: number } | 'busy' | null>(null);

  const makePassword = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const t = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    setMade(t); onPassword(t);
  };
  const runTest = async () => {
    setTest('busy');
    try { setTest(await api<{ ok: boolean; message: string; gpu?: string; ms: number }>('/admin/secrets/test-gpu', { method: 'POST' })); }
    catch (err) { setTest({ ok: false, message: (err as Error).message, ms: 0 }); }
  };

  return (
    <section aria-label="GPU on demand" className="rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${ready ? 'bg-brand text-on-brand' : 'bg-surface text-muted'}`}>{ready ? <Icon.Check size={14} /> : null}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">GPU on demand (Modal)</p>
          <p className="text-[13px] text-muted">When uploads pile up, a rented NVIDIA GPU starts, encodes them several times faster, and stops by itself when the queue is empty. Without it, the main server’s CPU does all the encoding, as now.</p>
          <p className="mt-1 text-[13px]">
            GPU start link: {url?.set ? (url.source === 'app' ? 'set here' : 'set in the server environment') : 'not set'} · GPU start password: {token?.set ? (token.source === 'app' ? 'set here' : 'set in the server environment') : 'not set'}
          </p>
        </div>
        {ready && <button type="button" disabled={test === 'busy'} onClick={runTest} className="h-9 rounded-xl px-3 text-[13px] font-semibold text-brand hover:bg-brand-soft disabled:opacity-60">{test === 'busy' ? 'Testing… (up to 3 min)' : 'Test GPU'}</button>}
        <button type="button" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded} className="h-9 rounded-xl px-3 text-[13px] font-semibold hover:bg-surface">{expanded ? 'Hide steps' : 'Set-up steps'}</button>
      </div>
      {test && test !== 'busy' && (
        <p role="status" className={`mt-3 rounded-xl px-3 py-2 text-[13px] ${test.ok ? 'bg-brand-soft text-brand' : 'bg-danger/10 text-danger'}`}>
          {test.message}{test.gpu ? ` (GPU: ${test.gpu}` : ''}{test.gpu && test.ms ? `, answered in ${Math.round(test.ms / 1000)} s)` : test.gpu ? ')' : ''}
        </p>
      )}
      {expanded && (
        <ol className="mt-4 space-y-4">
          {MODAL_STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface text-[12px] font-semibold">{i + 1}</span>
              <div className="min-w-0 flex-1 text-[13px]">
                <p className="text-[14px] font-semibold">{s.title}</p>
                <p className="text-muted">{s.body}</p>
                {s.code && <pre className="mt-2 overflow-x-auto rounded-xl bg-surface px-3 py-2 font-mono text-[12px] leading-relaxed">{s.code}</pre>}
                {i === 3 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={makePassword} className="h-9 rounded-xl bg-ink px-3 text-[13px] font-semibold text-bg">Make a password</button>
                    {made && <code className="select-all break-all rounded-lg bg-surface px-2 py-1 font-mono text-[12px]">{made}</code>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const OPERATORS = {
  momo: {
    title: 'MTN MoMo',
    keys: ['MOMO_SUBSCRIPTION_KEY', 'MOMO_API_USER', 'MOMO_API_KEY'],
    optional: ['MOMO_API_USER', 'MOMO_API_KEY'],
    portal: { href: 'https://momodeveloper.mtn.com', label: 'momodeveloper.mtn.com' },
    steps: [
      <>Sign up at <a href="https://momodeveloper.mtn.com" target="_blank" rel="noreferrer" className="font-semibold text-brand underline">momodeveloper.mtn.com</a>, open <b>Products</b> and subscribe to <b>Collections</b>.</>,
      <>Open your <b>Profile</b> and copy the <b>Primary key</b> of the Collections subscription.</>,
      <>Paste it below as the subscription key and save. That is all for the sandbox: Getplay makes the API user and key itself. Sandbox payments are in EUR, with test numbers such as 46733123454.</>,
      <>To take real money: apply for go-live with MTN Rwanda (business registration, RDB certificate). MTN then gives you a live subscription key, API user and API key. Paste all three here; Getplay finds out they are live.</>,
    ],
  },
  airtel: {
    title: 'Airtel Money',
    keys: ['AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET'],
    optional: [] as string[],
    portal: { href: 'https://developers.airtel.africa', label: 'developers.airtel.africa' },
    steps: [
      <>Sign up at <a href="https://developers.airtel.africa" target="_blank" rel="noreferrer" className="font-semibold text-brand underline">developers.airtel.africa</a> and create an application with the <b>Collection</b> product, country <b>Rwanda</b>, currency <b>RWF</b>.</>,
      <>Open the application under <b>Key Management</b> and copy its <b>Client ID</b> and <b>Client secret</b> (the sandbox, “UAT”, keys come first).</>,
      <>Paste both below and save. Getplay asks Airtel whether they are sandbox or live keys and switches Airtel Money on.</>,
      <>To take real money: ask Airtel Rwanda to take your application live. Replace the keys here with the live ones; nothing else changes.</>,
    ],
  },
} as const;

/**
 * Administration → Secrets → MTN MoMo and Airtel Money: paste the keys and save. The server checks them with the
 * operator (live first, then the sandbox), makes MTN's sandbox user when needed and switches the method on.
 */
function MobileMoneySetup({ rows, state, onChange }: { rows: SecretRow[]; state: MobileMoney; onChange: (r: SecretsReply) => void }) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = async () => {
    setChecking(true); setError(null);
    try { onChange(await api<SecretsReply>('/admin/secrets/check-mobile-money', { method: 'POST' })); }
    catch (err) { setError((err as Error).message); } finally { setChecking(false); }
  };
  const anySet = rows.some((r) => isMobileMoney(r.name) && r.set);
  return (
    <section aria-label="MTN MoMo and Airtel Money" className="rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">MTN MoMo and Airtel Money</p>
          <p className="text-[13px] text-muted">Paste the keys from each operator and save. Getplay checks them, works out whether they are sandbox (test money) or live (real money) keys, and switches the way to pay on for everyone. Nothing else to set.</p>
        </div>
        {anySet && <button type="button" disabled={checking} onClick={check} className="h-9 rounded-xl px-3 text-[13px] font-semibold text-brand hover:bg-brand-soft disabled:opacity-60">{checking ? 'Checking…' : 'Check again'}</button>}
      </div>
      {error && <p role="alert" className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {(Object.keys(OPERATORS) as Array<keyof typeof OPERATORS>).map((k) => (
          <Operator key={k} id={k} rows={rows} conn={state[k]} onChange={onChange} />
        ))}
      </div>
    </section>
  );
}

function Operator({ id, rows, conn, onChange }: { id: keyof typeof OPERATORS; rows: SecretRow[]; conn?: Connection; onChange: (r: SecretsReply) => void }) {
  const op = OPERATORS[id];
  const mine = op.keys.map((n) => rows.find((r) => r.name === n)).filter(Boolean) as SecretRow[];
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState(!conn?.ok);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const given = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
    if (!Object.keys(given).length) return;
    setBusy(true); setError(null);
    try { onChange(await api<SecretsReply>('/admin/secrets', { method: 'PUT', body: { values: given } })); setValues({}); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove the ${op.title} keys? ${op.title} payments stop at once.`)) return;
    setBusy(true); setError(null);
    try { onChange(await api<SecretsReply>('/admin/secrets', { method: 'PUT', body: { values: Object.fromEntries(mine.filter((r) => r.source === 'app').map((r) => [r.name, ''])) } })); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const badge = !conn ? { text: 'Not set up', cls: 'bg-surface text-muted' }
    : !conn.ok ? { text: 'Not working', cls: 'bg-danger/10 text-danger' }
    : conn.mode === 'live' ? { text: 'Live · real money', cls: 'bg-brand text-on-brand' }
    : { text: 'Sandbox · test money', cls: 'bg-brand-soft text-brand' };
  return (
    <div className="min-w-0 rounded-xl bg-surface/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-[15px] font-semibold">{op.title}</p>
        <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${badge.cls}`}>{badge.text}</span>
      </div>
      {conn && <p role="status" className={`mt-2 text-[13px] ${conn.ok ? 'text-ink' : 'text-danger'}`}>{conn.message} <span className="text-muted">Checked {timeAgo(conn.checkedAt)}.</span></p>}
      {error && <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>}
      <form onSubmit={save} autoComplete="off" className="mt-3 space-y-3" aria-label={`${op.title} keys`}>
        {mine.map((r) => (
          <label key={r.name} className="block">
            <span className="text-[13px] font-medium">{r.label}{(op.optional as readonly string[]).includes(r.name) ? <span className="font-normal text-muted"> (live only)</span> : null}</span>
            <input id={`mm-${r.name}`} type="password" autoComplete="new-password" spellCheck={false}
              placeholder={id === 'momo' && conn?.madeSandboxKeys && r.name !== 'MOMO_SUBSCRIPTION_KEY' ? 'Made for the sandbox · paste the live one' : r.set ? (r.source === 'app' ? 'Saved · paste to replace' : 'Set on the server') : r.hint}
              value={values[r.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [r.name]: e.target.value }))}
              className="mt-1 h-11 w-full rounded-xl border border-line bg-elevated px-3 font-mono text-[14px] placeholder:font-sans" />
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || !Object.values(values).some((v) => v.trim())} className="h-10 rounded-xl bg-ink px-4 text-[14px] font-semibold text-bg disabled:opacity-50">{busy ? 'Checking with ' + op.title + '…' : 'Save and connect'}</button>
          {mine.some((r) => r.source === 'app') && <button type="button" disabled={busy} onClick={remove} className="h-10 rounded-xl px-3 text-[13px] font-semibold text-danger hover:bg-danger/10">Remove</button>}
          <button type="button" onClick={() => setSteps((s) => !s)} aria-expanded={steps} className="ml-auto h-10 rounded-xl px-3 text-[13px] font-semibold hover:bg-surface">{steps ? 'Hide steps' : 'Where to get the keys'}</button>
        </div>
      </form>
      {steps && (
        <ol className="mt-3 space-y-2">
          {op.steps.map((s, i) => (
            <li key={i} className="flex gap-2.5 text-[13px] text-muted">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-elevated text-[11px] font-semibold text-ink">{i + 1}</span>
              <span className="min-w-0">{s}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
