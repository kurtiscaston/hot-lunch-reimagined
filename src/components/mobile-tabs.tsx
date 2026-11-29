"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Calendar, CircleHelp, CreditCard, House, Inbox, Users, UtensilsCrossed } from "lucide-react";

import { useHash } from "@/components/use-hash";
import {
  VOLUNTEER_SECTIONS,
  volunteerSectionActive,
  volunteerSectionHref,
} from "@/components/volunteer-nav";
import { cn } from "@/lib/utils";

function tabClass(active: boolean) {
  return cn(
    "flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 overflow-hidden text-[10px] leading-none font-medium text-ink-2",
    active && "font-semibold text-brand",
  );
}

export function MobileTabs() {
  const pathname = usePathname();
  const hash = useHash();
  const volunteer = pathname === "/admin" || pathname.startsWith("/admin/");

  return (
    <nav
      aria-label={volunteer ? "Volunteer" : "Main"}
      className="fixed inset-x-0 bottom-0 z-30 flex h-[72px] border-t border-line bg-white md:hidden"
      data-print-hide="true"
    >
      {volunteer ? (
        <>
          {VOLUNTEER_SECTIONS.map((link) => {
            const href = volunteerSectionHref(pathname, link.hash);
            const active = volunteerSectionActive(pathname, link.hash, hash);
            const icon = sectionIcon(link.hash);
            return href.startsWith("#") ? (
              <a className={tabClass(active)} href={href} key={link.hash}>
                {icon}
                {link.short}
              </a>
            ) : (
              <Link className={tabClass(active)} href={href} key={link.hash}>
                {icon}
                {link.short}
              </Link>
            );
          })}
          <Link
            aria-current={pathname === "/admin/menu" ? "page" : undefined}
            className={tabClass(pathname === "/admin/menu")}
            href="/admin/menu"
          >
            <UtensilsCrossed aria-hidden="true" className="size-6" />
            Menu
          </Link>
        </>
      ) : (
        <>
          <Link aria-current={pathname === "/" ? "page" : undefined} className={tabClass(pathname === "/")} href="/">
            <House aria-hidden="true" className="size-6" />
            Home
          </Link>
          <Link
            aria-current={pathname.startsWith("/orders") ? "page" : undefined}
            className={tabClass(pathname.startsWith("/orders"))}
            href="/orders"
          >
            <Calendar aria-hidden="true" className="size-6" />
            Orders
          </Link>
          <Link
            aria-current={pathname.startsWith("/payments") ? "page" : undefined}
            className={tabClass(pathname.startsWith("/payments"))}
            href="/payments"
          >
            <CreditCard aria-hidden="true" className="size-6" />
            Payments
          </Link>
          <button className={tabClass(false)} disabled type="button">
            <CircleHelp aria-hidden="true" className="size-6" />
            Help
          </button>
        </>
      )}
    </nav>
  );
}

function sectionIcon(hash: string) {
  switch (hash) {
    case "#payments":
      return <CreditCard aria-hidden="true" className="size-6" />;
    case "#missing":
      return <Users aria-hidden="true" className="size-6" />;
    case "#outbox":
      return <Inbox aria-hidden="true" className="size-6" />;
    case "#year":
      return <Calendar aria-hidden="true" className="size-6" />;
    default:
      return <ChartIcon />;
  }
}

function ChartIcon() {
  return (
    <svg aria-hidden="true" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M5 20V10M12 20V4M19 20v-7" strokeLinecap="round" />
    </svg>
  );
}
