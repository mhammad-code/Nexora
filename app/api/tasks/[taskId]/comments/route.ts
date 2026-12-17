
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getWorkspaceRole,
  isProjectMember,
  canAccessProject,
} from "@/lib/permissions";
import { NotificationType } from "@/lib/generated/prisma/enums";
import {
  buildTaskNotificationRecipients,
  formatTaskLabel,
} from "@/lib/notifications";
import { extractMentionedUserIds } from "@/lib/mentions";

type RouteContext = {
  params: Promise<{ taskId: string }>;
};

// ============================================
// GET: Retrieve comments for a task
// ============================================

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

    // 2. Get task ID from route parameters
    const { taskId } = await params;

    if (!taskId?.trim()) {
      return NextResponse.json(
        { message: "Task ID is required." },
        { status: 400 }
      );
    }

    // 3. Find active task and its project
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
        { message: "You are not allowed to view these comments." },
        { status: 403 }
      );
    }

    // 5. Retrieve comments
    const comments = await prisma.comment.findMany({
      where: {
        taskId: task.id,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            image: true,
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    // 6. Add edit and delete permissions
    const commentsWithPermissions = comments.map((comment) => {
      const isAuthor = comment.authorId === session.user.id;
      const isAdmin = role === "OWNER" || role === "ADMIN";

      return {
        ...comment,
        canEdit: isAuthor || isAdmin,
        canDelete: isAuthor || isAdmin,
      };
    });

    return NextResponse.json(
      {
        message: "Comments retrieved successfully.",
        comments: commentsWithPermissions,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Comment retrieval error:", error);

    return NextResponse.json(
      { message: "Something went wrong while retrieving comments." },
      { status: 500 }
    );
  }
}

// ============================================
// POST: Create a comment on a task
// ============================================

export async function POST(
  request: Request,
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

    // 3. Read request body
    let body: Record<string, unknown>;

    try {
      const parsed = await request.json();

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        return NextResponse.json(
          { message: "Invalid request body." },
          { status: 400 }
        );
      }

      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { message: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    // 4. Validate comment content
    const { content } = body;

    if (typeof content !== "string" || !content.trim()) {
      return NextResponse.json(
        { message: "Comment content is required." },
        { status: 400 }
      );
    }

    const normalizedContent = content.trim();

    if (normalizedContent.length > 5000) {
      return NextResponse.json(
        { message: "Comment cannot exceed 5000 characters." },
        { status: 400 }
      );
    }

    // 5. Find active task and its project
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        key: true,
        title: true,
        createdById: true,
        assigneeId: true,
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

    // 6. Check project permissions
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
        { message: "You are not allowed to comment on this task." },
        { status: 403 }
      );
    }

    // 7. Determine notification recipients (task creator + assignee, excluding actor)
    const commentRecipients = await buildTaskNotificationRecipients({
      actorId: session.user.id,
      candidateIds: [task.createdById, task.assigneeId],
      projectId: task.project.id,
      workspaceId: task.project.workspaceId,
    });

    // 8. Parse and validate mentioned project members (excluding actor)
    const parsedMentionIds = extractMentionedUserIds(normalizedContent).filter(
      (userId) => userId !== session.user.id
    );

    let mentionRecipients: string[] = [];
    if (parsedMentionIds.length > 0) {
      const validProjectMembers = await prisma.projectMember.findMany({
        where: {
          projectId: task.project.id,
          userId: { in: parsedMentionIds },
        },
        select: {
          userId: true,
        },
      });

      mentionRecipients = await buildTaskNotificationRecipients({
        actorId: session.user.id,
        candidateIds: validProjectMembers.map((member) => member.userId),
        projectId: task.project.id,
        workspaceId: task.project.workspaceId,
      });
    }

    const actorName = session.user.name || "A teammate";
    const taskLabel = formatTaskLabel(task.key, task.title);

    const notifications = [
      ...commentRecipients.map((recipientId) => ({
        recipientId,
        taskId: task.id,
        type: NotificationType.TASK_COMMENT_ADDED,
        message: `${actorName} commented on ${taskLabel}.`,
      })),
      ...mentionRecipients.map((recipientId) => ({
        recipientId,
        taskId: task.id,
        type: NotificationType.TASK_MENTIONED,
        message: `${actorName} mentioned you in a comment on ${taskLabel}.`,
      })),
    ];

    // 9. Create comment and notifications atomically
    const comment = await prisma.$transaction(async (tx) => {
      const createdComment = await tx.comment.create({
        data: {
          content: normalizedContent,
          taskId: task.id,
          authorId: session.user.id,
        },
        include: {
          author: {
            select: {
              id: true,
              name: true,
              image: true,
            },
          },
        },
      });

      if (notifications.length > 0) {
        await tx.notification.createMany({
          data: notifications,
        });
      }

      return createdComment;
    });

    return NextResponse.json(
      {
        message: "Comment created successfully.",
        comment,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Comment creation error:", error);

    return NextResponse.json(
      { message: "Something went wrong while creating the comment." },
      { status: 500 }
    );
  }
}
