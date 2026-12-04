import { Suspense } from "react";
import { MenuClient } from "@/components/MenuClient";

export default function MenuPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center">Loading…</div>}>
      <MenuClient />
    </Suspense>
  );
}
