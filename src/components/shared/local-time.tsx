"use client";

import { useEffect, useState } from "react";

// Renders a timestamp in the VIEWER's local timezone. Server components that
// call toLocaleString() directly format in the server's zone (UTC on Vercel),
// which shows e.g. "12:44 AM" for an 8:44 PM ET submission. Formatting after
// mount guarantees the browser's zone and avoids a hydration mismatch.
export function LocalTime({ iso, dateOnly = false }: { iso: string; dateOnly?: boolean }) {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    const d = new Date(iso);
    setText(dateOnly ? d.toLocaleDateString() : d.toLocaleString());
  }, [iso, dateOnly]);

  return (
    <time dateTime={iso} suppressHydrationWarning>
      {text ?? ""}
    </time>
  );
}
