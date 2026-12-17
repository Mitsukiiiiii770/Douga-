export const formatSize = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1000))}KB`;

/** 83.46 → "1:23.5" */
export function formatTime(seconds: number) {
  const tenths = Math.round(seconds * 10);
  const s = (tenths % 600) / 10;
  return `${Math.floor(tenths / 600)}:${s.toFixed(1).padStart(4, "0")}`;
}

/** 拡大はせず、縦横比を保って幅を合わせた大きさ。 */
export function outputSize(width: number, original: { width: number; height: number; maxWidth: number }) {
  const actual = Math.min(width, original.maxWidth);
  return { width: actual, height: Math.max(1, Math.round((actual * original.height) / original.width)) };
}

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** "1:23.5" や "83.5" を秒にする。読めなければnull。 */
export function parseTime(text: string): number | null {
  const parts = text.trim().replace(/[０-９．：]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).split(":");
  if (parts.length > 3 || !parts.every((p) => /^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}
