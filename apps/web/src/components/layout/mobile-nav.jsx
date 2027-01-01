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
          className="lg:hidden"
          aria-label={open ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={open}
        >
          <span
            aria-hidden="true"
            className="relative flex h-4 w-4 flex-col items-center justify-center"
          >
            <span
              className={cn(
                "absolute h-0.5 w-4 rounded-full bg-current transition-transform duration-200 ease-out motion-reduce:transition-none",
                open ? "translate-y-0 rotate-45" : "-translate-y-1.5"
              )}
            />
            <span
              className={cn(
                "absolute h-0.5 w-4 rounded-full bg-current transition-opacity duration-150 ease-out motion-reduce:transition-none",
                open ? "opacity-0" : "opacity-100"
              )}
            />
            <span
              className={cn(
                "absolute h-0.5 w-4 rounded-full bg-current transition-transform duration-200 ease-out motion-reduce:transition-none",
                open ? "translate-y-0 -rotate-45" : "translate-y-1.5"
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
        <SidebarNavContent onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
