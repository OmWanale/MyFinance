import { Outlet, useLocation } from "react-router-dom";
import { AppHeader } from "./app-header.jsx";
import { AppSidebar } from "./app-sidebar.jsx";

export function AppShell() {
  const { pathname } = useLocation();

  return (
    <div className="flex min-h-dvh w-full bg-background">
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader />
        <main className="flex-1 px-3 py-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8">
          <div
            key={pathname}
            className="mf-page-enter mx-auto w-full min-w-0 max-w-6xl"
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
