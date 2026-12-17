import { reveal, resultUrl } from "../api";
import type { Job, Settings } from "../api";
import { embedded } from "../embed";
import { formatSize } from "../format";
import ErrorMessage from "./ErrorMessage";

export type Estimate = { state: "loading" } | { state: "ready"; size: number } | { state: "failed"; message: string };

interface Props {
  estimate: Estimate;
  settings: Settings;
  fpsToo: boolean; // 容量を収めるとき、fpsも下げられる素材か
  job: Job | null;
  blocked?: string; // 変換できない理由
  onConvert: () => void;
  onCancel: () => void;
}

const CHAT_MB = 8; // チャットやSNSに貼れる目安
const FORMAT_NAMES = { gif: "GIF", webp: "WebP", mp4: "MP4" };

export default function ExportPanel({ estimate, settings, fpsToo, job, blocked, onConvert, onCancel }: Props) {
  const running = job?.status === "queued" || job?.status === "running";
  const size = estimate.state === "ready" ? estimate.size : null;
  const limit = settings.target_mb ?? CHAT_MB;
  const heavy = size !== null && size > limit * 1_000_000;

  return (
    <div className="export">
      <div className="estimate" aria-live="polite">
        <span>容量の見込み</span>
        <strong className={heavy ? "heavy" : ""}>
          {size !== null ? `約${formatSize(size)}` : estimate.state === "loading" && !blocked ? "計算中…" : "―"}
        </strong>
      </div>
      {heavy && (
        <p className="notice">
          {settings.target_mb
            ? `変換するときに幅${fpsToo ? "となめらかさ" : ""}を自動で下げて、${limit}MB以内に収めます。`
            : `チャットに貼る目安の${limit}MBを超えそうです。「容量の上限」を入れると、自動で収められます。`}
        </p>
      )}

      {estimate.state === "failed" && !running && <ErrorMessage message={estimate.message} />}

      {running ? (
        <div className="progress">
          <progress value={job.progress} max={1} aria-label="変換の進み具合" />
          <span>{Math.round(job.progress * 100)}%</span>
          <button type="button" onClick={onCancel}>中止</button>
        </div>
      ) : (
        <button type="button" className="primary wide" onClick={onConvert} disabled={!!blocked}>
          {FORMAT_NAMES[settings.format]}に変換
        </button>
      )}
      {blocked && <p className="muted">{blocked}</p>}

      {job?.status === "error" && job.message && estimate.state !== "failed" && (
        <ErrorMessage message={job.message} />
      )}
      {job?.status === "cancelled" && <p className="muted" role="status">変換を中止しました。</p>}
      {job?.status === "done" && (
        <div className="result">
          {job.name?.endsWith(".mp4")
            ? <video src={resultUrl(job.id)} autoPlay loop muted playsInline controls aria-label="できあがった動画" />
            : <img src={resultUrl(job.id)} alt="できあがった画像" />}
          <p role="status">
            <strong>{job.name}</strong>（{formatSize(job.size!)}）を保存しました。
          </p>
          {job.note && <p className="notice">{job.note}</p>}
          <p className="muted path">{job.path}</p>
          {embedded
            ? <button type="button" onClick={() => void reveal(job.id).catch(() => {})}>フォルダで見る</button>
            : <a className="button" href={`${resultUrl(job.id)}?download=true`}>ダウンロード</a>}
        </div>
      )}
    </div>
  );
}
