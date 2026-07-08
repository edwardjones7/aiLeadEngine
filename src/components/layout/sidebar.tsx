"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  Zap,
  LayoutDashboard,
  Users,
  Mail,
  MessageSquare,
  UserCog,
  Target,
  FileText,
  Settings,
  BarChart3,
  Activity,
  Rocket,
  ArrowRightLeft,
  Inbox,
  AtSign,
  Magnet,
  PhoneOutgoing,
  ShoppingCart,
  LogOut,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface SidebarUser {
  name: string;
  email: string;
  role: string;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
}

const mainNavItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Pipeline", href: "/admin/pipeline", icon: Rocket },
  { label: "Leads", href: "/leads", icon: Users },
  { label: "Outreach", href: "/outreach", icon: PhoneOutgoing },
  { label: "Sequences", href: "/sequences", icon: Mail },
  { label: "Replies", href: "/replies", icon: MessageSquare },
];

const websiteNavItems: NavItem[] = [
  { label: "Inbox", href: "/inbox", icon: Inbox },
  { label: "Funnel Leads", href: "/funnel", icon: Magnet },
  { label: "Purchases", href: "/purchases", icon: ShoppingCart },
  { label: "Subscribers", href: "/subscribers", icon: AtSign },
  { label: "Web Analytics", href: "/web-analytics", icon: BarChart3 },
];

const adminNavItems: NavItem[] = [
  { label: "Team", href: "/admin/team", icon: UserCog },
  { label: "Sales Reps", href: "/admin/reps", icon: PhoneOutgoing },
  { label: "ICP Config", href: "/admin/icp", icon: Target },
  { label: "Triggers", href: "/admin/triggers", icon: Zap },
  { label: "Frameworks", href: "/admin/frameworks", icon: FileText },
  { label: "Settings", href: "/admin/settings", icon: Settings },
  { label: "Analytics", href: "/admin/analytics", icon: BarChart3 },
  { label: "Jobs", href: "/admin/jobs", icon: Activity },
  { label: "Close CRM", href: "/admin/close", icon: ArrowRightLeft },
];

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

interface SidebarProps {
  user: SidebarUser;
}

export function Sidebar({ user }: SidebarProps) {
  const pathname = usePathname();

  const isActive = (href: string) => {
    if (href === "/dashboard") {
      return pathname === "/dashboard" || pathname === "/";
    }
    return pathname.startsWith(href);
  };

  return (
    <TooltipProvider delayDuration={0}>
      <aside className="fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-gray-200 bg-surface">
        {/* Logo */}
        <div className="flex h-16 items-center gap-2 px-6">
          <Image
            src="/wordmark-white.png"
            alt="Elenos"
            width={96}
            height={24}
            className="h-5 w-auto"
            priority
          />
        </div>

        {/* Navigation */}
        <ScrollArea className="flex-1 px-3">
          <nav className="space-y-1 py-4">
            {mainNavItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Tooltip key={item.href}>
                  <TooltipTrigger asChild>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-gray-100 text-blue-600"
                          : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                      )}
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="md:hidden">
                    {item.label}
                  </TooltipContent>
                </Tooltip>
              );
            })}

            {/* Website Section */}
            {user.role === "ADMIN" && (
              <>
                <Separator className="my-4" />
                <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-gray-400">
                  Website
                </p>
                {websiteNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <Tooltip key={item.href}>
                      <TooltipTrigger asChild>
                        <Link
                          href={item.href}
                          className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                            active
                              ? "bg-gray-100 text-blue-600"
                              : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                          )}
                        >
                          <Icon className="h-5 w-5 shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="md:hidden">
                        {item.label}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </>
            )}

            {/* Admin Section */}
            {user.role === "ADMIN" && (
              <>
                <Separator className="my-4" />
                <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-gray-400">
                  Admin
                </p>
                {adminNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <Tooltip key={item.href}>
                      <TooltipTrigger asChild>
                        <Link
                          href={item.href}
                          className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                            active
                              ? "bg-gray-100 text-blue-600"
                              : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                          )}
                        >
                          <Icon className="h-5 w-5 shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="md:hidden">
                        {item.label}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </>
            )}
          </nav>
        </ScrollArea>

        {/* User Info */}
        <div className="border-t border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <Avatar className="h-9 w-9">
              <AvatarFallback className="bg-blue-100 text-sm font-medium text-blue-600">
                {getInitials(user.name)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 truncate">
              <p className="truncate text-sm font-medium text-gray-900">
                {user.name}
              </p>
              <Badge
                variant="secondary"
                className="mt-0.5 text-[10px] font-medium"
              >
                {user.role}
              </Badge>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="h-8 w-8 shrink-0 text-gray-400 hover:text-gray-600"
            >
              <LogOut className="h-4 w-4" />
              <span className="sr-only">Sign out</span>
            </Button>
          </div>
        </div>
      </aside>
    </TooltipProvider>
  );
}
