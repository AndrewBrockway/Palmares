"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** A header link that shows where you are, as the yellow plate on a road sign. */
export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const current = path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`rounded px-3 py-1.5 ${current ? "bg-sign text-ink" : "text-white/70 hover:text-white"}`}
    >
      {children}
    </Link>
  );
}
