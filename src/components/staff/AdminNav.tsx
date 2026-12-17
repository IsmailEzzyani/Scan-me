"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";

const LINKS = [
  ["Overview", "/admin"],
  ["Orders", "/admin/orders"],
  ["Alerts", "/admin/alerts"],
  ["Tables", "/admin/tables"],
  ["Menu", "/admin/menu"],
  ["Vouchers", "/admin/vouchers"],
  ["Customers", "/admin/customers"],
  ["Referrals", "/admin/referrals"],
  ["Feedback", "/admin/feedback"],
  ["Messages", "/admin/messages"],
  ["Staff", "/admin/staff"],
  ["Analytics", "/admin/analytics"],
  ["Settings", "/admin/settings"],
  ["Audit", "/admin/audit"],
];

export function AdminHeader({
  title,
  alertCount = 0,
  onLogout,
}: {
  title: string;
  alertCount?: number;
  onLogout?: () => void;
}) {
  const path = usePathname();
  return (
    <header className="mb-6 border-b pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/" className="text-xs font-medium text-muted-foreground hover:text-primary">
            ← Home
          </Link>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/alerts"
            className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
              alertCount > 0 ? "border-destructive bg-destructive/10 text-destructive" : "bg-card hover:bg-secondary"
            }`}
          >
            🔔 Alerts{alertCount > 0 ? ` (${alertCount})` : ""}
          </Link>
          <Link href="/staff/board" className="rounded-lg border bg-card px-3 py-2 text-xs font-medium hover:bg-secondary">
            Staff Board
          </Link>
          {onLogout ? (
            <Button size="sm" variant="outline" onClick={onLogout}>
              Sign out
            </Button>
          ) : null}
        </div>
      </div>
      <nav className="mt-3 flex flex-wrap gap-1.5">
        {LINKS.map(([label, href]) => {
          const active = path === href;
          return (
            <Link
              key={href}
              href={href!}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-secondary"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
