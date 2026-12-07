import type { PrismaClient } from '@prisma/client';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import type { AppConfig } from '../config/config';
import { secret } from '../settings/secrets';

/**
 * A rented GPU that runs only while there is work (DEPLOYMENT.md, "GPU on demand"). The main worker checks the
 * upload queue every minute; when videos are piling up it calls GPU_START_URL (a Modal web endpoint, see
 * deploy/modal/getplay_gpu.py), which starts a GPU worker. That worker takes jobs from the same queue, says it is
 * alive every 20 seconds, and exits by itself once the queue has been empty for WORKER_EXIT_WHEN_IDLE_SECONDS.
 * Nothing changes when GPU_START_URL is not set.
 */
export const gpuKeys = (prefix: string) => ({ alive: `${prefix}:gpu:alive`, requested: `${prefix}:gpu:requested` });

/** Start a GPU when at least `minWaiting` videos wait, or one has waited longer than `maxWaitMs`. Never twice. */
export function shouldStartGpu(s: { waiting: number; oldestWaitMs: number; gpuRunning: boolean; minWaiting: number; maxWaitMs: number }): boolean {
  if (s.gpuRunning || s.waiting <= 0) return false;
  return s.waiting >= s.minWaiting || s.oldestWaitMs >= s.maxWaitMs;
}

export type GpuReply = { ok: boolean; message: string; gpu?: string; encoder?: string };

/** Calls the GPU start endpoint. `check` only asks it to test the GPU's video encoder and answer, without taking jobs. */
export async function callGpu(url: string, token: string, action: 'start' | 'check', timeoutMs: number): Promise<GpuReply> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, action }), signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let body: Partial<GpuReply> = {};
  try { body = JSON.parse(text) as Partial<GpuReply>; } catch { /* not JSON: shown as text below */ }
  if (!res.ok) return { ok: false, message: body.message ?? `The GPU endpoint answered ${res.status}: ${text.slice(0, 200)}` };
  return { ok: body.ok !== false, message: body.message ?? 'Started.', gpu: body.gpu, encoder: body.encoder };
}

/** The main worker's minute check: starts the GPU when the queue needs it. Returns what it did, for the log. */
export async function maybeStartGpu(prisma: Pick<PrismaClient, 'appSetting'>, config: AppConfig, redis: Redis, media: Queue, opts = { minWaiting: 3, maxWaitMs: 5 * 60_000 }) {
  const [url, token] = await Promise.all([secret(prisma, config, 'GPU_START_URL'), secret(prisma, config, 'GPU_START_TOKEN')]);
  if (!url || !token) return null;
  const keys = gpuKeys(config.media.queuePrefix);
  const counts = await media.getJobCounts('waiting', 'prioritized');
  const waiting = (counts.waiting ?? 0) + (counts.prioritized ?? 0);
  if (!waiting) return null;
  const [oldest] = await media.getJobs(['waiting', 'prioritized'], 0, 0, true);
  const oldestWaitMs = oldest ? Date.now() - oldest.timestamp : 0;
  const gpuRunning = (await redis.exists(keys.alive)) === 1;
  if (!shouldStartGpu({ waiting, oldestWaitMs, gpuRunning, ...opts })) return null;
  // One request per 10 minutes at most: the GPU takes a minute or two to start and then says it is alive.
  if ((await redis.set(keys.requested, '1', 'EX', 600, 'NX')) !== 'OK') return null;
  const reply = await callGpu(url, token, 'start', 30_000).catch((e: Error) => ({ ok: false, message: e.message }) as GpuReply);
  return { event: 'gpu_start_requested', waiting, oldestWaitMs, ok: reply.ok, message: reply.message };
}
