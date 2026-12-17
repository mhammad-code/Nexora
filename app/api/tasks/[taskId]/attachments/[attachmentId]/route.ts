import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  canAccessProject,
  getWorkspaceRole,
  isProjectMember,
} from "@/lib/permissions";
import { buildContentDisposition } from "@/lib/attachments";
import { deleteAttachmentFile, readAttachmentFile } from "@/lib/storage";

type RouteContext = {
  params: Promise<{
    taskId: string;
    attachmentId: string;
  }>;
};

// ============================================
// GET: Download an authorized task attachment
// ============================================

export async function GET(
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

    const { taskId, attachmentId } = await params;

    if (!taskId?.trim() || !attachmentId?.trim()) {
      return NextResponse.json(
        { message: "Task ID and attachment ID are required." },
        { status: 400 }
      );
    }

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
        { message: "You are not allowed to download this attachment." },
        { status: 403 }
      );
    }

    const attachment = await prisma.attachment.findUnique({
      where: { id: attachmentId },
      select: {
        id: true,
        taskId: true,
        originalName: true,
        storageKey: true,
        mimeType: true,
      },
    });

    if (!attachment || attachment.taskId !== task.id) {
      return NextResponse.json(
        { message: "Attachment not found." },
        { status: 404 }
      );
    }

    let fileBuffer: Buffer;
    try {
      fileBuffer = await readAttachmentFile(attachment.storageKey);
    } catch (readError) {
      if (
        typeof readError === "object" &&
        readError !== null &&
        "code" in readError &&
        readError.code === "ENOENT"
      ) {
        return NextResponse.json(
          { message: "Attachment file is missing from storage." },
          { status: 404 }
        );
      }
      throw readError;
    }

    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Length": String(fileBuffer.byteLength),
        "Content-Disposition": buildContentDisposition(attachment.originalName),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Attachment download error:", error);

    return NextResponse.json(
      { message: "Something went wrong while downloading the attachment." },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE: Remove an attachment (uploader or admin)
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

    const { taskId, attachmentId } = await params;

    if (!taskId?.trim() || !attachmentId?.trim()) {
      return NextResponse.json(
        { message: "Task ID and attachment ID are required." },
        { status: 400 }
      );
    }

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
        { message: "You are not allowed to manage these attachments." },
        { status: 403 }
      );
    }

    const attachment = await prisma.attachment.findUnique({
      where: { id: attachmentId },
      select: {
        id: true,
        taskId: true,
        uploadedById: true,
        storageKey: true,
      },
    });

    if (!attachment || attachment.taskId !== task.id) {
      return NextResponse.json(
        { message: "Attachment not found." },
        { status: 404 }
      );
    }

    const isUploader = attachment.uploadedById === session.user.id;
    const isAdmin = role === "OWNER" || role === "ADMIN";

    if (!isUploader && !isAdmin) {
      return NextResponse.json(
        { message: "You do not have permission to delete this attachment." },
        { status: 403 }
      );
    }

    await prisma.attachment.delete({
      where: { id: attachment.id },
    });

    await deleteAttachmentFile(attachment.storageKey).catch((cleanupError) => {
      console.error("Failed to remove deleted attachment file:", cleanupError);
    });

    return NextResponse.json(
      { message: "Attachment deleted successfully." },
      { status: 200 }
    );
  } catch (error) {
    console.error("Attachment deletion error:", error);

    return NextResponse.json(
      { message: "Something went wrong while deleting the attachment." },
      { status: 500 }
    );
  }
}
