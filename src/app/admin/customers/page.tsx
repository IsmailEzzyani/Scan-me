"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface CustomerRow {
  id: string;
  name: string | null;
  phone_e164: string | null;
  email: string | null;
  locale: string;
  referral_code: string | null;
  suppressed: boolean;
  created_at: string;
}

interface DataRequestRow {
  id: string;
  kind: "export" | "delete";
  status: string;
  created_at: string;
  customers?: { name?: string | null; phone_e164?: string | null } | null;
}

export default function AdminCustomersPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [requests, setRequests] = useState<DataRequestRow[]>([]);
  const [q, setQ] = useState("");
  const [marketingOnly, setMarketingOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (marketingOnly) params.set("marketingOnly", "1");
      const [cRes, rRes] = await Promise.all([
        authFetch(`/api/admin/customers?${params.toString()}`),
        authFetch("/api/admin/data-requests"),
      ]);
      if (cRes.ok) {
        const d = await cRes.json();
        setCustomers(d.customers ?? []);
      }
      if (rRes.ok) {
        const rd = await rRes.json();
        setRequests(rd.requests ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, q, marketingOnly]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function downloadCsv() {
    const res = await authFetch("/api/admin/customers?format=csv&marketingOnly=1");
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "customers-consented.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function deleteCustomer(id: string) {
    if (!confirm("Anonymize and delete this customer's personal data?")) return;
    const res = await authFetch(`/api/admin/customers?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) void load();
  }

  async function resolveReq(id: string, action: "complete" | "reject") {
    await authFetch("/api/admin/data-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    void load();
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Customers & GDPR Requests" onLogout={logout} />

      {requests.filter((r) => r.status === "pending").length > 0 ? (
        <section className="mb-6 rounded-2xl border border-amber-300 bg-amber-50/60 p-4 shadow-sm">
          <h2 className="mb-2 text-sm font-bold">Pending GDPR Data Requests</h2>
          <div className="space-y-2">
            {requests.filter((r) => r.status === "pending").map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-xs">
                <div>
                  <span className="font-bold uppercase">{r.kind}</span> · {r.customers?.name ?? "Guest"} ({r.customers?.phone_e164 ?? "—"})
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => resolveReq(r.id, "complete")}>Approve &amp; Execute</Button>
                  <Button size="sm" variant="outline" onClick={() => resolveReq(r.id, "reject")}>Reject</Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, phone, or email…"
            className="min-w-[220px] flex-1 rounded-lg border bg-background px-3 py-2 text-sm"
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={marketingOnly} onChange={(e) => setMarketingOnly(e.target.checked)} className="h-4 w-4" />
            Marketing consented only
          </label>
          <Button variant="outline" onClick={load}>Search</Button>
        </div>
        <Button onClick={downloadCsv}>Export Consented CSV</Button>
      </div>

      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading customers…</p>
      ) : customers.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No customers found.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Locale</th>
                <th className="px-4 py-3">Referral</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-medium">
                    {c.name ?? "—"}
                    {c.suppressed ? <span className="ml-2 rounded bg-destructive/10 px-1.5 py-0.5 text-xs text-destructive">STOP</span> : null}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{c.phone_e164 ?? "—"}</td>
                  <td className="px-4 py-3 text-xs">{c.email ?? "—"}</td>
                  <td className="px-4 py-3 text-xs uppercase">{c.locale}</td>
                  <td className="px-4 py-3 font-mono text-xs">{c.referral_code ?? "—"}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="destructive" onClick={() => deleteCustomer(c.id)}>Anonymize</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
