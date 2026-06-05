import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isMaskedApiKeyValue } from "@/lib/services/close-key";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const settings = await prisma.systemSetting.findMany();

    // Convert to key-value object.
    // Return raw values for admins so saving settings doesn't overwrite
    // existing secrets with masked placeholders.
    const settingsMap: Record<string, string> = {};
    for (const setting of settings) {
      settingsMap[setting.key] = setting.value;
    }

    return NextResponse.json(settingsMap);
  } catch (error) {
    console.error("Error fetching settings:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();

    if (typeof body !== "object" || body === null) {
      return NextResponse.json(
        { error: "Request body must be a key-value object" },
        { status: 400 }
      );
    }

    const entries = Object.entries(body) as [string, unknown][];
    const updatableEntries = entries.filter(([key, value]) => {
      const normalized = String(value ?? "").trim();
      if (!/apikey$/i.test(key)) return true;
      return !isMaskedApiKeyValue(normalized);
    });

    // Upsert all settings
    await Promise.all(
      updatableEntries.map(([key, value]) =>
        prisma.systemSetting.upsert({
          where: { key },
          update: { value: String(value ?? "") },
          create: { key, value: String(value ?? "") },
        })
      )
    );

    return NextResponse.json({
      success: true,
      updated: updatableEntries.length,
      ignoredMaskedApiKeys: entries.length - updatableEntries.length,
    });
  } catch (error) {
    console.error("Error updating settings:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
