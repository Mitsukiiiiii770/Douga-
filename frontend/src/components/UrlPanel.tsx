import { useState } from "react";
import type { FormEvent } from "react";
import * as api from "../api";
import { ApiError, messageOf } from "../api";
import type { ImageItem, Job, Source } from "../api";
import { formatTime, parseTime } from "../format";
import ErrorMessage from "./ErrorMessage";

interface Props {
  fetchSeconds: number;
  missing?: string; // yt-dlpが無いときの案内
  onVideo: (source: Source) => void;
  onImage: (image: Omit<ImageItem, "seconds">) => void;
}

interface Page {
  url: string;
  title: string;
  duration: number | null;
}

interface Failure {
  message: string;
  updateMayHelp: boolean;
  retry: () => void;
}

const DEFAULT_SECONDS = 10;

/** URLからの取り込み。動画は、題名と長さを見てから必要な区間だけを取る。 */
export default function UrlPanel({ fetchSeconds, missing, onVideo, onImage }: Props) {
  const [url, setUrl] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [start, setStart] = useState("0:00");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** 時間のかかる処理を1つ実行し、成否を返す。失敗したら、同じ処理をやり直せるようにしておく。 */
  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setFailure(null);
    setNotice(null);
    try {
      await work();
      return true;
    } catch (e) {
      setFailure({
        message: messageOf(e),
        updateMayHelp: e instanceof ApiError && e.updateMayHelp,
        retry: () => void run(label, work),
      });
      return false;
    } finally {
      setBusy(null);
      setJob(null);
    }
  };

  const look = (e: FormEvent) => {
    e.preventDefault();
    const target = url.trim();
    setPage(null);
    void run("URLを調べています…", async () => {
      const found = await api.openUrl(target);
      if (found.kind === "image") return onImage(found.image);
      setPage({ url: target, title: found.title, duration: found.duration });
      setStart("0:00");
      setEnd(formatTime(Math.min(DEFAULT_SECONDS, found.duration ?? DEFAULT_SECONDS)));
    });
  };

  const from = parseTime(start);
  const to = parseTime(end);
  const problem =
    from === null || to === null ? "時刻は「1:23」や「83.5」の形で入力してください。"
    : to <= from ? "終了は開始より後にしてください。"
    : to - from > fetchSeconds ? `一度に取り込めるのは${fetchSeconds}秒までです。`
    : page?.duration && from >= page.duration ? "開始が動画の長さを超えています。"
    : null;

  const take = (e: FormEvent) => {
    e.preventDefault();
    if (!page || problem || from === null || to === null) return;
    const range = { start: from, end: page.duration ? Math.min(to, page.duration) : to };
    void run("取り込んでいます…", async () => {
      const started = await api.startFetch(page.url, page.title, range);
      setJob(started);
      const done = await api.followJob(started, setJob);
      if (done.status === "done") onVideo(done.source!);
      else if (done.status === "cancelled") setNotice("取り込みを中止しました。");
      else throw new ApiError(done.message ?? "取り込めませんでした。", done.update_may_help);
    });
  };

  const update = async (retry?: () => void) => {
    const updated = await run("yt-dlpを更新しています…", async () => {
      const { version } = await api.updateYtDlp();
      setNotice(`yt-dlpは最新です（${version}）。`);
    });
    if (updated) retry?.();
  };

  return (
    <section className="url" aria-label="URLから取り込む">
      <form className="url-row" onSubmit={look}>
        <label htmlFor="url">URLから取り込む</label>
        <input id="url" type="text" inputMode="url" placeholder="https://" autoComplete="off" spellCheck={false}
          value={url} onChange={(e) => setUrl(e.target.value)} disabled={!!busy} />
        <button type="submit" disabled={!!busy || !url.trim()}>調べる</button>
      </form>

      {page && (
        <form className="url-page" onSubmit={take}>
          <p>
            <strong>{page.title}</strong>
            <span className="muted">　長さ {page.duration ? formatTime(page.duration) : "不明"}</span>
          </p>
          <div className="url-row">
            <label>開始 <input className="time" value={start} onChange={(e) => setStart(e.target.value)} disabled={!!busy} /></label>
            <label>終了 <input className="time" value={end} onChange={(e) => setEnd(e.target.value)} disabled={!!busy} /></label>
            <button type="submit" className="primary" disabled={!!busy || !!problem}>この区間を取り込む</button>
          </div>
          <p className="muted">{problem ?? `${fetchSeconds}秒まで。少し広めに取って、次の画面で細かく決められます。`}</p>
        </form>
      )}

      {busy && (
        <div className="progress" role="status">
          <span className="progress-label">{busy}</span>
          {job && <progress value={job.progress || undefined} max={1} aria-label="取り込みの進み具合" />}
          {job && <button type="button" onClick={() => void api.cancelJob(job.id)}>中止</button>}
        </div>
      )}
      {failure && (
        <div className="url-failure">
          <ErrorMessage message={failure.message} />
          {failure.updateMayHelp && (
            <button type="button" onClick={() => void update(failure.retry)}>更新して再試行</button>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}

      <p className="muted">
        自分の動画や、利用が許可された素材に使ってください。多くの動画サイトは規約でダウンロードを禁じています。
        違法に公開されたものと知りながら保存するのは、私的利用でも違法です。
      </p>
      {missing ? (
        <ErrorMessage message={`動画サイトからの取り込みには準備が要ります。${missing}`} />
      ) : (
        <p className="muted">
          動画サイトで失敗が続くときは{" "}
          <button type="button" className="link" disabled={!!busy} onClick={() => void update()}>yt-dlpを更新</button>
        </p>
      )}
    </section>
  );
}
