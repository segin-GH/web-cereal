import type { ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Props = {
  text: string;
  /** Below by default, so that a row of controls shows them all on one side. */
  side?: "top" | "right" | "bottom";
  /** For a large element, where its middle may be far from the mouse. */
  atMouse?: boolean;
  children: ReactElement;
};

/** Whether an element already shows this text in full. */
function shows(element: Element | undefined, text: string) {
  return (
    element instanceof HTMLElement &&
    element.innerText.trim() === text &&
    element.scrollWidth <= element.clientWidth
  );
}

/** The app's only kind of tooltip. It stays away where it would repeat what is visible. */
export function Hint({ text, side = "bottom", atMouse, children }: Props) {
  return (
    <Tooltip
      trackCursorAxis={atMouse ? "both" : "none"}
      onOpenChange={(open, details) => {
        if (open && shows(details.trigger, text)) details.cancel();
      }}
    >
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>{text}</TooltipContent>
    </Tooltip>
  );
}
