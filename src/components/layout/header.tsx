"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";

interface HeaderProps {
  title: string;
}

export function Header({ title }: HeaderProps) {
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60_000);

    return () => clearInterval(timer);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-gray-200 bg-white px-8">
      <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
      <div className="flex items-center gap-2 text-sm text-gray-500">
        <time dateTime={currentTime.toISOString()}>
          {format(currentTime, "EEEE, MMMM d, yyyy · h:mm a")}
        </time>
      </div>
    </header>
  );
}
