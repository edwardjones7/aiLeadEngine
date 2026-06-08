import type { NextAuthConfig } from "next-auth";

export const authConfig: NextAuthConfig = {
  // Trust the deploying host (Vercel proxy + custom domain). Without this,
  // NextAuth v5 rejects the request host in production and the middleware
  // throws (MIDDLEWARE_INVOCATION_FAILED).
  trustHost: true,
  // Resolve the secret regardless of which env var name is set.
  secret: process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  pages: {
    signIn: "/login",
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.userId = user.id as string;
        token.role = (user as { role?: string }).role || "MEMBER";
      }
      return token;
    },
    async session({ session, token }) {
      if (token) {
        session.user.id = token.userId as string;
        session.user.role = token.role as string;
      }
      return session;
    },
    async authorized({ auth }) {
      return !!auth?.user;
    },
  },
  providers: [], // Added in auth.ts with DB-dependent credentials provider
};
