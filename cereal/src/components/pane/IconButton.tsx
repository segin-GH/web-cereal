import type { LucideIcon } from "lucide-react";
import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Hint } from "./Hint";

type Props = {
  label: string;
  icon: LucideIcon;
  onClick?: () => void;
  disabled?: boolean;
  /** Shows that what the button turns on is on. */
  active?: boolean;
  /** Another trigger to be, such as one that opens a popover. */
  render?: ReactElement;
};

/** An icon whose name shows in a tooltip, also while it is disabled. */
export function IconButton({ label, icon: Icon, active, ...props }: Props) {
  return (
    <Hint text={label}>
      <Button
        variant={active ? "default" : "ghost"}
        size="icon-sm"
        aria-label={label}
        focusableWhenDisabled
        className={cn(
          !active && "text-muted-foreground",
          "aria-disabled:cursor-default aria-disabled:opacity-50",
          "aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted-foreground",
        )}
        {...props}
      >
        <Icon />
      </Button>
    </Hint>
  );
}
