"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { QrCode } from "@/components/QrCode";
import { Button } from "@/components/ui/button";

interface TableRow {
  id: string;
  number: string;
  token_version: number;
  active: boolean;
}

export default function AdminTablesPage() {
  const [tables, setTables] = useState<TableRow[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [newNumber, setNewNumber] = useState("");
  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const token = () => (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_staff") ?? "" : "");

  const loadTables = useCallback(async () => {
    setLoading(true);
    try {
      const t = token();
      const res = await fetch("/api/admin/tables", { headers: { Authorization: `Bearer ${t}` } });
      if (res.status === 401) {
        setUnauthorized(true);
        return;
      }
      if (!res.ok) return;
      setUnauthorized(false);
      const data = (await res.json()) as { tables?: TableRow[] };
      const list = data.tables ?? [];
      setTables(list);

      const pairs = await Promise.all(
        list.map(async (tbl) => {
          const r = await fetch("/api/admin/tables", {
            method: "PUT",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
            body: JSON.stringify({ id: tbl.id }),
          });
          if (!r.ok) return [tbl.id, ""] as const;
          const d = (await r.json()) as { url?: string };
          return [tbl.id, d.url ?? ""] as const;
        }),
      );
      setUrls(Object.fromEntries(pairs));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTables();
  }, [loadTables]);

  async function addTable(e: React.FormEvent) {
    e.preventDefault();
    const num = newNumber.trim();
    if (!num) return;
    await fetch("/api/admin/tables", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
      body: JSON.stringify({ number: num }),
    });
    setNewNumber("");
    void loadTables();
  }

  async function rotateToken(id: string) {
    setBusyId(id);
    try {
      await fetch("/api/admin/tables", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ id }),
      });
      await loadTables();
    } finally {
      setBusyId(null);
    }
  }

  async function downloadPdf(mode: "per-page" | "sheet") {
    const res = await fetch(`/api/admin/qr-pdf?mode=${mode}`, {
      headers: { Authorization: `Bearer ${token()}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `table-qr-${mode}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyUrl(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      /* clipboard blocked */
    }
  }

  if (unauthorized) {
    return (
      <main className="mx-auto max-w-lg px-4 py-12 text-center">
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-bold">Admin sign-in required</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in with an Admin account to view, generate, rotate, and print table QR codes.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link href="/staff/login">
              <Button>Go to Staff / Admin Login</Button>
            </Link>
            <Link href="/">
              <Button variant="outline">Back Home</Button>
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/admin" className="text-xs font-medium text-muted-foreground hover:text-primary">
            ← Admin Dashboard
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Tables & QR Codes</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadPdf("per-page")}>
            Download PDF (1/page)
          </Button>
          <Button variant="outline" onClick={() => downloadPdf("sheet")}>
            Download PDF (2×2 sheet)
          </Button>
        </div>
      </div>

      <form onSubmit={addTable} className="mb-6 flex flex-wrap gap-2 rounded-xl border bg-card p-4 shadow-sm">
        <input
          value={newNumber}
          onChange={(e) => setNewNumber(e.target.value)}
          placeholder="New table number (e.g. 7)"
          className="flex-1 rounded-lg border bg-background px-3 py-2 text-sm"
        />
        <Button type="submit">Add Table</Button>
      </form>

      {loading ? (
        <p className="py-12 text-center text-muted-foreground">Loading tables and generating QR codes…</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((t) => {
            const url = urls[t.id] ?? "";
            const relPath = url.replace(/^https?:\/\/[^/]+/, "");
            return (
              <div key={t.id} className="flex flex-col items-center rounded-2xl border bg-card p-5 text-center shadow-sm">
                <div className="flex w-full items-center justify-between">
                  <span className="text-lg font-bold">Table {t.number}</span>
                  <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-primary">
                    v{t.token_version}
                  </span>
                </div>

                <div className="my-4">
                  {url ? <QrCode value={url} size={176} alt={`Table ${t.number} QR`} /> : null}
                </div>

                <div className="mt-auto flex w-full flex-col gap-2">
                  <div className="flex gap-2">
                    {relPath ? (
                      <Link href={relPath} className="flex-1">
                        <Button size="sm" className="w-full">Open</Button>
                      </Link>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={() => copyUrl(t.id, url)}
                      disabled={!url}
                    >
                      {copiedId === t.id ? "Copied!" : "Copy URL"}
                    </Button>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => rotateToken(t.id)}
                    disabled={busyId === t.id}
                  >
                    {busyId === t.id ? "Rotating…" : "Rotate QR Token"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
