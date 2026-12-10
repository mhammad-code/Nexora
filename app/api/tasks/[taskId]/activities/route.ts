
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getWorkspaceRole,
  isProjectMember,
  canAccessProject,
} from "@/lib/permissions";

type RouteContext = {
  params: Promise<{ taskId: string }>;
};

// GET: Retrieve activity history for a task
export async function GET(
  _request: Request,
  { params }: RouteContext
) {
  try {
    // 1. Authenticate user
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json(
        { message: "Unauthorized." },
        { status: 401 }
      );
    }

    // 2. Get task ID
    const { taskId } = await params;

    if (!taskId?.trim()) {
      return NextResponse.json(
        { message: "Task ID is required." },
        { status: 400 }
      );
    }

    // 3. Find active task
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        archivedAt: true,
        project: {
          select: {
            id: true,
            workspaceId: true,
          },
        },
      },
    });

    if (!task || task.archivedAt !== null) {
      return NextResponse.json(
        { message: "Active task not found." },
        { status: 404 }
      );
    }

    // 4. Check project permissions
    const role = await getWorkspaceRole(
      session.user.id,
      task.project.workspaceId
    );

    const isMember = await isProjectMember(
      session.user.id,
      task.project.id
    );

    if (!canAccessProject(role, isMember)) {
      return NextResponse.json(
        { message: "You are not allowed to view this activity." },
        { status: 403 }
      );
    }

    // 5. Retrieve activity history
    const activities = await prisma.taskActivity.findMany({
      where: {
        taskId: task.id,
      },
      include: {
        actor: {
          select: {
            id: true,
            name: true,
            image: true,
          },
        },
      },
      orderBy: [
        { createdAt: "desc" },
        { id: "desc" },
      ],
    });

    // 6. Return activities
    return NextResponse.json(
      {
        message: "Activity history retrieved successfully.",
        activities,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Activity retrieval error:", error);

    return NextResponse.json(
      {
        message: "Something went wrong while retrieving activity history.",
      },
      { status: 500 }
    );
  }
}
