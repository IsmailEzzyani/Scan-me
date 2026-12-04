import Link from "next/link";

const AREAS = [
  ["Tables & QR Codes", "/admin/tables", "View live QR codes, create tables, download printable PDF, rotate tokens"],
  ["Menu", "/admin/menu", "Categories, items, photos, allergens, translations (draft/approved), draft with AI"],
  ["Customers", "/admin/customers", "Search, view, export CSV (consented), delete on request"],
  ["Vouchers", "/admin/vouchers", "Overview, search by code, void with reason"],
  ["Referrals", "/admin/referrals", "Flagged review queue"],
  ["Feedback", "/admin/feedback", "Private inbox, ratings, Google clicks"],
  ["Messages", "/admin/messages", "Templates, logs, budget, test send"],
  ["Analytics", "/admin/analytics", "Funnel, retention, message stats, language split"],
  ["Settings", "/admin/settings", "Branding, all section-2 values, Google Place ID, staff numbers, timezone, currency, legal"],
  ["Audit log", "/admin/audit", "Viewer"],
];

export default function AdminHome() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/" className="text-xs font-medium text-muted-foreground hover:text-primary">
            ← Back to Home
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Admin Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage tables, QR codes, menu, vouchers, and analytics. Sign in as Admin via Staff Login.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/staff/board" className="rounded-lg border bg-card px-3.5 py-2 text-sm font-medium hover:bg-secondary">
            Staff Board
          </Link>
          <Link href="/staff/login" className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground">
            Sign In
          </Link>
        </div>
      </div>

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
