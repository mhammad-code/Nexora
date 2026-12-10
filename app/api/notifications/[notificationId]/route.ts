import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type RouteContext = {
  params: Promise<{ notificationId: string }>;
};

// ============================================
// PATCH: Mark one notification as read
// ============================================

export async function PATCH(
  _request: Request,
  { params }: RouteContext
) {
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

    const { notificationId } = await params;

    if (!notificationId?.trim()) {
      return NextResponse.json(
        { message: "Notification ID is required." },
        { status: 400 }
      );
    }

    const existingNotification = await prisma.notification.findUnique({
      where: { id: notificationId },
      select: {
        id: true,
        recipientId: true,
        isRead: true,
      },
    });

    if (!existingNotification) {
      return NextResponse.json(
        { message: "Notification not found." },
        { status: 404 }
      );
    }

    if (existingNotification.recipientId !== session.user.id) {
      return NextResponse.json(
        {
          message:
            "You are not allowed to update this notification.",
        },
        { status: 403 }
      );
    }

    const updatedNotification = existingNotification.isRead
      ? existingNotification
      : await prisma.notification.update({
          where: { id: existingNotification.id },
          data: { isRead: true },
          select: {
            id: true,
            recipientId: true,
            isRead: true,
          },
        });

    return NextResponse.json(
      {
        message: "Notification marked as read.",
        notification: updatedNotification,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Notification update error:", error);

    return NextResponse.json(
      {
        message: "Something went wrong while updating the notification.",
      },
      { status: 500 }
    );
  }
}
