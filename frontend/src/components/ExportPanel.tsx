import { useEffect, useRef, useState } from "react";
import { api, type Build, type Job } from "../api";

const SIZES = [
  { label: "1280×720", width: 1280, height: 720 },
  { label: "1920×1080", width: 1920, height: 1080 },
  { label: "854×480", width: 854, height: 480 },
];

/** 書き出し。進み具合は主処理に聞きに行く（押しっぱなしで待たせない）。 */
export default function ExportPanel({
  build,
  size,
  onSize,
  canStart,
  job,
  onJob,
  onError,
}: {
  build: () => Build;
  size: { width: number; height: number; fps: number };
  onSize: (next: { width: number; height: number; fps: number }) => void;
  canStart: boolean;
  job: Job | null;
  onJob: (job: Job | null) => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState("編集した動画");
  const timer = useRef<number | null>(null);

  const running = job?.state === "running";

  useEffect(() => {
    if (!running) {
      if (timer.current) clearInterval(timer.current);
      return;
    }
    timer.current = setInterval(() => {
      api.state().then((state) => onJob(state.job)).catch(() => {});
    }, 700) as unknown as number;
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [running, onJob]);

  const start = async () => {
    onError("");
    try {
      onJob(await api.render({ ...build(), name }));
    } catch (e) {
      onError((e as Error).message);
    }
  };

  const current = SIZES.findIndex((item) => item.width === size.width);

  return (
    <section className="panel">
      <div className="row">
        <h2 className="grow">3. 書き出す</h2>
        <select
          value={current < 0 ? 0 : current}
          onChange={(e) => {
            const picked = SIZES[Number(e.target.value)];
            onSize({ ...size, width: picked.width, height: picked.height });
          }}
        >
          {SIZES.map((item, index) => (
            <option key={item.label} value={index}>
              {item.label}
            </option>
          ))}
        </select>
        <label className="muted">
          fps
          <input
            type="number"
            min={1}
            max={120}
            value={size.fps}
            onChange={(e) => onSize({ ...size, fps: Number(e.target.value) })}
          />
        </label>
        <label className="muted grow">
          名前
          <input className="name" type="text" value={name}
            onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="primary" onClick={start} disabled={!canStart || running}>
          書き出す
        </button>
        {running && <button onClick={() => api.cancel()}>中止</button>}
      </div>

      {job && (
        <>
          <div className="bar" style={{ marginTop: 10 }}>
            <span style={{ width: `${job.percent}%` }} />
          </div>
          <p className="muted">
            {job.state === "running" && `書き出しています… ${job.percent}%`}
            {job.state === "done" && "できました。"}
            {job.state === "canceled" && "中止しました。"}
            {job.state === "failed" && job.message}
            {job.state === "done" && job.output && (
              <>
                {" "}
                <button onClick={() => api.reveal(job.output!)}>フォルダで見る</button>
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}
