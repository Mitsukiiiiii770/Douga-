export const formatSize = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1000))}KB`;

/** 83.46 → "1:23.5" */
export function formatTime(seconds: number) {
  const tenths = Math.round(seconds * 10);
  const s = (tenths % 600) / 10;
  return `${Math.floor(tenths / 600)}:${s.toFixed(1).padStart(4, "0")}`;
}

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
