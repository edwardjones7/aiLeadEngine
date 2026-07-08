import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { serializeProspect } from "@/lib/prospects";
import { OutreachTableClient } from "@/components/outreach/outreach-table-client";

export const dynamic = "force-dynamic";

export default async function OutreachPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const [prospects, reps] = await Promise.all([
    prisma.prospect.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.salesRep.findMany({
      select: { id: true, name: true, status: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Outreach</h1>
        <p className="mt-1 text-sm text-gray-500">
          Manual outreach tracker — {prospects.length} prospect{prospects.length !== 1 ? "s" : ""}
        </p>
      </div>

      <OutreachTableClient
        prospects={prospects.map(serializeProspect)}
        reps={reps}
        isAdmin={session.user.role === "ADMIN"}
      />
    </div>
  );
}
