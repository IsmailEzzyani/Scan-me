"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface VoucherRow {
  id: string;
  code: string;
  type: string;
  benefit_type: string;
  benefit_value: number;
  status: string;
  valid_from: string;
  expires_at: string;
  redeemed_at: string | null;
}

const STATUSES = ["all", "scheduled", "active", "redeemed", "expired", "void"];

export default function AdminVouchersPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("all");
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (code.trim()) p.set("code", code.trim());
      if (status !== "all") p.set("status", status);
      const res = await authFetch(`/api/admin/vouchers?${p.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setVouchers(d.vouchers ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, code, status]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function voidVoucher(id: string) {
    const reason = prompt("Reason for voiding this voucher?") ?? "";
    const res = await authFetch("/api/admin/vouchers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "void", reason }),
    });
    if (res.ok) void load();
  }

  async function extendVoucher(id: string) {
    const days = Number(prompt("Extend by how many days?", "7") ?? "7");
    if (!days || days < 1) return;
    const res = await authFetch("/api/admin/vouchers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "extend", extendDays: days }),
    });
    if (res.ok) void load();
  }

  async function bulkExpire() {
    const res = await authFetch("/api/admin/vouchers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "bulk_expire" }),
    });
    if (res.ok) {
      const d = await res.json();
      setMsg(`Expired ${d.expired ?? 0} overdue vouchers.`);
      void load();
    }
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Vouchers" onLogout={logout} />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${status === s ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}
            >
              {s}
            </button>
          ))}
        </div>
        <Button size="sm" variant="outline" onClick={bulkExpire}>Run Bulk Expire</Button>
      </div>

      {msg ? <p className="mb-3 text-xs font-medium text-primary">{msg}</p> : null}

      <form
        onSubmit={(e) => { e.preventDefault(); void load(); }}
        className="mb-5 flex gap-2 rounded-2xl border bg-card p-4 shadow-sm"
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="Search by code (e.g. GIFT-…)"
          className="flex-1 rounded-lg border bg-background px-3 py-2 text-sm font-mono"
        />
        <Button type="submit">Search</Button>
      </form>

      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading vouchers…</p>
      ) : vouchers.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No vouchers found.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Benefit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Validity</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {vouchers.map((v) => (
                <tr key={v.id}>
                  <td className="px-4 py-3 font-mono font-semibold">{v.code}</td>
                  <td className="px-4 py-3 text-xs">{v.type}</td>
                  <td className="px-4 py-3 text-xs">
                    {v.benefit_type === "free_item" ? "Free item" : v.benefit_type === "percent" ? `${v.benefit_value}% off` : `${v.benefit_value} off`}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium">{v.status}</span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {new Date(v.valid_from).toLocaleDateString()} – {new Date(v.expires_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {v.status !== "redeemed" && v.status !== "void" ? (
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => extendVoucher(v.id)}>Extend</Button>
                        <Button size="sm" variant="destructive" onClick={() => voidVoucher(v.id)}>Void</Button>
                      </div>
                    ) : null}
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
