"use client";

import { useEffect, useState } from "react";

const token = () => (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_staff") ?? "" : "");

export default function AdminAnalytics() {
  const [data, setData] = useState<null | Record<string, unknown>>(null);
  useEffect(() => { (async () => { const res = await fetch("/api/admin/analytics", { headers: { Authorization: `Bearer ${token()}` } }); if (res.ok) setData(await res.json()); })(); }, []);

  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <h1 className="mb-4 text-xl font-bold">Analytics (no PII)</h1>
      {!data ? <p>Loading…</p> : (
        <>
          <h2 className="mt-4 font-semibold">Funnel (30d)</h2>
          <ul className="text-sm">{(data.funnel as Array<{ name: string; count: number }>).map((f) => <li key={f.name} className="flex justify-between border-b py-1"><span>{f.name}</span><span>{f.count}</span></li>)}</ul>
          <h2 className="mt-4 font-semibold">Language split</h2><pre className="text-xs">{JSON.stringify(data.langSplit, null, 2)}</pre>
          <h2 className="mt-4 font-semibold">Vouchers redeemed (30d)</h2><p>{String(data.vouchersRedeemed30d)}</p>
          <h2 className="mt-4 font-semibold">Marketing this month</h2><p>{String(data.monthlyMarketingThisMonth)}</p>
          <h2 className="mt-4 font-semibold">Per template</h2><pre className="text-xs">{JSON.stringify(data.perTemplate, null, 2)}</pre>
        </>
      )}
    </main>
  );
}
