"use client";
import { useEffect, useState } from "react";
const token = () => (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_staff") ?? "" : "");
export default function Page() {
  const [data, setData] = useState<unknown>(null);
  useEffect(() => { (async () => { const res = await fetch("/api/admin/referrals", { headers: { Authorization: "Bearer " + token() } }); if (res.ok) setData(await res.json()); })(); }, []);
  return (<main className="mx-auto max-w-3xl px-4 py-6"><h1 className="mb-4 text-xl font-bold">Referral review queue</h1>{data ? <pre className="overflow-auto rounded-md border p-3 text-xs">{JSON.stringify(data, null, 2)}</pre> : <p>Loading…</p>}</main>);
}
