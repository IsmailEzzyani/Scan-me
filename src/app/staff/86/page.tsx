"use client";

import { useCallback, useEffect, useState } from "react";
import { StaffShell } from "@/components/staff/StaffShell";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface Item86 {
  id: string;
  name: string;
  kind: string;
  available: boolean;
  is_available: boolean;
}

export default function Staff86Page() {
  const { ready, authFetch } = useStaffAuth();
  const [items, setItems] = useState<Item86[]>([]);

  const load = useCallback(async () => {
    const res = await authFetch("/api/staff/86");
    if (res.ok) {
      const d = await res.json();
      setItems(d.items ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function toggle(item: Item86) {
    const next = !(item.is_available && item.available);
    await authFetch("/api/staff/86", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: item.id, isAvailable: next }),
    });
    void load();
  }

  if (!ready) return null;

  return (
    <StaffShell title="86 / Availability Board">
      <p className="mb-3 text-xs text-muted-foreground">
        Toggle items sold out (86&apos;d). Sold-out items are greyed out on the customer menu and blocked at checkout.
      </p>
      <div className="space-y-2">
        {items.map((item) => {
          const avail = item.is_available && item.available;
          return (
            <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3.5 shadow-sm">
              <div>
                <div className="font-semibold">{item.name}</div>
                <div className="text-xs text-muted-foreground">{item.kind}</div>
              </div>
              <Button
                size="sm"
                variant={avail ? "outline" : "destructive"}
                onClick={() => toggle(item)}
              >
                {avail ? "Available (Tap to 86)" : "86'd / Sold Out"}
              </Button>
            </div>
          );
        })}
      </div>
    </StaffShell>
  );
}
