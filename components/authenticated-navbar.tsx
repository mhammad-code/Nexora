"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import NotificationBell from "@/components/notification-bell";

const PUBLIC_AUTH_ROUTES = new Set(["/login", "/register"]);

export default function AuthenticatedNavbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const [signingOut, setSigningOut] = useState(false);

  if (PUBLIC_AUTH_ROUTES.has(pathname) || isPending || !session) {
    return null;
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);

    try {
      await authClient.signOut();
      router.push("/login");
    } catch (error) {
      console.error("Sign out failed:", error);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0b1222]/95 text-white backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-8">
        <div className="flex items-center gap-5">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-white transition hover:text-blue-300"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
              N
            </span>
            <span>Nexora</span>
          </Link>

          <nav className="flex items-center gap-3 text-sm">
            <Link
              href="/dashboard"
              className={`rounded-md px-2.5 py-1.5 font-medium transition ${
                pathname === "/dashboard"
                  ? "bg-slate-800 text-white"
                  : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
              }`}
            >
              Dashboard
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <NotificationBell />

          <span className="hidden rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 sm:inline-block">
            {session.user.name}
          </span>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-50"
          >
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </div>
    </header>
  );
}
