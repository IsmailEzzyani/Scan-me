"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface QrCodeProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}

export function QrCode({ value, size = 192, alt = "QR code", className = "" }: QrCodeProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { margin: 2, width: size * 2, color: { dark: "#111827", light: "#ffffff" } })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setSrc(null);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!src) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-xl border bg-white text-xs text-muted-foreground ${className}`}
        aria-label={alt}
      >
        QR…
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      className={`rounded-xl border bg-white p-2 shadow-sm ${className}`}
    />
  );
}
