import { embedded } from "./embed";

export interface Source {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
}

export interface ImageItem {
  id: string;
  name: string;
  width: number;
  height: number;
  seconds: number;
}

/** 動画と画像の設定をまとめて持つ。片方でしか使わない項目は、送るときに選り分ける。 */
export interface Settings {
  width: number;
  loop: number;
  engine: "gifski" | "ffmpeg";
  quality: number;
  format: "gif" | "webp" | "mp4";
  text: TextSettings;
  target_mb: number | null; // この容量に収まるよう、幅とfpsを自動で下げる
  fps: number; // ここから動画だけ
  speed: number;
  direction: "normal" | "reverse" | "boomerang";
  fit: "contain" | "cover"; // ここから画像だけ
  background: "white" | "black";
}

export interface TextSettings {
  text: string;
  position: "top" | "middle" | "bottom";
  size: number; // 出力の幅に対する%
  color: "white" | "black" | "yellow";
}

/** 切り抜く範囲。元の動画の幅と高さを1とした割合。 */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
  ratio: number | null; // 保つ縦横比。画面の操作だけで使う
}

export type Material =
  | { kind: "video"; source: Source; range: Range; crop: Crop | null }
  | { kind: "images"; images: ImageItem[] };

export type UrlContent =
  | { kind: "image"; image: Omit<ImageItem, "seconds"> }
  | { kind: "video"; title: string; duration: number | null };

export interface Range {
  start: number;
  end: number;
}

export interface Job {
  id: string;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string | null;
  note?: string | null;
  update_may_help: boolean;
  path?: string;
  name?: string;
  size?: number;
  source?: Source;
}

export interface Status {
  missing_tools: Record<string, string>;
  limits: {
    seconds: number;
    min_width: number;
    max_width: number;
    min_fps: number;
    max_fps: number;
    fetch_seconds: number;
    images: number;
    min_image_seconds: number;
    max_image_seconds: number;
    min_speed: number;
    max_speed: number;
    text: number;
    min_target_mb: number;
    max_target_mb: number;
  };
}

export interface Tool {
  name: string;
  purpose: string;
  required: boolean;
  command: string;
  version: string | null;
  path: string | null;
  problem: string | null;
}

export class ApiError extends Error {
  updateMayHelp: boolean;

  constructor(message: string, updateMayHelp = false) {
    super(message);
    this.updateMayHelp = updateMayHelp;
  }
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new ApiError(embedded
      ? "GIFの機能が止まっています。アプリを開き直してから、もう一度試してください。"
      : "gifmakerが止まっています。start.bat をもう一度開いてから、この画面を読み直してください。");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      body?.message ?? `サーバーでエラーが起きました（${response.status}）。もう一度試し、続くときはgifmakerを開き直してください。`,
      body?.update_may_help,
    );
  }
  return body;
}

const post = <T>(url: string, body?: unknown, signal?: AbortSignal) =>
  request<T>(url, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });

export const getStatus = () => request<Status>("/api/status");
export const checkTools = () => request<Tool[]>("/api/tools");

export const openSource = (file: File) =>
  request<Source>(`/api/sources?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });

export const getSource = (id: string) => request<Source>(`/api/sources/${id}`);
export const videoUrl = (id: string) => `/api/sources/${id}/video`;
export const previewUrl = (id: string) => `/api/sources/${id}/preview`;
export const startPreview = (id: string) => post<Job>(previewUrl(id));

export const addImage = (file: File) =>
  request<Omit<ImageItem, "seconds">>(`/api/images?name=${encodeURIComponent(file.name)}`, {
    method: "POST",
    body: file,
  });
export const imageUrl = (id: string) => `/api/images/${id}/preview`;
export const removeImage = (id: string) => request(`/api/images/${id}`, { method: "DELETE" });

export const openUrl = (url: string) => post<UrlContent>("/api/url", { url });
export const startFetch = (url: string, title: string, range: Range) =>
  post<Job>("/api/url/fetch", { url, title, ...range });
export const updateYtDlp = () => post<{ version: string }>("/api/yt-dlp/update");

function convertBody(material: Material, settings: Settings) {
  const { fps, speed, direction, fit, background, text, ...rest } = settings;
  const common = { ...rest, text: text.text.trim() ? text : null };
  return material.kind === "video"
    ? { source_id: material.source.id, ...material.range, crop: material.crop, fps, speed, direction, ...common }
    : { images: material.images.map(({ id, seconds }) => ({ id, seconds })), fit, background, ...common };
}

const convertPath = (material: Material) => (material.kind === "video" ? "/api" : "/api/images");

export const startConvert = (material: Material, settings: Settings) =>
  post<Job>(`${convertPath(material)}/jobs`, convertBody(material, settings));

export const getEstimate = (material: Material, settings: Settings, signal: AbortSignal) =>
  post<{ size: number | null }>(`${convertPath(material)}/estimate`, convertBody(material, settings), signal);

export const cancelJob = (id: string) => request<Job>(`/api/jobs/${id}`, { method: "DELETE" });
export const resultUrl = (id: string) => `/api/jobs/${id}/file`;
export const reveal = (id: string) => post(`/api/jobs/${id}/reveal`);
export const renameResult = (id: string, name: string) => post<Job>(`/api/jobs/${id}/rename`, { name });

export const textUrl = (text: TextSettings, width: number, height: number) =>
  `/api/text?${new URLSearchParams({ ...text, size: String(text.size), width: String(width), height: String(height) })}`;

/** 終わるまで進み具合を問い合わせる。 */
export async function followJob(job: Job, onChange: (job: Job) => void): Promise<Job> {
  while (job.status === "queued" || job.status === "running") {
    await new Promise((resolve) => setTimeout(resolve, 250));
    job = await request<Job>(`/api/jobs/${job.id}`);
    onChange(job);
  }
  return job;
}
