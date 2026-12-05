// Storage, upload and encoding plan for one long video. Reads the real rendition ladder from the API code, so the
// numbers follow the product: `node --import tsx scripts/storage-estimate.mjs --hours 2 --width 1920 --height 1080 --source-mbps 8`
import { pathToFileURL } from 'node:url';
import * as ladderModule from '../apps/api/src/media/ladder.ts';
// The API compiles to CommonJS, so under tsx its exports can arrive on `default`.
const { AUDIO, AUDIO_LOW, LOW_AUDIO_MAX_SHORT, planLadder } = ladderModule.default ?? ladderModule;

const GB = 1e9;
const MIB = 1024 ** 2;
/** Encoders spend fewer bits than the ladder's ceiling on most pictures; DEPLOYMENT.md's "3.5 GB per hour of 1080p" is about this ratio. */
export const TYPICAL_FRACTION = 0.75;

/** Rungs a new upload gets before it is popular: HD_MIN_VIEWS holds back 1080p and above (see ENVIRONMENT.md). */
const isHd = (r) => r.short >= 1080;

/**
 * input: hours, width, height, fps, sourceMbps (the upload's own bitrate), uploadMbps (the creator's connection),
 * partMiB (UPLOAD_PART_MB, default 16), chunkSeconds (default 30), maxUploadGB (default 20 GiB as 21.47 GB).
 */
export function planVideo(input) {
  const need = ['hours', 'width', 'height', 'fps', 'sourceMbps', 'uploadMbps'];
  for (const k of need) if (typeof input[k] !== 'number' || !Number.isFinite(input[k]) || input[k] <= 0) throw new Error(`${k} must be a positive number`);
  const partMiB = input.partMiB ?? 16; const chunkSeconds = input.chunkSeconds ?? 30;
  const maxUploadBytes = input.maxUploadBytes ?? 20 * 1024 ** 3;
  const seconds = input.hours * 3600;
  const sourceBytes = (input.sourceMbps * 1e6 * seconds) / 8;
  const ladder = planLadder(input.width, input.height, input.fps);
  const audioBytes = (AUDIO.kbps * 1000 * seconds) / 8;
  const lowAudioBytes = ladder.some((r) => Math.min(r.width, r.height) <= LOW_AUDIO_MAX_SHORT) ? (AUDIO_LOW.kbps * 1000 * seconds) / 8 : 0;
  const videoBytes = (rungs) => rungs.reduce((n, r) => n + (r.videoKbps * 1000 * seconds) / 8, 0);
  const full = videoBytes(ladder); const early = videoBytes(ladder.filter((r) => !isHd(r)));
  const renditions = (rungs) => ({ ceiling: rungs + audioBytes + lowAudioBytes, typical: rungs * TYPICAL_FRACTION + audioBytes + lowAudioBytes });
  // Same rule as uploads.controller.ts: big files use bigger parts, so a 20 GB upload stays far below 10,000 parts.
  const part = sourceBytes >= 4 * 1024 ** 3 ? Math.max(partMiB, 64) * MIB : partMiB * MIB;
  const parts = Math.ceil(sourceBytes / part);
  const chunks = Math.ceil(seconds / chunkSeconds);
  const afterFull = renditions(full);
  return {
    seconds, rungs: ladder.map((r) => r.name),
    refusedByUploadLimit: sourceBytes > maxUploadBytes,
    sourceGB: sourceBytes / GB,
    upload: { parts, partMiB: part / MIB, minutes: (sourceBytes * 8) / (input.uploadMbps * 1e6) / 60 },
    renditionsGB: { firstDay: Object.fromEntries(Object.entries(renditions(early)).map(([k, v]) => [k, v / GB])), whenPopular: Object.fromEntries(Object.entries(afterFull).map(([k, v]) => [k, v / GB])) },
    /** Foreground work disk on the media node: the source plus every piece it makes before they are joined and uploaded. */
    scratchGB: (sourceBytes + afterFull.ceiling) / GB,
    chunks,
    /** Kept for good: renditions only, once SOURCE_RETENTION_DAYS has deleted the original. */
    keptGBAfterRetention: afterFull.typical / GB,
    keptGBWithSource: (afterFull.typical + sourceBytes) / GB,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = (name, d) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
  const out = planVideo({ hours: arg('hours', 2), width: arg('width', 1920), height: arg('height', 1080), fps: arg('fps', 30), sourceMbps: arg('source-mbps', 8), uploadMbps: arg('upload-mbps', 10) });
  console.log(JSON.stringify(out, (_k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v), 2));
}
