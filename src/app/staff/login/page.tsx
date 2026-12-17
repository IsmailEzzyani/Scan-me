"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];

export default function StaffLogin() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [rememberDevice, setRememberDevice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("tg_staff_device_name");
      if (saved) {
        setName(saved);
        setRememberDevice(true);
      }
    } catch {
      /* ignore */
    }
  }, []);

  function tapKey(k: string) {
    if (k === "C") setPin("");
    else if (k === "⌫") setPin((p) => p.slice(0, -1));
    else if (pin.length < 12) setPin((p) => p + k);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/staff/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError("Invalid name or PIN");
        setPin("");
        return;
      }
      sessionStorage.setItem("tg_staff", data.token);
      sessionStorage.setItem("tg_staff_principal", JSON.stringify(data.principal));
      if (rememberDevice) localStorage.setItem("tg_staff_device_name", name.trim());
      else localStorage.removeItem("tg_staff_device_name");

      const role = data.principal?.role;
      if (role === "owner" || role === "manager") {
        router.push("/admin");
      } else if (role === "host") {
        router.push("/staff/tables");
      } else {
        router.push("/staff/board");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-8">
      <div className="rounded-2xl border bg-card p-6 shadow-md">
        <Link href="/" className="text-xs font-medium text-muted-foreground hover:text-primary">
          ← Back to TableGift
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Staff & Manager Sign In</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Tap your PIN or type it in. Shared tablets auto-lock after inactivity.
        </p>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (e.g. Staff or Admin)"
            className="rounded-lg border bg-background px-3 py-3 text-sm"
            autoComplete="username"
            required
          />
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            type="password"
            inputMode="numeric"
            placeholder="PIN"
            className="rounded-lg border bg-background px-3 py-3 text-center text-xl tracking-[0.4em]"
            autoComplete="current-password"
            required
          />

          <div className="grid grid-cols-3 gap-2">
            {KEYS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => tapKey(k)}
                className="tap rounded-xl border bg-background py-3 text-lg font-semibold active:bg-secondary"
              >
                {k}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={rememberDevice}
              onChange={(e) => setRememberDevice(e.target.checked)}
              className="h-4 w-4"
            />
            Remember my name on this device (PIN-only next time)
          </label>

          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" size="lg" disabled={loading || !name.trim() || !pin}>
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
}
