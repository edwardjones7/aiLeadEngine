"use client";

import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";

interface AppShellProps {
  children: React.ReactNode;
  user: {
    name: string;
    email: string;
    role: string;
  };
}

export function AppShell({ children, user }: AppShellProps) {
  return (
    <div className="min-h-screen bg-surface">
      <Sidebar user={user} />
      <div className="pl-64">
        <main className="px-8 py-6">{children}</main>
      </div>
    </div>
  );
}
