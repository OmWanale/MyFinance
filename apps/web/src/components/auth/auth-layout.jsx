import { ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/layout/app-sidebar.jsx";

export function AuthLayout({ children }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,oklch(0.95_0.025_162.48)_0%,transparent_55%)]"
      />
      <div className="relative z-10 w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <BrandMark />
        </div>
        {children}
        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Protected with Argon2id hashing and HTTP-only sessions</span>
        </p>
      </div>
    </div>
  );
}
