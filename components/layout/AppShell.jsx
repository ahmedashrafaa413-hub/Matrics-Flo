"use client";

import { useState, useEffect } from "react";
import { Menu, X } from "lucide-react";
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
  const [open,setOpen] = useState(false);
  useEffect(()=>setOpen(false),[pathname]);

  if (isShelllessPath(pathname)) {
    return children;
  }

  return (
    <div className="app-shell" dir={direction}>
      <button type="button" className="mobile-nav-toggle" aria-expanded={open} aria-controls="metrics-navigation" onClick={()=>setOpen(v=>!v)}>{open?<X size={18}/>:<Menu size={18}/>} MetricsFlo</button>
      <Sidebar open={open} />
      <main className="main">{children}</main>
    </div>
  );
}
