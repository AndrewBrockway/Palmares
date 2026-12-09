import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { currentUser } from "@/lib/session";
import { logout } from "./actions";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Palmarès",
  description: "Find sportives, know if you are ready, and build your record.",
};

async function UserNav() {
  const user = await currentUser();
  if (!user) return null;
  return (
    <>
      <Link href="/record" className="hover:text-ink">Palmarès</Link>
      <Link href="/atlas" className="hover:text-ink">Atlas</Link>
      <Link href="/year" className="hover:text-ink">Year</Link>
      <Link href="/rider" className="hover:text-ink">Rider</Link>
      <Link href="/zwift" className="hover:text-ink">Zwift</Link>
      <Link href="/settings" className="hover:text-ink">Settings</Link>
      <form action={logout} className="ml-auto flex items-center gap-3 text-sm">
        <span className="hidden text-black/60 sm:inline">{user.displayName}</span>
        <button className="rounded-md border border-black/15 px-3 py-1 hover:bg-black/5">Sign out</button>
      </form>
    </>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <header className="border-b border-black/10 bg-white/70 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3">
            <Link href="/" className="text-lg font-semibold tracking-tight">
              Palmarès
            </Link>
            <nav className="flex flex-1 items-center gap-4 overflow-x-auto whitespace-nowrap text-sm text-black/70">
              <Link href="/events" className="hover:text-ink">Events</Link>
              <Suspense fallback={null}>
                <UserNav />
              </Suspense>
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
        <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-xs text-black/50">
          Event details are indicative. Always check the organiser&apos;s site before entering.{" "}
          <Link href="/about" className="underline hover:text-ink">About Palmarès and your data</Link>
        </footer>
      </body>
    </html>
  );
}
