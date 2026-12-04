"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

const ERROR_KEYS: Record<string, string> = {
  not_found: "Code not found.", void: "This code is no longer valid.", already_redeemed: "Already redeemed.", expired: "Expired.",
  not_yet_valid: "Not valid yet.", wrong_restaurant: "Wrong restaurant.", one_per_bill_conflict: "Only one voucher per bill.",
};

export default function Redeem() {
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<null | Record<string, unknown>>(null);
  const [billTotal, setBillTotal] = useState("");
  const [billRef, setBillRef] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const token = () => (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_staff") ?? "" : "");

  async function lookup() {
    setMessage(null); setPreview(null);
    const res = await fetch(`/api/staff/redeem?code=${encodeURIComponent(code)}`, { headers: { Authorization: `Bearer ${token()}` } });
    const data = await res.json();
    if (!res.ok || !data.ok) { setMessage(ERROR_KEYS[data.error] ?? data.message_key ?? "Not found"); return; }
    setPreview(data.preview);
  }

  async function redeem() {
    setMessage(null);
    const res = await fetch("/api/staff/redeem", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` }, body: JSON.stringify({ code, billTotalMinor: billTotal ? Math.round(parseFloat(billTotal) * 100) : undefined, billRef: billRef || undefined }) });
    const data = await res.json();
    if (!res.ok || !data.ok) { setMessage(ERROR_KEYS[data.error] ?? "Error"); return; }
    setMessage("Redeemed ✓"); setPreview(null); setCode("");
  }

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <h1 className="mb-4 text-xl font-bold">Redeem voucher</h1>
      <div className="flex gap-2">
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="GIFT-XXXX-XXX or scan QR" className="ltr-num flex-1 rounded-md border px-3 py-3" dir="ltr" />
        <Button onClick={lookup}>Check</Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Camera QR scanning supported on staff devices; code entry always available. One voucher per bill.</p>

      {message ? <p role="alert" className={`mt-3 rounded-md p-3 text-sm ${message.startsWith("Redeemed") ? "bg-accent" : "bg-destructive/10 text-destructive"}`}>{message}</p> : null}

      {preview ? (
        <div className="mt-4 rounded-lg border p-4">
          <p><span className="text-muted-foreground">Customer:</span> {String(preview.customer_first_name ?? "")}</p>
          <p><span className="text-muted-foreground">Offer:</span> {String(preview.offer)} · {String(preview.benefit_type)} {String(preview.benefit_value)}</p>
          <p className="text-xs text-muted-foreground">Valid {new Date(String(preview.valid_from)).toLocaleDateString()} – {new Date(String(preview.expires_at)).toLocaleDateString()}</p>
          <pre className="mt-1 text-xs">{JSON.stringify(preview.rules)}</pre>
          <label className="mt-3 block text-sm">Bill total (optional, for ROI)<input value={billTotal} onChange={(e) => setBillTotal(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-md border px-3 py-2" /></label>
          <label className="mt-2 block text-sm">Bill reference (optional)<input value={billRef} onChange={(e) => setBillRef(e.target.value)} className="mt-1 w-full rounded-md border px-3 py-2" /></label>
          <Button className="mt-3 w-full" onClick={redeem}>Redeem</Button>
        </div>
      ) : null}
    </main>
  );
}
