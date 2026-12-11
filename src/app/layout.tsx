import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Overpass } from "next/font/google";
import "./globals.css";
import { currentUser } from "@/lib/session";
import { logout } from "./actions";
import { NavLink } from "@/components/nav-link";

// Overpass descends from the lettering on road signs, which is the point.
const overpass = Overpass({ variable: "--font-overpass", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Palmarès",
  description: "Find sportives, know if you are ready, and build your record.",
};

async function UserNav() {
  const user = await currentUser();
  if (!user) return null;
  return (
    <>
      <NavLink href="/record">Palmarès</NavLink>
      <NavLink href="/atlas">Atlas</NavLink>
      <NavLink href="/year">Year</NavLink>
      <NavLink href="/rider">Rider</NavLink>
      <NavLink href="/zwift">Zwift</NavLink>
      <NavLink href="/ride">Ride</NavLink>
      <NavLink href="/settings">Settings</NavLink>
      <form action={logout} className="ml-auto flex items-center gap-3 text-sm">
        <span className="hidden text-white/60 sm:inline">{user.displayName}</span>
        <button className="rounded border-2 border-white/40 px-3 py-1 font-semibold text-white hover:border-sign hover:text-sign">Sign out</button>
      </form>
    </>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${overpass.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <header className="bg-ink text-white">
          <div className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3">
            <Link href="/" className="text-2xl font-black tracking-tight">
              Palmarès
            </Link>
            <nav className="flex flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap text-[15px] font-semibold">
              {/* The links read the current path, so they sit inside the boundary. */}
              <Suspense fallback={<Link href="/events" className="px-3 py-1.5 text-white/70">Events</Link>}>
                <NavLink href="/events">Events</NavLink>
                <UserNav />
              </Suspense>
            </nav>
          </div>
          <div className="centre-line" aria-hidden />
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">{children}</main>
        <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-xs text-black/50">
          Event details are indicative. Always check the organiser&apos;s site before entering.{" "}
          <Link href="/about" className="underline hover:text-ink">About Palmarès and your data</Link>
        </footer>
      </body>
    </html>
  );
}
