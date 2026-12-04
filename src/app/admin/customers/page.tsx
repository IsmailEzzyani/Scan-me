"use client";
import { useEffect, useState } from "react";
const token = () => (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_staff") ?? "" : "");
export default function Page() {
  const [data, setData] = useState<unknown>(null);
  useEffect(() => { (async () => { const res = await fetch("/api/admin/customers", { headers: { Authorization: "Bearer " + token() } }); if (res.ok) setData(await res.json()); })(); }, []);
  return (<main className="mx-auto max-w-3xl px-4 py-6"><h1 className="mb-4 text-xl font-bold">Customers</h1><p className="mb-3 text-xs text-muted-foreground">CSV export (marketing-consented only): <code>/api/admin/customers?format=csv&amp;marketingOnly=1</code></p>{data ? <pre className="overflow-auto rounded-md border p-3 text-xs">{JSON.stringify(data, null, 2)}</pre> : <p>Loading…</p>}</main>);
}
