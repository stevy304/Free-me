import { Logger } from '@nestjs/common';
import { checkTranscript } from '../safety/check';
import type { PrismaClient } from '@prisma/client';
import { spawn } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import type { AppConfig } from '../config/config';
import { cuesOf, putMediaFile, toWebVtt, vttOf } from './captions';
import { aiModerator } from '../safety/ai';
import { publish, room } from '../realtime/publish';
import { run } from './probe';
import type { Storage } from './storage';

/** Languages Whisper writes (ISO 639-1, plus a few 639-3 codes some builds use); anything else is not stored. */
const CODE = /^[a-z]{2,3}$/;

/** The speech track for Whisper: 16 kHz mono PCM, the input it expects. */
export async function extractSpeech(ffmpeg: string, source: string, out: string, signal?: AbortSignal) {
  await run(ffmpeg, ['-hide_banner', '-y', '-i', source, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out], undefined, signal);
}

/** Runs whisper.cpp; returns the language it heard (or was told) and the WebVTT it wrote. */
function whisper(bin: string, args: string[], signal?: AbortSignal): Promise<{ language: string | null }> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], signal });
    let language: string | null = null;
    let tail = '';
    const watch = (d: Buffer) => {
      const s = d.toString();
      language ??= /auto-detected language:\s*([a-z]{2,3})\b/.exec(s)?.[1] ?? null;
      tail = (tail + s).slice(-4000);
    };
    p.stdout.on('data', watch); p.stderr.on('data', watch);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve({ language }) : reject(new Error(`whisper exited with ${code}: ${tail.slice(-1000)}`))));
  });
}

/** Stores one automatic caption file and its row (an upload that landed meanwhile wins). */
async function saveAuto(prisma: PrismaClient, storage: Storage, videoId: string, language: string, raw: string) {
  const { vtt, cues } = toWebVtt(raw);
  // Its own file name, so it can never overwrite captions the creator uploads at the same moment.
  const key = `captions/${language}.auto.vtt`;
  await putMediaFile(prisma, storage, videoId, key, Buffer.from(vtt), { contentType: 'text/vtt; charset=utf-8', cacheControl: 'public, max-age=300' });
  await prisma.$transaction(async (tx) => {
    await tx.caption.createMany({ data: [{ videoId, language, source: 'AUTO', key, cueCount: cues }], skipDuplicates: true });
    await tx.caption.updateMany({ where: { videoId, language, source: 'AUTO' }, data: { key, cueCount: cues } });
  });
  return cues;
}

/**
 * Automatic captions for one video from its extracted speech, with whisper.cpp on the media server (no outside
 * service). The video's language is used when the creator set one; otherwise Whisper detects it. When the video is
 * not in English, English captions are made too (AUTO_CAPTIONS_ENGLISH, on by default): translated by Claude when an
 * Anthropic key is set, else by Whisper, so every video can be followed in English. Then what is said is checked. Captions the creator uploaded are never replaced. Failures are logged
 * and never affect the video itself.
 */
export async function autoCaptions(prisma: PrismaClient, storage: Storage, config: AppConfig, videoId: string, speech: string, signal?: AbortSignal) {
  const log = new Logger('Captions');
  const w = config.media.whisper;
  if (!w) return null;
  const outBase = speech.replace(/\.wav$/, '');
  try {
    const video = await prisma.video.findUnique({ where: { id: videoId }, select: { language: true, captions: { select: { language: true, source: true } } } });
    if (!video) return null;
    const told = video.language && CODE.test(video.language) ? video.language : null;
    if (told && video.captions.some((c) => c.language === told && c.source === 'UPLOADED')) return null;
    const transcribe = (language: string) => whisper(w.bin, ['-m', w.model, '-f', speech, '-l', language, '-t', String(w.threads), '-ovtt', '-of', outBase], signal);
    let language: string | null = told;
    try {
      const result = await transcribe(told ?? 'auto');
      language = told ?? result.language;
    }
    catch (error) {
      if (!told || signal?.aborted) throw error;
      // A valid site language code is not necessarily supported by the installed model.
      language = (await transcribe('auto')).language;
    }
    if (!language || !CODE.test(language)) { log.warn(`${videoId}: language not recognised; no automatic captions`); return null; }
    if (video.captions.some((c) => c.language === language && c.source === 'UPLOADED')) return null;
    const transcript = await readFile(`${outBase}.vtt`, 'utf8');
    const cues = await saveAuto(prisma, storage, videoId, language, transcript);
    log.log(`${videoId}: automatic captions (${language}, ${cues} cues)`);
    // English for everyone, unless the creator uploaded English captions: Claude Haiku 5.5 translates the subtitles
    // line by line when an Anthropic key is set (far better than Whisper's own translation, and for more languages);
    // otherwise, or if that fails, Whisper translates the speech.
    let english: number | null = null;
    let englishVtt: string | null = null;
    if (config.media.englishCaptions && language !== 'en' && !video.captions.some((c) => c.language === 'en' && c.source === 'UPLOADED')) {
      const ai = await aiModerator(prisma, config);
      if (ai) {
        try {
          const lines = cuesOf(toWebVtt(transcript).vtt);
          const translated = await ai.translate(lines.map((l) => l.text), language, signal);
          englishVtt = vttOf(lines.map((l, i) => ({ time: l.time, text: translated[i] })));
          log.log(`${videoId}: English captions translated by Claude`);
        } catch (e) {
          if (signal?.aborted) throw e;
          log.warn(`${videoId}: Claude could not translate the captions, Whisper will: ${(e as Error).message.slice(0, 300)}`);
        }
      }
      try {
        if (!englishVtt) {
          await whisper(w.bin, ['-m', w.model, '-f', speech, '-l', language, '-tr', '-t', String(w.threads), '-ovtt', '-of', `${outBase}.en`], signal);
          englishVtt = await readFile(`${outBase}.en.vtt`, 'utf8');
        }
        english = await saveAuto(prisma, storage, videoId, 'en', englishVtt);
        log.log(`${videoId}: automatic English captions (${english} cues)`);
      } catch (e) {
        if (signal?.aborted) throw e;
        log.warn(`${videoId}: no English captions: ${(e as Error).message.slice(0, 300)}`);
      }
    }
    // What is said is checked too, after publishing (safety/): Claude reads the words and their English translation.
    // Not allowed, the video is hidden and the creator told why; borderline, it leaves feeds and search.
    await checkTranscript(prisma, config, videoId, transcript, signal, englishVtt);
    publish(room.video(videoId), 'captions');
    return { language, cues, english };
  } catch (e) {
    log.warn(`${videoId}: automatic captions failed: ${(e as Error).message.slice(0, 300)}`);
    return null;
  } finally {
    await Promise.all([rm(speech, { force: true }), rm(`${outBase}.vtt`, { force: true }), rm(`${outBase}.en.vtt`, { force: true })]).catch(() => undefined);
  }
}
