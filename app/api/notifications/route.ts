import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// ============================================
// GET: Retrieve signed-in user's notifications
// ============================================

export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json(
        { message: "Unauthorized." },
        { status: 401 }
      );
    }

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: {
          recipientId: session.user.id,
        },
        include: {
          task: {
            select: {
              id: true,
              key: true,
              title: true,
              archivedAt: true,
              projectId: true,
              project: {
                select: {
                  id: true,
                  name: true,
                  key: true,
                },
              },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      }),
      prisma.notification.count({
        where: {
          recipientId: session.user.id,
          isRead: false,
        },
      }),
    ]);

    return NextResponse.json(
      {
        message: "Notifications retrieved successfully.",
        notifications,
        unreadCount,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Notification retrieval error:", error);

    return NextResponse.json(
      {
        message: "Something went wrong while retrieving notifications.",
      },
      { status: 500 }
    );
  }
}

// ============================================
// PATCH: Mark all notifications as read
// ============================================

export async function PATCH() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json(
        { message: "Unauthorized." },
        { status: 401 }
      );
    }

    const result = await prisma.notification.updateMany({
      where: {
        recipientId: session.user.id,
        isRead: false,
      },
      data: {
        isRead: true,
      },
    });

    return NextResponse.json(
      {
        message: "All notifications marked as read.",
        updatedCount: result.count,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Mark all notifications read error:", error);

    return NextResponse.json(
      {
        message:
          "Something went wrong while updating notifications.",
      },
      { status: 500 }
    );
  }
}
