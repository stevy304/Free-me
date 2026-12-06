/**
 * The web app makes a phone video smaller in the browser before uploading (WebCodecs, through Mediabunny). This app
 * does not ship that library yet, so the original file is uploaded (the server makes every size it needs).
 */
export interface CompressPlan { width: number; height: number; seconds: number; targetBitsPerSecond: number; estimatedBytes: number }
export const canCompress = () => false;
export async function compressVideo(_file: File, _onProgress: (fraction: number) => void, _signal: AbortSignal): Promise<{ file: File; plan: CompressPlan } | null> {
  return null;
}
