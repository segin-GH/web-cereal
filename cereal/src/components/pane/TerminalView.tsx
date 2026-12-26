import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import type { SerialSession } from "@/serial/session";
import { SCROLLBACK, TerminalFeed } from "@/serial/terminal-feed";
import type { ViewOptions } from "./ConnectionBar";

/** Re-wrapping may take up to a quarter of the time while a pane is resized. */
const REST_PER_FIT = 3;
const encoder = new TextEncoder();

type Props = { session: SerialSession; options: ViewOptions; enter: string };

export function TerminalView({ session, options, enter }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const feed = useRef<TerminalFeed | null>(null);
  const enterRef = useRef(enter);
  const { timestamps, showSent, paused } = options;

  useEffect(() => {
    enterRef.current = enter;
  }, [enter]);

  useEffect(() => {
    const term = new Terminal({
      convertEol: true,
      cursorBlink: false,
      fontFamily: '"Ubuntu Mono", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
      fontSize: 14,
      lineHeight: 1.2,
      scrollback: SCROLLBACK,
      theme: {
        background: "#1c1c1e",
        foreground: "#d6d5d9",
        cursor: "#6366f1",
        selectionBackground: "#6366f166",
        red: "#f87171",
        green: "#34d399",
        yellow: "#fbbf24",
        brightBlack: "#8b8a91",
        brightBlue: "#a5b4fc",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container.current!);
    fit.fit();
    // Ctrl+C copies when text is selected, and is sent to the device otherwise.
    term.attachCustomKeyEventHandler(
      (e) => !(e.ctrlKey && !e.shiftKey && e.key === "c" && term.hasSelection()),
    );
    term.onData((data) => {
      // xterm.js answers device queries itself. Replayed queries need no answer.
      if (feed.current?.replaying) return;
      const text = data.replace(/\r/g, enterRef.current);
      if (text) void session.send(encoder.encode(text));
    });
    // Follows a drag live. Each fit re-wraps the whole scrollback, so on a slow
    // computer the fits spread out instead of blocking the drag.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let readyAt = 0;
    const refit = () => {
      timer = undefined;
      const start = performance.now();
      fit.fit();
      const end = performance.now();
      readyAt = end + (end - start) * REST_PER_FIT;
    };
    const observer = new ResizeObserver(() => {
      if (timer) return;
      const wait = readyAt - performance.now();
      if (wait <= 0) refit();
      else timer = setTimeout(refit, wait);
    });
    observer.observe(container.current!);
    terminal.current = term;
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      term.dispose();
      terminal.current = null;
    };
  }, [session]);

  // Changing a view option redraws the history. Pausing leaves the screen as is.
  useEffect(() => {
    const term = terminal.current!;
    if (paused) return session.log.subscribe({ append() {}, clear: () => term.reset() });
    const current = new TerminalFeed(term, session.log, { timestamps, showSent });
    feed.current = current;
    return () => current.dispose();
  }, [session, timestamps, showSent, paused]);

  return (
    <div className="absolute inset-0 py-1.5 pl-3">
      <div ref={container} className="size-full overflow-hidden" />
    </div>
  );
}
