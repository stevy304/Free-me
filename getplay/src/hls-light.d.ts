// hls.js ships its light build (no subtitles, DRM or alternate audio) without its own types; its API is the full one's.
declare module 'hls.js/light' {
  export * from 'hls.js';
  export { default } from 'hls.js';
}
