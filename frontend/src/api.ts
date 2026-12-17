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

export const api = {
  state: () => call<{ outputDir: string; sources: Source[]; job: Job | null }>("/state"),
  open: (path: string) => call<Source>("/open", { path }),
  render: (body: { clips: Omit<Clip, "key" | "name">[]; width: number; height: number; fps: number; name: string }) =>
    call<Job>("/render", body),
  cancel: () => call<{ canceled: boolean }>("/cancel", {}),
  reveal: (path: string) => call<{ ok: boolean }>("/reveal", { path }),
  sourceUrl: (id: string) => `/api/source/${id}`,
};
