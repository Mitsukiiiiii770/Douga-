import { useEffect, useRef, useState } from "react";

interface Props {
  busy: string | null; // 読み込み中に出す文
  onFiles: (files: File[]) => void;
}

/** 動画と画像の入口。 */
export default function DropZone({ busy, onFiles }: Props) {
  return (
    <div className="dropzone">
      <p className="dropzone-title">{busy ?? "動画か画像をここにドロップ"}</p>
      <p className="muted">
        動画はmp4・mov・webm・mkvを1本。画像はpng・jpg・webpを複数。
        <br />
        ファイルはこのPCの外に送られません。
      </p>
      <FileButton label="ファイルを選ぶ" className="primary" disabled={!!busy} onFiles={onFiles} />
    </div>
  );
}

export function FileButton({ label, className, disabled, accept = "video/*,.mkv,image/png,image/jpeg,image/webp", onFiles }: {
  label: string;
  className?: string;
  disabled: boolean;
  accept?: string;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={accept}
        aria-label={label}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = ""; // 同じファイルをもう一度選べるように
          if (files.length) onFiles(files);
        }}
      />
      <button type="button" className={className} disabled={disabled} onClick={() => input.current?.click()}>
        {label}
      </button>
    </>
  );
}

/** ドロップを画面のどこでも受け付ける。ファイルをかざしている間だけ案内を出す。 */
export function DropOverlay({ message, busy, onFiles }: Props & { message: string }) {
  const [over, setOver] = useState(false);

  useEffect(() => {
    let depth = 0; // 子要素の出入りでもイベントが来るので、深さで数える
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const hover = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length && !busy) onFiles(files);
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
  }, [busy, onFiles]);

  return over ? <div className="drop-overlay">{busy ?? message}</div> : null;
}
