import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token");

    if (!token) {
      return NextResponse.json(
        { valid: false, error: "Token is required" },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { inviteToken: token },
      select: {
        id: true,
        email: true,
        status: true,
        inviteExpires: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { valid: false, error: "Invalid invite token" },
        { status: 404 }
      );
    }

    if (user.status !== "INVITED") {
      return NextResponse.json(
        { valid: false, error: "This invitation has already been used" },
        { status: 400 }
      );
    }

    if (user.inviteExpires && user.inviteExpires < new Date()) {
      return NextResponse.json(
        { valid: false, error: "This invitation has expired" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      email: user.email,
    });
  } catch (error) {
    console.error("Error validating invite:", error);
    return NextResponse.json(
      { valid: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
