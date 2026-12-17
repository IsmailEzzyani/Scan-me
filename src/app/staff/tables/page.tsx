"use client";

import { useCallback, useEffect, useState } from "react";
import { StaffShell } from "@/components/staff/StaffShell";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { QrCode } from "@/components/QrCode";
import { Button } from "@/components/ui/button";

interface StaffTable {
  id: string;
  number: string;
  state: "free" | "seated" | "order_open" | "bill_pending";
  open_session: { id: string; opened_at: string } | null;
  open_orders: Array<{ id: string; number: number; status: string }>;
  qr_url: string;
}

const STATE_BADGE: Record<StaffTable["state"], string> = {
  free: "bg-muted text-muted-foreground",
  seated: "bg-sky-100 text-sky-900",
  order_open: "bg-amber-100 text-amber-900",
  bill_pending: "bg-emerald-100 text-emerald-900",
};

export default function StaffTablesPage() {
  const { ready, authFetch } = useStaffAuth();
  const [tables, setTables] = useState<StaffTable[]>([]);
  const [qrModal, setQrModal] = useState<StaffTable | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch("/api/staff/tables");
    if (res.ok) {
      const d = await res.json();
      setTables(d.tables ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function toggleSession(tableId: string, action: "open" | "close") {
    await authFetch("/api/staff/tables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tableId, action }),
    });
    void load();
  }

  if (!ready) return null;

  return (
    <StaffShell title="Tables">
      <div className="grid grid-cols-2 gap-3">
        {tables.map((t) => (
          <div key={t.id} className="flex flex-col justify-between rounded-2xl border bg-card p-3.5 shadow-sm">
            <div className="flex items-center justify-between gap-1">
              <span className="text-lg font-bold">Table {t.number}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${STATE_BADGE[t.state]}`}>
                {t.state.replace("_", " ")}
              </span>
            </div>

            {t.open_orders.length > 0 ? (
              <p className="mt-1.5 text-xs text-muted-foreground">
                Orders: {t.open_orders.map((o) => `#${o.number}`).join(", ")}
              </p>
            ) : null}

            <div className="mt-3 flex flex-col gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setQrModal(t)}>
                Show QR
              </Button>
              {t.open_session ? (
                <Button size="sm" variant="secondary" onClick={() => toggleSession(t.id, "close")}>
                  Close Session
                </Button>
              ) : (
                <Button size="sm" onClick={() => toggleSession(t.id, "open")}>
                  Open Session
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>

      {qrModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 p-6 backdrop-blur" onClick={() => setQrModal(null)}>
          <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border bg-card p-6 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-xl font-bold">Table {qrModal.number}</h2>
            <p className="mt-1 text-xs text-muted-foreground">Ask your guest to scan this QR code</p>
            <div className="my-5">
              <QrCode value={qrModal.qr_url} size={240} alt={`Table ${qrModal.number} QR`} />
            </div>
            <Button size="lg" className="w-full" onClick={() => setQrModal(null)}>Close</Button>
          </div>
        </div>
      ) : null}
    </StaffShell>
  );
}
