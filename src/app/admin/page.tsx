"use client";

import Link from "next/link";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";

const AREAS = [
  ["Tables & QR Codes", "/admin/tables", "View live QR codes, create tables, download printable PDF, rotate tokens"],
  ["Menu", "/admin/menu", "Categories, items, allergens, tags, availability, and AI translation drafts"],
  ["Customers", "/admin/customers", "Search, view, export CSV (consented), anonymize on request"],
  ["Vouchers", "/admin/vouchers", "Overview, search by code, void with reason"],
  ["Referrals", "/admin/referrals", "Flagged review queue (approve / reject)"],
  ["Feedback", "/admin/feedback", "Private inbox, ratings, Google clicks"],
  ["Messages", "/admin/messages", "Templates, logs, test send"],
  ["Analytics", "/admin/analytics", "Funnel, retention, message stats, language split"],
  ["Settings", "/admin/settings", "Branding, section-2 config, Google Place ID, timezone, currency"],
  ["Audit log", "/admin/audit", "Viewer"],
];

export default function AdminHome() {
  const { ready, logout } = useStaffAuth();
  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Admin Dashboard" onLogout={logout} />
      <div className="grid gap-3 sm:grid-cols-2">
        {AREAS.map(([name, href, desc]) => (
          <Link
            key={href}
            href={href!}
            className="block rounded-xl border bg-card p-4 shadow-sm transition hover:border-primary/40 hover:bg-accent/50"
          >
            <span className="font-semibold">{name}</span>
            <span className="mt-1 block text-sm text-muted-foreground">{desc}</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
