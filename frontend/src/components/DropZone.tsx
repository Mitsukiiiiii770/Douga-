import { useEffect, useRef, useState } from "react";

interface Props {
  compact: boolean;
  busy: boolean;
  onFile: (file: File) => void;
}

/** 動画の入口。ドロップは画面のどこでも受け付ける。 */
export default function DropZone({ compact, busy, onFile }: Props) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let depth = 0; // 子要素の出入りでもイベントが来るので、深さで数える
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      depth++;
      setOver(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const hover = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setOver(false);
      const file = e.dataTransfer?.files[0];
      if (file && !busy) onFile(file);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", hover);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", hover);
      window.removeEventListener("drop", drop);
    };
  }, [busy, onFile]);

  const picker = (
    <input
      ref={input}
      type="file"
      accept="video/*,.mkv"
      aria-label="動画ファイル"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = ""; // 同じファイルをもう一度選べるように
        if (file) onFile(file);
      }}
    />
  );

  if (compact) {
    return (
      <>
        {picker}
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "読み込み中…" : "別の動画を開く"}
        </button>
        {over && <div className="drop-overlay">ドロップして、この動画に切り替える</div>}
      </>
    );
  }
  return (
    <div className={`dropzone${over ? " over" : ""}`}>
      {picker}
      <p className="dropzone-title">{busy ? "動画を読み込んでいます…" : "動画をここにドロップ"}</p>
      <p className="muted">mp4・mov・webm・mkv。動画はこのPCの外に送られません。</p>
      <button type="button" className="primary" disabled={busy} onClick={() => input.current?.click()}>
        ファイルを選ぶ
      </button>
    </div>
  );
}
