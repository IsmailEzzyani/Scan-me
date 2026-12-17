"use client";

import { useState } from "react";
import { StaffShell } from "@/components/staff/StaffShell";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

export default function StaffHelpPage() {
  const { ready, authFetch } = useStaffAuth();
  const [reason, setReason] = useState("");
  const [sent, setSent] = useState<string | null>(null);

  async function send(type: "call_manager" | "report_problem") {
    if (!reason.trim()) return;
    setSent(null);
    const res = await authFetch("/api/staff/alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, reason: reason.trim() }),
    });
    if (res.ok) {
      setReason("");
      setSent(type === "call_manager" ? "Manager called." : "Problem reported.");
    }
  }

  if (!ready) return null;

  return (
    <StaffShell title="Help & Escalation">
      <div className="space-y-4 rounded-2xl border bg-card p-4 shadow-sm">
        <textarea
          rows={4}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Describe what you need help with…"
          className="w-full rounded-lg border bg-background p-3 text-sm"
        />
        <div className="flex flex-col gap-2">
          <Button variant="destructive" size="lg" disabled={!reason.trim()} onClick={() => send("call_manager")}>
            Call Manager
          </Button>
          <Button variant="outline" size="lg" disabled={!reason.trim()} onClick={() => send("report_problem")}>
            Report a Problem
          </Button>
        </div>
        {sent ? <p className="text-sm font-medium text-primary">{sent}</p> : null}
      </div>
    </StaffShell>
  );
}
