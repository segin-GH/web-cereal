import { UsbIcon } from "lucide-react";
import { Hint } from "@/components/pane/Hint";
import { Workspace } from "@/components/pane/Workspace";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";

export default function App() {
  return (
    <TooltipProvider delay={400}>
      <div className="flex h-full">
        <nav aria-label="Connections" className="flex w-13 shrink-0 max-sm:hidden flex-col items-center border-r py-2.5">
          <Hint text="USB serial" side="right">
            <Button size="icon-lg" aria-label="USB serial" aria-current="page">
              <UsbIcon />
            </Button>
          </Hint>
        </nav>
        <Workspace />
      </div>
    </TooltipProvider>
  );
}
