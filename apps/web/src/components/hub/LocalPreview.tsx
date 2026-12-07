'use client';

import { useEffect, useState, type ReactNode } from 'react';

/** Whether this browser can likely play the file itself (phone videos: MP4/MOV with H.264 or HEVC, WebM). */
export const playsLocally = (file: File) => file.type.startsWith('video/') ? !/x-msvideo|x-ms-wmv|x-flv|mp2t|mpeg$/.test(file.type) : /\.(mp4|m4v|mov|webm)$/i.test(file.name);

function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) { setUrl(null); return; }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}

/**
 * The creator's own video, played straight from their device while it uploads and is processed: no waiting for the
 * server. Shows `fallback` when the browser cannot play the file (an unusual format, a codec it lacks).
 */
export function LocalPreview({ file, className, fallback }: { file: File | null; className?: string; fallback: ReactNode }) {
  const url = useObjectUrl(file && playsLocally(file) ? file : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [file]);
  if (!url || failed) return <>{fallback}</>;
  return <video src={url} controls playsInline preload="metadata" onError={() => setFailed(true)} className={className} data-testid="local-preview" />;
}
