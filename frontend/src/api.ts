/** 主処理とのやり取り。画面はここだけを通す。 */

export interface Source {
  id: string;
  name: string;
  path: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

/** 並べた切り抜き 1 つ分。元の動画は開いたときの印で指す */
export interface Clip {
  key: string;
  sourceId: string;
  name: string;
  start: number;
  end: number;
  volume: number;
}

/** 画面に出す文字。時刻は、つないだ後の全体で数える */
export interface Telop {
  key: string;
  text: string;
  start: number;
  end: number;
  size: number;
  color: string;
  outlineColor: string;
  outline: number;
  align: Align;
  margin: number;
}

export type Align =
  | "top-left" | "top" | "top-right"
  | "middle-left" | "middle" | "middle-right"
  | "bottom-left" | "bottom" | "bottom-right";

export const ALIGNS: { value: Align; label: string }[] = [
  { value: "top-left", label: "上 左" },
  { value: "top", label: "上" },
  { value: "top-right", label: "上 右" },
  { value: "middle-left", label: "中 左" },
  { value: "middle", label: "中央" },
  { value: "middle-right", label: "中 右" },
  { value: "bottom-left", label: "下 左" },
  { value: "bottom", label: "下" },
  { value: "bottom-right", label: "下 右" },
];

/** 重ねる画像。置き場所と大きさは、画面を 1 とした割合で持つ */
export interface Overlay {
  key: string;
  source: string;
  name: string;
  start: number;
  end: number;
  x: number;
  y: number;
  width: number;
  opacity: number;
  anchor: Align;
  preview: string;
}

/** 重ねる音。BGM・効果音・読み上げのどれも同じ形で持つ */
export interface AudioItem {
  key: string;
  source: string;
  name: string;
  at: number;
  start: number;
  end: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
}

/** 口パク。絵は「閉じ → 開き」の順に並べる */
export interface Mouth {
  key: string;
  images: string[];
  previews: string[];
  audio: number;
  x: number;
  y: number;
  width: number;
  anchor: Align;
  opacity: number;
}

export interface Speaker {
  id: number;
  name: string;
}

export interface Job {
  id: string;
  percent: number;
  state: "running" | "done" | "failed" | "canceled";
  message: string;
  output: string | null;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    // 主処理は日本語で理由を返す。そのまま見せる
    const detail = await response.json().catch(() => ({ detail: "" }));
    throw new Error(detail.detail || `うまくいきませんでした (${response.status})`);
  }
  return response.json() as Promise<T>;
}

/** 書き出しと確認で共通の中身 */
export interface Build {
  clips: Omit<Clip, "key" | "name">[];
  telops: Omit<Telop, "key">[];
  overlays: Omit<Overlay, "key" | "name" | "preview">[];
  audio: Omit<AudioItem, "key" | "name">[];
  mouths: Omit<Mouth, "key" | "previews">[];
  width: number;
  height: number;
  fps: number;
}

export const api = {
  state: () => call<{ outputDir: string; sources: Source[]; job: Job | null }>("/state"),
  open: (path: string) => call<Source>("/open", { path }),
  sound: (name: string, data: string) =>
    call<{ path: string; name: string; seconds: number }>("/sound", { name, data }),
  voiceStatus: () =>
    call<{ available: boolean; reason?: string; version?: string }>("/voice/status"),
  voiceSpeakers: () => call<Speaker[]>("/voice/speakers"),
  voiceSay: (text: string, speaker: number, speed: number) =>
    call<{ path: string; seconds: number }>("/voice/say", { text, speaker, speed }),
  image: (name: string, data: string) =>
    call<{ path: string; name: string; width: number; height: number }>("/image", { name, data }),
  preview: (body: Build & { at: number; seconds: number }) =>
    call<{ url: string; seconds: number }>("/preview", body),
  render: (body: Build & { name: string }) => call<Job>("/render", body),

  cancel: () => call<{ canceled: boolean }>("/cancel", {}),
  reveal: (path: string) => call<{ ok: boolean }>("/reveal", { path }),
  sourceUrl: (id: string) => `/api/source/${id}`,
};
