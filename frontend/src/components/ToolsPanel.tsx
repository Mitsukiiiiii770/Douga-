import { useCallback, useEffect, useState } from "react";
import * as api from "../api";
import { messageOf } from "../api";
import type { Tool } from "../api";
import ErrorMessage from "./ErrorMessage";

interface Props {
  /** 必須のツールが無く、入れるまで先に進めない */
  blocking: boolean;
  onChecked: (tools: Tool[]) => void;
  onClose: () => void;
}

/** 外部ツールが使えるかの確認と、足りないときの入れ方。 */
export default function ToolsPanel({ blocking, onChecked, onClose }: Props) {
  const [tools, setTools] = useState<Tool[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const check = useCallback(async () => {
    setTools(null);
    setError(null);
    try {
      const found = await api.checkTools();
      setTools(found);
      onChecked(found);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [onChecked]);
  useEffect(() => void check(), [check]);

  const copy = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(command);
    } catch {
      setCopied(null); // 使えないブラウザでも、文字を選んでコピーできる
    }
  };

  const missing = tools?.filter((tool) => tool.problem) ?? [];
  return (
    <section className="tools" aria-label="外部ツールの確認">
      <h2>{blocking ? "はじめに、足りないツールを入れてください" : "外部ツールの確認"}</h2>
      {blocking && (
        <p>下のコマンドをPowerShellに貼り付けて実行し、終わったら「もう一度確認」を押してください。</p>
      )}
      {error && <ErrorMessage message={error} />}
      {!tools && !error && <p role="status">確認しています…（数秒かかります）</p>}
      {tools && (
        <ul>
          {tools.map((tool) => (
            <li key={tool.name}>
              <div className="row">
                <strong>{tool.name}</strong>
                <span className={tool.problem ? (tool.required ? "state bad" : "state warn") : "state good"}>
                  {tool.problem ? (tool.required ? "必須・使えません" : "任意・使えません") : `使えます（${tool.version}）`}
                </span>
              </div>
              <p className="muted">{tool.purpose}</p>
              {tool.problem && (
                <>
                  <ErrorMessage message={tool.problem} />
                  <div className="command">
                    <code>{tool.command}</code>
                    <button type="button" onClick={() => void copy(tool.command)}>
                      {copied === tool.command ? "コピーしました" : "コピー"}
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {tools && missing.length === 0 && <p role="status">すべて使えます。</p>}
      <div className="tools-actions">
        <button type="button" className={blocking ? "primary" : ""} disabled={!tools && !error} onClick={() => void check()}>
          もう一度確認
        </button>
        {!blocking && <button type="button" onClick={onClose}>閉じる</button>}
      </div>
    </section>
  );
}
