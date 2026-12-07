"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function getStaffToken(): string {
  if (typeof sessionStorage === "undefined") return "";
  return sessionStorage.getItem("tg_staff") ?? "";
}

export function useStaffAuth() {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getStaffToken()) {
      router.replace("/staff/login");
      return;
    }
    setReady(true);
  }, [router]);

  const authFetch = useCallback(
    async (input: string, init?: RequestInit): Promise<Response> => {
      const token = getStaffToken();
      if (!token) {
        router.replace("/staff/login");
        return new Response(null, { status: 401 });
      }
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${token}`);
      const res = await fetch(input, { ...init, headers });
      if (res.status === 401) {
        sessionStorage.removeItem("tg_staff");
        router.replace("/staff/login");
      }
      return res;
    },
    [router],
  );

  const logout = useCallback(() => {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem("tg_staff");
    router.push("/staff/login");
  }, [router]);

  return { ready, authFetch, logout };
}
