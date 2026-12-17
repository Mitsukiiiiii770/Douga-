export interface Source {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
}

export interface Settings {
  width: number;
  fps: number;
  loop: number;
  engine: "gifski" | "ffmpeg";
  quality: number;
}

export interface Range {
  start: number;
  end: number;
}

export interface Job {
  id: string;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string | null;
  path?: string;
  name?: string;
  size?: number;
}

export interface Status {
  missing_tools: Record<string, string>;
  limits: { seconds: number; min_width: number; max_width: number; min_fps: number; max_fps: number };
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new Error("サーバーにつながりません。起動しているか確認してください。");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.message ?? `サーバーでエラーが起きました（${response.status}）。`);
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

export const openSource = (file: File) =>
  request<Source>(`/api/sources?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });

export const videoUrl = (id: string) => `/api/sources/${id}/video`;
export const previewUrl = (id: string) => `/api/sources/${id}/preview`;
export const startPreview = (id: string) => post<Job>(previewUrl(id));

const convertBody = (id: string, range: Range, settings: Settings) => ({
  source_id: id,
  ...range,
  ...settings,
});

export const startConvert = (id: string, range: Range, settings: Settings) =>
  post<Job>("/api/jobs", convertBody(id, range, settings));

export const getEstimate = (id: string, range: Range, settings: Settings, signal: AbortSignal) =>
  post<{ size: number | null }>("/api/estimate", convertBody(id, range, settings), signal);

export const cancelJob = (id: string) => request<Job>(`/api/jobs/${id}`, { method: "DELETE" });
export const gifUrl = (id: string) => `/api/jobs/${id}/file`;

/** 終わるまで進み具合を問い合わせる。 */
export async function followJob(job: Job, onChange: (job: Job) => void): Promise<Job> {
  while (job.status === "queued" || job.status === "running") {
    await new Promise((resolve) => setTimeout(resolve, 250));
    job = await request<Job>(`/api/jobs/${job.id}`);
    onChange(job);
  }
  return job;
}
