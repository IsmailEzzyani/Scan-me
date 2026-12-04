"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const token = () => (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_staff") ?? "" : "");

export default function AdminSettings() {
  const [restaurant, setRestaurant] = useState<Record<string, unknown> | null>(null);
  const [config, setConfig] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/settings", { headers: { Authorization: `Bearer ${token()}` } });
      const data = await res.json();
      setRestaurant(data.restaurant ?? null);
      setConfig(JSON.stringify(data.restaurant?.config ?? {}, null, 2));
    })();
  }, []);

  async function save() {
    setMsg(null);
    let parsed; try { parsed = JSON.parse(config); } catch { setMsg("Invalid JSON"); return; }
    const res = await fetch("/api/admin/settings", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` }, body: JSON.stringify({ config: parsed, name: restaurant?.name, timezone: restaurant?.timezone, currency: restaurant?.currency, google_place_id: restaurant?.google_place_id }) });
    setMsg(res.ok ? "Saved" : "Error saving");
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="mb-4 text-xl font-bold">Settings</h1>
      <p className="mb-3 text-sm text-muted-foreground">All section-2 values editable. Google review URL uses Google Place ID. Staff WhatsApp numbers 1-3.</p>
      <textarea value={config} onChange={(e) => setConfig(e.target.value)} rows={24} className="w-full rounded-md border p-3 font-mono text-xs" />
      {msg ? <p className="mt-2 text-sm">{msg}</p> : null}
      <Button className="mt-3" onClick={save}>Save</Button>
    </main>
  );
}
