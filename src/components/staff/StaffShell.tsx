"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Button } from "@/components/ui/button";

export interface StaffInfo {
  id: string;
  name: string;
  role: string;
  restaurant_id: string;
}

const IDLE_LOCK_MS = 150_000; // 2.5 min inactivity lock for shared tablets

const NAV = [
  ["Board", "/staff/board"],
  ["Redeem", "/staff/redeem"],
  ["Tables", "/staff/tables"],
  ["86", "/staff/86"],
  ["Shift", "/staff/shift"],
  ["Help", "/staff/help"],
];

export function StaffShell({ children, title }: { children: React.ReactNode; title?: string }) {
  const path = usePathname();
  const router = useRouter();
  const [principal, setPrincipal] = useState<StaffInfo | null>(null);
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState("");
  const [unlockErr, setUnlockErr] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("tg_staff_principal");
      if (raw) setPrincipal(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setLocked(true), IDLE_LOCK_MS);
    };
    reset();
    const events = ["pointerdown", "keydown", "touchstart", "scroll"];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, []);

  const switchUser = useCallback(async () => {
    sessionStorage.removeItem("tg_staff");
    sessionStorage.removeItem("tg_staff_principal");
    await fetch("/api/staff/logout", { method: "POST" }).catch(() => {});
    router.push("/staff/login");
  }, [router]);

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlockErr(null);
    const name = principal?.name || localStorage.getItem("tg_staff_device_name") || "";
    if (!name || !pin) {
      setUnlockErr("Enter PIN");
      return;
    }
    const res = await fetch("/api/staff/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, pin }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setUnlockErr("Invalid PIN");
      setPin("");
      return;
    }
    sessionStorage.setItem("tg_staff", data.token);
    sessionStorage.setItem("tg_staff_principal", JSON.stringify(data.principal));
    setPrincipal(data.principal);
    setPin("");
    setLocked(false);
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col bg-background">
      <header className="sticky top-0 z-20 border-b bg-card/95 px-3 py-2.5 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-bold">{principal?.name ?? "Staff"}</span>
            {principal?.role ? (
              <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold uppercase text-primary">
                {principal.role}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <Button size="sm" variant="outline" onClick={switchUser}>
              Switch user
            </Button>
          </div>
        </div>
        <nav className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
          {NAV.map(([label, href]) => {
            const active = path.startsWith(href!);
            return (
              <Link
                key={href}
                href={href!}
                className={`tap flex shrink-0 items-center rounded-lg border px-3 py-2 text-xs font-semibold ${
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-secondary"
                }`}
              >
                {label}
              </Link>
            );
          })}
          {principal?.role === "owner" || principal?.role === "manager" ? (
            <Link href="/admin" className="tap flex shrink-0 items-center rounded-lg border bg-background px-3 py-2 text-xs font-semibold hover:bg-secondary">
              Admin
            </Link>
          ) : null}
        </nav>
      </header>

      <main className="flex-1 px-3 py-4">
        {title ? <h1 className="mb-3 text-xl font-bold">{title}</h1> : null}
        {children}
      </main>

      {locked ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 p-4 backdrop-blur">
          <form onSubmit={unlock} className="w-full max-w-xs rounded-2xl border bg-card p-6 text-center shadow-lg">
            <h2 className="text-lg font-bold">Screen Locked</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {principal?.name ? `Unlock as ${principal.name}` : "Enter PIN to continue"}
            </p>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="PIN"
              className="mt-4 w-full rounded-lg border bg-background px-3 py-3 text-center text-xl tracking-widest"
            />
            {unlockErr ? <p className="mt-2 text-xs text-destructive">{unlockErr}</p> : null}
            <div className="mt-4 flex flex-col gap-2">
              <Button type="submit" size="lg">Unlock</Button>
              <Button type="button" variant="outline" onClick={switchUser}>Switch user</Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
