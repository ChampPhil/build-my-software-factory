"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Diagram } from "@/components/diagram";
import { JsxSandbox } from "@/components/jsx-sandbox";
import { codeLanguage, nodeText } from "@/lib/code-block";

/**
 * One fenced block of code, wherever Markdown is drawn.
 *
 * A ```mermaid block becomes a diagram. A ```jsx-artifact block becomes a small running mockup, but
 * only where `artifacts` is true: that code comes from the factory's own chat, never from a pull
 * request or comment written by someone else. Any other block gets its language and a Copy button.
 * A short piece of code inside a sentence stays inline.
 *
 * live: the message this block is in is still being written.
 * artifacts: running mockups are allowed here.
 */
export function CodeBlock({
  children,
  className,
  live = false,
  artifacts = false,
}: {
  readonly children?: ReactNode;
  readonly className?: string | undefined;
  readonly live?: boolean;
  readonly artifacts?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const lang = codeLanguage(className);
  const text = nodeText(children);

  if (lang === "mermaid" && text.trim()) return <Diagram source={text.trim()} live={live} />;
  if (artifacts && (lang === "jsx-artifact" || lang === "tsx-artifact" || lang === "react") && text.trim()) {
    return <JsxSandbox code={text.trim()} />;
  }
  if (lang === "" && !text.includes("\n")) return <code className={className}>{children}</code>;

  const copy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1_600);
    }
  };
  return (
    <div className="chat-code">
      <div className="chat-code-bar">
        <span>{lang || "code"}</span>
        <button type="button" className="chat-copy-btn" onClick={copy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre>
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}
