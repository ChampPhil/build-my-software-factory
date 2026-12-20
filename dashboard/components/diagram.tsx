"use client";

import { tidyMermaid } from "@bsf/shared";
import { useEffect, useId, useState } from "react";

/**
 * A Mermaid diagram, drawn the way GitHub draws one on the pull request.
 *
 * Mermaid is large, so it is loaded only when a page has a diagram, and it starts loading as soon
 * as text with a diagram is about to be shown (`preloadMermaid`). It runs with
 * `securityLevel: "strict"`: a diagram's text cannot add links, HTML or click handlers, because the
 * text comes from agents.
 *
 * What a person sees, in order:
 * - A quiet box that says the diagram is being drawn, the size of a small diagram, so nothing
 *   jumps when the drawing arrives. The raw text is never shown while a drawing is on its way.
 * - The drawing. A drawing that was made once is kept, so the same diagram coming back (the
 *   message is drawn again, the page is shown again) appears at once with no wait at all.
 * - Only when the text really cannot be drawn: the text itself and one plain sentence saying so.
 *
 * `live` is true while the message is still being written. The text is then cut off in the middle,
 * so a failed try is not a verdict: the box stays, and the last good drawing (if any) stays on
 * screen, until the message is finished.
 *
 * Two things keep a diagram that cannot be drawn from spoiling the page. Labels Mermaid cannot read
 * as written are quoted first (`tidyMermaid`). And the text is checked with `mermaid.parse` before
 * it is drawn, with Mermaid's own error graphic turned off: left on, Mermaid drops that graphic
 * ("Syntax error in text") into the end of the page and leaves it there.
 *
 * source: the Mermaid text, as written in a ```mermaid block.
 * live: the message this diagram is in is still being written.
 */
function isDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark") return true;
  if (attr === "light") return false;
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches === true;
}

/** Drawings already made, by theme and text. A diagram that comes back is shown at once. */
const drawn = new Map<string, string>();
const DRAWN_KEEP = 60;
const drawnKey = (source: string, dark: boolean): string => `${dark ? "dk" : "lt"}\n${source}`;

let loading: Promise<typeof import("mermaid")> | null = null;

/** Starts loading Mermaid now, so it is ready by the time a diagram needs it. Safe to call again and again. */
export function preloadMermaid(): Promise<typeof import("mermaid")> | null {
  if (typeof window === "undefined") return null;
  loading ??= import("mermaid");
  return loading;
}

/** True when this Markdown holds a diagram, so a page can start loading Mermaid before the diagram is reached. */
export function hasDiagram(markdown: string): boolean {
  return /^[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*mermaid\b/m.test(markdown);
}

export function Diagram({ source, live = false }: { source: string; live?: boolean }) {
  const id = `d${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [dark, setDark] = useState(isDarkTheme);
  const [svg, setSvg] = useState<string | null>(() => drawn.get(drawnKey(source, isDarkTheme())) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const sync = () => setDark(isDarkTheme());
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener("change", sync);
    return () => {
      obs.disconnect();
      mq?.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const key = drawnKey(source, dark);
    const kept = drawn.get(key);
    if (kept !== undefined) {
      setSvg(kept);
      setFailed(false);
      return;
    }
    setFailed(false);
    const renderId = `${id}${dark ? "dk" : "lt"}${drawn.size}`;
    void (preloadMermaid() ?? Promise.reject(new Error("no window")))
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral", fontFamily: "inherit", suppressErrorRendering: true });
        const text = tidyMermaid(source);
        await mermaid.parse(text);
        const out = await mermaid.render(renderId, text);
        if (drawn.size >= DRAWN_KEEP) drawn.delete(drawn.keys().next().value as string);
        drawn.set(key, out.svg);
        if (alive) setSvg(out.svg);
      })
      .catch(() => {
        // Whatever Mermaid started drawing into the page is taken away again.
        document.getElementById(renderId)?.remove();
        document.getElementById(`d${renderId}`)?.remove();
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [id, source, dark]);

  // A finished drawing stays up while the next one is made (a message being written, the theme changing).
  if (svg !== null && !(failed && !live)) {
    // Mermaid's own output, made under its strict security level from text with no HTML in it.
    return <figure className="diagram" role="img" dangerouslySetInnerHTML={{ __html: svg }} />;
  }
  if (failed && !live) {
    return (
      <figure className="diagram">
        <pre>
          <code>{source}</code>
        </pre>
        <figcaption className="caption">This diagram could not be drawn, so its source is shown.</figcaption>
      </figure>
    );
  }
  return (
    <figure className="diagram diagram-wait" aria-busy="true" role="img" aria-label="A diagram, being drawn">
      <span className="diagram-wait-text">{live ? "Drawing the diagram as it is written…" : "Drawing the diagram…"}</span>
    </figure>
  );
}
