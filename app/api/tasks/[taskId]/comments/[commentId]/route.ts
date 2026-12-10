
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
  params: Promise<{
    taskId: string;
    commentId: string;
  }>;
};

async function checkCommentPermission(
  taskId: string,
  commentId: string,
  userId: string
) {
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
    return {
      error: NextResponse.json(
        { message: "Active task not found." },
        { status: 404 }
      ),
    };
  }

  const role = await getWorkspaceRole(
    userId,
    task.project.workspaceId
  );

  const isMember = await isProjectMember(
    userId,
    task.project.id
  );

  if (!canAccessProject(role, isMember)) {
    return {
      error: NextResponse.json(
        { message: "You are not allowed to manage these comments." },
        { status: 403 }
      ),
    };
  }

  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      content: true,
      authorId: true,
      taskId: true,
    },
  });

  if (!comment || comment.taskId !== taskId) {
    return {
      error: NextResponse.json(
        { message: "Comment not found." },
        { status: 404 }
      ),
    };
  }

  const isAuthor = comment.authorId === userId;
  const isAdmin = role === "OWNER" || role === "ADMIN";

  if (!isAuthor && !isAdmin) {
    return {
      error: NextResponse.json(
        { message: "You do not have permission to manage this comment." },
        { status: 403 }
      ),
    };
  }

  return { comment };
}

// ============================================
// PATCH: Edit a comment
// ============================================

export async function PATCH(
  request: Request,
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

    const { taskId, commentId } = await params;

    if (!taskId?.trim() || !commentId?.trim()) {
      return NextResponse.json(
        { message: "Task ID and comment ID are required." },
        { status: 400 }
      );
    }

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

    const permission = await checkCommentPermission(
      taskId,
      commentId,
      session.user.id
    );

    if (permission.error) {
      return permission.error;
    }

    const updatedComment = await prisma.comment.update({
      where: { id: commentId },
      data: {
        content: normalizedContent,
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

    return NextResponse.json(
      {
        message: "Comment updated successfully.",
        comment: updatedComment,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Comment update error:", error);

    return NextResponse.json(
      { message: "Something went wrong while updating the comment." },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE: Delete a comment
// ============================================

export async function DELETE(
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

    const { taskId, commentId } = await params;

    if (!taskId?.trim() || !commentId?.trim()) {
      return NextResponse.json(
        { message: "Task ID and comment ID are required." },
        { status: 400 }
      );
    }

    const permission = await checkCommentPermission(
      taskId,
      commentId,
      session.user.id
    );

    if (permission.error) {
      return permission.error;
    }

    await prisma.comment.delete({
      where: { id: commentId },
    });

    return NextResponse.json(
      { message: "Comment deleted successfully." },
      { status: 200 }
    );
  } catch (error) {
    console.error("Comment deletion error:", error);

    return NextResponse.json(
      { message: "Something went wrong while deleting the comment." },
      { status: 500 }
    );
  }
}
