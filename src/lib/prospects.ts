import type { Prospect } from "@prisma/client";
import type { ProspectCreateInput, ProspectUpdateInput } from "@/lib/validations";

/** Wire shape for a prospect row — dates flattened to "YYYY-MM-DD" strings. */
export type SerializedProspect = Omit<
  Prospect,
  "firstTouch" | "lastTouch" | "nextStepDate" | "createdAt" | "updatedAt"
> & {
  firstTouch: string | null;
  lastTouch: string | null;
  nextStepDate: string | null;
};

const DATE_FIELDS = ["firstTouch", "lastTouch", "nextStepDate"] as const;

export function serializeProspect(p: Prospect): SerializedProspect {
  const { createdAt, updatedAt, ...rest } = p;
  void createdAt;
  void updatedAt;
  return {
    ...rest,
    firstTouch: p.firstTouch ? p.firstTouch.toISOString().slice(0, 10) : null,
    lastTouch: p.lastTouch ? p.lastTouch.toISOString().slice(0, 10) : null,
    nextStepDate: p.nextStepDate ? p.nextStepDate.toISOString().slice(0, 10) : null,
  };
}

/** Convert validated input's "YYYY-MM-DD" date strings to UTC-midnight Dates
 *  for Prisma. Leaves other fields untouched. */
export function toPrismaProspectData(
  input: ProspectCreateInput | ProspectUpdateInput
): Record<string, unknown> {
  const data: Record<string, unknown> = { ...input };
  for (const field of DATE_FIELDS) {
    if (field in data && typeof data[field] === "string") {
      data[field] = new Date(`${data[field]}T00:00:00.000Z`);
    }
  }
  return data;
}
