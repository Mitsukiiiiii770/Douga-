interface Props {
  message: string;
  onClose?: () => void;
}

/** 何が起きたか・どうするかを見せ、ツールが出した英語などの詳細は折りたたむ。 */
export default function ErrorMessage({ message, onClose }: Props) {
  const [summary, ...details] = message.split(/\n詳細: ?/);
  return (
    <div className="error error-box" role="alert">
      <div>
        <p>{summary}</p>
        {details.length > 0 && (
          <details>
            <summary>詳細</summary>
            <p>{details.join("\n")}</p>
          </details>
        )}
      </div>
      {onClose && <button type="button" aria-label="エラーを閉じる" onClick={onClose}>×</button>}
    </div>
  );
}
