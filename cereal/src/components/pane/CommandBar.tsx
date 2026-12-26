import { SendIcon } from "lucide-react";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SerialSession } from "@/serial/session";
import { Hint } from "./Hint";
import { LINE_ENDINGS, type LineEnding } from "./line-endings";
import { OptionSelect } from "./OptionSelect";

const MAX_HISTORY = 100;
const ITEMS = (Object.keys(LINE_ENDINGS) as LineEnding[]).map((value) => ({
  value,
  label: LINE_ENDINGS[value].label,
}));

type Props = {
  session: SerialSession;
  disabled: boolean;
  lineEnding: LineEnding;
  onLineEndingChange: (value: LineEnding) => void;
};

export function CommandBar({ session, disabled, lineEnding, onLineEndingChange }: Props) {
  const [text, setText] = useState("");
  const history = useRef<string[]>([]);
  const position = useRef(0);

  function submit(event: FormEvent) {
    event.preventDefault();
    const bytes = new TextEncoder().encode(text + LINE_ENDINGS[lineEnding].text);
    if (disabled || bytes.length === 0) return;
    void session.send(bytes, { echo: true });
    if (text && history.current.at(-1) !== text) {
      history.current = [...history.current, text].slice(-MAX_HISTORY);
    }
    position.current = history.current.length;
    setText("");
  }

  function recall(event: KeyboardEvent) {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = Math.min(Math.max(position.current + step, 0), history.current.length);
    if (next === position.current) return;
    position.current = next;
    setText(history.current[next] ?? "");
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2 border-t p-1.5">
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={recall}
        disabled={disabled}
        placeholder="Send a command"
        aria-label="Command"
        autoComplete="off"
        spellCheck={false}
        className="h-7 min-w-0 flex-1 font-mono"
      />
      <OptionSelect label="Line ending" hint="top" items={ITEMS} value={lineEnding} onChange={onLineEndingChange} />
      <Hint text="Send" side="top">
        <Button type="submit" size="sm" disabled={disabled} aria-label="Send">
          <SendIcon />
          <span className="@max-md:hidden">Send</span>
        </Button>
      </Hint>
    </form>
  );
}
