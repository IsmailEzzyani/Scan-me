"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export default function StaffLogin() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/staff/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError("Invalid name or PIN");
        return;
      }
      sessionStorage.setItem("tg_staff", data.token);
      if (data.principal?.role === "admin") {
        router.push("/admin");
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
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Staff & Admin Sign In</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter your name and PIN to access the order board or admin dashboard.
        </p>
        <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (e.g. Staff or Admin)"
            className="rounded-lg border bg-background px-3 py-3 text-sm"
            autoComplete="username"
          />
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            type="password"
            inputMode="numeric"
            placeholder="PIN"
            className="rounded-lg border bg-background px-3 py-3 text-sm"
            autoComplete="current-password"
          />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" size="lg" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
}
