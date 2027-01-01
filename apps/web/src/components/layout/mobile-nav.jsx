import { useState } from "react";
import { APP_NAME } from "@my-finance/shared";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { SidebarNavContent } from "./app-sidebar.jsx";

export function MobileNav() {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            "relative lg:hidden transition-transform duration-150 ease-out active:scale-90 motion-reduce:transition-none",
            open && "bg-accent/70 text-accent-foreground"
          )}
          aria-label={open ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={open}
        >
          <span
            aria-hidden="true"
            className="relative flex h-5 w-5 flex-col items-center justify-center"
          >
            <span
              className={cn(
                "absolute h-0.5 w-[18px] origin-center rounded-full bg-current transition-[transform,background-color] duration-300 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none",
                open ? "translate-y-0 rotate-45 scale-105" : "-translate-y-[6px] rotate-0 scale-100"
              )}
            />
            <span
              className={cn(
                "absolute h-0.5 w-[14px] origin-center rounded-full bg-current transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none",
                open ? "scale-x-0 opacity-0" : "scale-x-100 opacity-100"
              )}
            />
            <span
              className={cn(
                "absolute h-0.5 w-[18px] origin-center rounded-full bg-current transition-[transform,background-color] duration-300 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none",
                open ? "translate-y-0 -rotate-45 scale-105" : "translate-y-[6px] rotate-0 scale-100"
              )}
            />
          </span>
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetTitle className="sr-only">{APP_NAME} Navigation</SheetTitle>
        <SheetDescription>
          Navigate between sections of the My Finance application.
        </SheetDescription>
        <SidebarNavContent staggered onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
