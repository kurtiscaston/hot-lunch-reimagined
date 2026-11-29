export const VOLUNTEER_SECTIONS = [
  { hash: "#totals", label: "Totals", short: "Totals" },
  { hash: "#payments", label: "Payments", short: "Payments" },
  { hash: "#missing", label: "Missing", short: "Missing" },
  { hash: "#outbox", label: "Outbox", short: "Outbox" },
  { hash: "#year", label: "School year", short: "Year" },
] as const;

export function volunteerSectionHref(pathname: string, hash: string): string {
  return pathname === "/admin" ? hash : `/admin${hash}`;
}

export function volunteerSectionActive(pathname: string, hash: string, currentHash: string): boolean {
  if (pathname !== "/admin") {
    return false;
  }
  return currentHash === hash || (hash === "#totals" && currentHash === "");
}
