"use client";

import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import { useLanguage } from "../../app/context/LanguageContext";

const SHELLLESS_PATHS = ["/", "/login", "/signup", "/auth", "/privacy", "/terms"];

function isShelllessPath(pathname) {
  return SHELLLESS_PATHS.some(
    (path) => pathname === path || (path !== "/" && pathname.startsWith(`${path}/`))
  );
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const { direction } = useLanguage();

  if (isShelllessPath(pathname)) {
    return children;
  }

  return (
    <div className="app-shell" dir={direction}>
      <Sidebar />
      <main className="main">{children}</main>
    </div>
  );
}
