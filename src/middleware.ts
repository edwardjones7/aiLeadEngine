import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";

export default NextAuth(authConfig).auth;

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)|api/auth|api/cron|api/sequences/deploy-scheduled|api/webhooks|api/portal|api/contact|api/subscribe|api/unsubscribe|api/e|api/lead(?:/|$)|api/booking|api/stripe).*)",
  ],
};
