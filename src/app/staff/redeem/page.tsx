"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useStaffAuth } from "@/components/staff/useStaffAuth";

const ERROR_KEYS: Record<string, string> = {
  not_found: "Code not found.",
  void: "This code is no longer valid.",
  already_redeemed: "Already redeemed.",
  expired: "Expired.",
  not_yet_valid: "Not valid yet.",
  wrong_restaurant: "Wrong restaurant.",
  one_per_bill_conflict: "Only one voucher per bill.",
};

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

export default function Redeem() {
  const { ready, authFetch } = useStaffAuth();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<null | Record<string, unknown>>(null);
  const [billTotal, setBillTotal] = useState("");
  const [billRef, setBillRef] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  function stopCamera() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setScanning(false);
  }

  useEffect(() => () => stopCamera(), []);

  async function lookup(overrideCode?: string) {
    const target = (overrideCode ?? code).trim().toUpperCase();
    if (!target) return;
    setMessage(null);
    setPreview(null);
    const res = await authFetch(`/api/staff/redeem?code=${encodeURIComponent(target)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      setMessage(ERROR_KEYS[data.error] ?? data.message_key ?? "Not found");
      return;
    }
    setPreview(data.preview);
  }

  async function startCamera() {
    setMessage(null);
    const BD = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices?.getUserMedia) {
      setMessage("Camera QR detection is not supported in this browser — enter the code manually.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setScanning(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 50);

      const detector = new BD({ formats: ["qr_code"] });
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const hits = await detector.detect(videoRef.current);
          const raw = hits[0]?.rawValue?.trim();
          if (raw) {
            const upper = raw.toUpperCase();
            setCode(upper);
            stopCamera();
            void lookup(upper);
            return;
          }
        } catch {
          /* ignore frame error */
        }
        if (streamRef.current) requestAnimationFrame(() => void tick());
      };
      requestAnimationFrame(() => void tick());
    } catch {
      stopCamera();
      setMessage("Could not access camera. Check permissions or enter the code manually.");
    }
  }

  async function redeem() {
    setMessage(null);
    const res = await authFetch("/api/staff/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        billTotalMinor: billTotal ? Math.round(parseFloat(billTotal) * 100) : undefined,
        billRef: billRef || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      setMessage(ERROR_KEYS[data.error] ?? "Error");
      return;
    }
    setMessage("Redeemed ✓");
    setPreview(null);
    setCode("");
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">Redeem voucher</h1>
        <Link href="/staff/board" className="text-sm font-medium text-primary hover:underline">
          ← Orders Board
        </Link>
      </div>

      <div className="flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="GIFT-XXXX-XXX or scan QR"
          className="ltr-num flex-1 rounded-md border bg-card px-3 py-3"
          dir="ltr"
        />
        <Button onClick={() => lookup()}>Check</Button>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">One voucher per bill.</p>
        {scanning ? (
          <Button size="sm" variant="outline" onClick={stopCamera}>Stop Camera</Button>
        ) : (
          <Button size="sm" variant="outline" onClick={startCamera}>Scan QR with Camera</Button>
        )}
      </div>

      {scanning ? (
        <div className="mt-3 overflow-hidden rounded-xl border bg-black">
          <video ref={videoRef} playsInline muted className="h-56 w-full object-cover" />
        </div>
      ) : null}

      {message ? (
        <p role="alert" className={`mt-3 rounded-md p-3 text-sm ${message.startsWith("Redeemed") ? "bg-accent" : "bg-destructive/10 text-destructive"}`}>
          {message}
        </p>
      ) : null}

      {preview ? (
        <div className="mt-4 rounded-xl border bg-card p-4 shadow-sm">
          <p><span className="text-muted-foreground">Customer:</span> {String(preview.customer_first_name ?? "")}</p>
          <p><span className="text-muted-foreground">Offer:</span> {String(preview.offer)} · {String(preview.benefit_type)} {String(preview.benefit_value)}</p>
          <p className="text-xs text-muted-foreground">
            Valid {new Date(String(preview.valid_from)).toLocaleDateString()} – {new Date(String(preview.expires_at)).toLocaleDateString()}
          </p>
          <pre className="mt-1 text-xs">{JSON.stringify(preview.rules)}</pre>
          <label className="mt-3 block text-sm">
            Bill total (optional, for ROI)
            <input value={billTotal} onChange={(e) => setBillTotal(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-md border px-3 py-2" />
          </label>
          <label className="mt-2 block text-sm">
            Bill reference (optional)
            <input value={billRef} onChange={(e) => setBillRef(e.target.value)} className="mt-1 w-full rounded-md border px-3 py-2" />
          </label>
          <Button className="mt-3 w-full" onClick={redeem}>Redeem</Button>
        </div>
      ) : null}
    </main>
  );
}
