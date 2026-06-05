import { NextResponse } from "next/server";
import crypto from "crypto";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { inviteSchema } from "@/lib/validations";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const parsed = inviteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { email, role } = parsed.data;

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "A user with this email already exists" },
        { status: 409 }
      );
    }

    const inviteToken = crypto.randomUUID();
    const inviteExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const user = await prisma.user.create({
      data: {
        email,
        name: "",
        passwordHash: "",
        role,
        status: "INVITED",
        inviteToken,
        inviteExpires,
        invitedById: session.user.id,
      },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        userId: session.user.id,
        type: "USER_INVITED",
        title: `Invited ${email}`,
        description: `Invited ${email} as ${role}`,
        metadata: JSON.stringify({ invitedUserId: user.id, email, role }),
      },
    });

    const baseUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3001";
    const inviteUrl = `${baseUrl}/invite?token=${inviteToken}`;

    return NextResponse.json({
      id: user.id,
      email: user.email,
      role: user.role,
      inviteUrl,
      inviteExpires,
    });
  } catch (error) {
    console.error("Error creating invite:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
