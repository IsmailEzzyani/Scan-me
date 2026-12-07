"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

interface OutboxData {
  whatsapp: Array<Record<string, unknown>>;
  sms: Array<{ to: string; body: string }>;
  email: Array<{ to: string; subject: string; text?: string }>;
}

export default function DevOutboxPage() {
  const [data, setData] = useState<OutboxData | null>(null);
  const [disabled, setDisabled] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/dev/outbox");
    if (res.status === 404) {
      setDisabled(true);
      return;
    }
    if (res.ok) {
      setDisabled(false);
      setData(await res.json());
    }
  }, []);

  useEffect(() => {
    void load();
    const iv = setInterval(load, 2500);
    return () => clearInterval(iv);
  }, [load]);

  async function clearAll() {
    await fetch("/api/dev/outbox", { method: "DELETE" });
    void load();
  }

  if (disabled) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-bold">Dev Outbox Disabled</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Set <code>ENABLE_DEV_OUTBOX=true</code> in your environment to inspect mock messages.
          </p>
          <Link href="/" className="mt-4 inline-block">
            <Button variant="outline">Back Home</Button>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/" className="text-xs font-medium text-muted-foreground hover:text-primary">
            ← Back to Home
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Dev Mock Outbox</h1>
          <p className="text-sm text-muted-foreground">
            Inspect mock WhatsApp, SMS, and Email messages (including 6-digit OTPs). Auto-refreshes every 2.5s.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={load}>Refresh</Button>
          <Button variant="destructive" onClick={clearAll}>Clear</Button>
        </div>
      </div>

      {!data ? (
        <p className="py-8 text-center text-muted-foreground">Loading…</p>
      ) : (
        <div className="grid gap-6">
          <section className="rounded-xl border bg-card p-4 shadow-sm">
            <h2 className="mb-3 font-semibold">WhatsApp ({data.whatsapp.length})</h2>
            {data.whatsapp.length === 0 ? (
              <p className="text-sm text-muted-foreground">No mock WhatsApp messages yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.whatsapp.map((m, i) => (
                  <li key={i} className="rounded-lg border bg-background p-3 text-xs">
                    <pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(m, null, 2)}</pre>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border bg-card p-4 shadow-sm">
            <h2 className="mb-3 font-semibold">SMS ({data.sms.length})</h2>
            {data.sms.length === 0 ? (
              <p className="text-sm text-muted-foreground">No mock SMS messages yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.sms.map((m, i) => (
                  <li key={i} className="rounded-lg border bg-background p-3 text-sm">
                    <div className="font-mono text-xs text-muted-foreground">{m.to}</div>
                    <div className="mt-1 font-medium">{m.body}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border bg-card p-4 shadow-sm">
            <h2 className="mb-3 font-semibold">Email ({data.email.length})</h2>
            {data.email.length === 0 ? (
              <p className="text-sm text-muted-foreground">No mock emails yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.email.map((m, i) => (
                  <li key={i} className="rounded-lg border bg-background p-3 text-sm">
                    <div className="font-semibold">{m.subject}</div>
                    <div className="text-xs text-muted-foreground">To: {m.to}</div>
                    {m.text ? <p className="mt-1 whitespace-pre-wrap text-xs">{m.text}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
