import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Hint } from "./Hint";

type Props<T extends string | number> = {
  label: string;
  items: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Where to show the label as a tooltip, if nothing else on screen shows it. */
  hint?: "top" | "bottom";
};

export function OptionSelect<T extends string | number>({
  label, items, value, onChange, disabled, hint,
}: Props<T>) {
  const trigger = (
    <SelectTrigger size="sm" aria-label={label}>
      <SelectValue />
    </SelectTrigger>
  );
  return (
    <Select
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => next !== null && onChange(next as T)}
    >
      {hint ? <Hint text={label} side={hint}>{trigger}</Hint> : trigger}
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
