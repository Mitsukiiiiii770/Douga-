import { gifUrl } from "../api";
import type { Job } from "../api";
import { formatSize } from "../format";

export type Estimate = { state: "loading" } | { state: "ready"; size: number } | { state: "failed" };

interface Props {
  estimate: Estimate;
  job: Job | null;
  blocked?: string; // 変換できない理由
  onConvert: () => void;
  onCancel: () => void;
}

const TARGET_BYTES = 8_000_000; // チャットやSNSに貼れる目安

export default function ExportPanel({ estimate, job, blocked, onConvert, onCancel }: Props) {
  const running = job?.status === "queued" || job?.status === "running";
  const size = estimate.state === "ready" ? estimate.size : null;
  const heavy = size !== null && size > TARGET_BYTES;

  return (
    <div className="export">
      <div className="estimate" aria-live="polite">
        <span>容量の見込み</span>
        <strong className={heavy ? "heavy" : ""}>
          {size !== null ? `約${formatSize(size)}` : estimate.state === "loading" && !blocked ? "計算中…" : "―"}
        </strong>
      </div>
      {heavy && (
        <p className="notice">チャットに貼る目安の8MBを超えそうです。幅を小さくするか、範囲やコマ数を減らしてください。</p>
      )}

      {running ? (
        <div className="progress">
          <progress value={job.progress} max={1} aria-label="変換の進み具合" />
          <span>{Math.round(job.progress * 100)}%</span>
          <button type="button" onClick={onCancel}>中止</button>
        </div>
      ) : (
        <button type="button" className="primary wide" onClick={onConvert} disabled={!!blocked}>GIFに変換</button>
      )}
      {blocked && <p className="muted">{blocked}</p>}

      {job?.status === "error" && <p className="error" role="alert">{job.message}</p>}
      {job?.status === "cancelled" && <p className="muted" role="status">変換を中止しました。</p>}
      {job?.status === "done" && (
        <div className="result">
          <img src={gifUrl(job.id)} alt="できあがったGIF" />
          <p role="status">
            <strong>{job.name}</strong>（{formatSize(job.size!)}）を保存しました。
          </p>
          <p className="muted path">{job.path}</p>
          <a className="button" href={`${gifUrl(job.id)}?download=true`}>ダウンロード</a>
        </div>
      )}
    </div>
  );
}
