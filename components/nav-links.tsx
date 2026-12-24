"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Route } from "next";

const links: { href: Route; label: string }[] = [
  { href: "/", label: "Home" },
  { href: "/films", label: "Films" },
  { href: "/people", label: "People" },
  { href: "/profile", label: "Profile" },
];

/**
 * True when `pathname` is the link's page or a page inside it. Home only matches itself.
 * A person's profile ("/@mara") is a page of People, though its address does not start with it.
 */
export function isCurrentPage(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/people" && pathname.startsWith("/@")) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The main page links. On desktop they sit in the header.
 * On phones they become a bar fixed to the bottom of the screen.
 */
export function NavLinks() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="flex items-center gap-6 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-10 max-sm:justify-around max-sm:gap-0 max-sm:bg-raised max-sm:px-1.5 max-sm:pt-2 max-sm:pb-[calc(8px+env(safe-area-inset-bottom,0px))]"
    >
      {links.map((link) => {
        const current = isCurrentPage(pathname, link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? "page" : undefined}
            className={`flex min-h-11 items-center font-medium transition-colors duration-150 ease-out max-sm:px-2.5 max-sm:text-[15px] ${
              current ? "text-ink" : "text-soft hover:text-ink"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
