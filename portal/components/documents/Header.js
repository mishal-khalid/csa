"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const pages = [
  { href: "/documents", label: "Library" },
  { href: "/documents/signatures", label: "Signatures" },
  { href: "/documents/stamps", label: "Stamps" },
];

// The Documents tab's heading, its buttons, and the way between its pages.
export default function Header({ count, children }) {
  const pathname = usePathname();
  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
        <div>
          <p className="text-sm text-ink/50">{count}</p>
          <h1 className="mt-2 font-serif text-5xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">Documents</h1>
        </div>
        <div className="flex flex-wrap gap-2">{children}</div>
      </header>
      <nav aria-label="Documents" className="inline-flex rounded-full bg-ink/[0.05] p-1">
        {pages.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={`rounded-full px-4 py-2 text-sm font-medium transition-colors duration-300 ${pathname === href ? "bg-white shadow-[0_1px_3px_rgba(11,11,12,0.12)]" : "text-ink/55 hover:text-ink"}`}>
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
