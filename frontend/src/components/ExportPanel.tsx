import { useEffect, useRef, useState } from "react";
import { api, type Clip, type Job, type Telop } from "../api";

const SIZES = [
  { label: "1280×720", width: 1280, height: 720 },
  { label: "1920×1080", width: 1920, height: 1080 },
  { label: "854×480", width: 854, height: 480 },
];

/** 書き出し。進み具合は主処理に聞きに行く（押しっぱなしで待たせない）。 */
export default function ExportPanel({
  clips,
  telops,
  job,
  onJob,
  onError,
}: {
  clips: Clip[];
  telops: Telop[];
  job: Job | null;
  onJob: (job: Job | null) => void;
  onError: (message: string) => void;
}) {
  const [size, setSize] = useState(0);
  const [fps, setFps] = useState(30);
  const [name, setName] = useState("編集した動画");
  const timer = useRef<number | null>(null);

  const running = job?.state === "running";

  useEffect(() => {
    if (!running) {
      if (timer.current) clearInterval(timer.current);
      return;
    }
    timer.current = setInterval(() => {
      api
        .state()
        .then((state) => onJob(state.job))
        .catch(() => {});
    }, 700) as unknown as number;
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [running, onJob]);

  const start = async () => {
    onError("");
    try {
      onJob(
        await api.render({
          clips: clips.map(({ sourceId, start, end, volume }) => ({ sourceId, start, end, volume })),
          telops: telops.map(({ key, ...rest }) => rest),
          width: SIZES[size].width,
          height: SIZES[size].height,
          fps,
          name,
        }),
      );
    } catch (e) {
      onError((e as Error).message);
    }
  };

  return (
    <section className="panel">
      <div className="row">
        <strong className="grow">書き出し</strong>
        <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
          {SIZES.map((item, index) => (
            <option key={item.label} value={index}>
              {item.label}
            </option>
          ))}
        </select>
        <label className="muted">
          fps
          <input type="number" min={1} max={120} value={fps} onChange={(e) => setFps(Number(e.target.value))} />
        </label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" onClick={start} disabled={!clips.length || running}>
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
