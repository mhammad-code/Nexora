import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  canAccessProject,
  getWorkspaceRole,
  isProjectMember,
} from "@/lib/permissions";
import {
  MAX_ATTACHMENTS_PER_TASK,
  MAX_ATTACHMENT_SIZE_BYTES,
  sanitizeAttachmentFilename,
} from "@/lib/attachments";
import {
  deleteAttachmentFile,
  generateAttachmentStorageKey,
  saveAttachmentFile,
  validateAttachmentBuffer,
} from "@/lib/storage";

type RouteContext = {
  params: Promise<{ taskId: string }>;
};

// ============================================
// GET: List attachments for an active task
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

    const { taskId } = await params;

    if (!taskId?.trim()) {
      return NextResponse.json(
        { message: "Task ID is required." },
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
        { message: "You are not allowed to view these attachments." },
        { status: 403 }
      );
    }

    const attachments = await prisma.attachment.findMany({
      where: { taskId: task.id },
      select: {
        id: true,
        taskId: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
        uploadedById: true,
        uploadedBy: {
          select: {
            id: true,
            name: true,
            image: true,
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });

    const isAdmin = role === "OWNER" || role === "ADMIN";
    const attachmentsWithPermissions = attachments.map((attachment) => ({
      id: attachment.id,
      taskId: attachment.taskId,
      originalName: attachment.originalName,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      createdAt: attachment.createdAt,
      uploadedBy: attachment.uploadedBy,
      canDelete:
        attachment.uploadedById === session.user.id || isAdmin,
    }));

    return NextResponse.json(
      {
        message: "Attachments retrieved successfully.",
        attachments: attachmentsWithPermissions,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Attachment retrieval error:", error);

    return NextResponse.json(
      { message: "Something went wrong while retrieving attachments." },
      { status: 500 }
    );
  }
}

// ============================================
// POST: Upload a secure attachment to a task
// ============================================

export async function POST(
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

    const { taskId } = await params;

    if (!taskId?.trim()) {
      return NextResponse.json(
        { message: "Task ID is required." },
        { status: 400 }
      );
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_ATTACHMENT_SIZE_BYTES + 1024 * 1024
      ) {
        return NextResponse.json(
          { message: "File exceeds the 10 MB maximum size limit." },
          { status: 413 }
        );
      }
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
        { message: "You are not allowed to upload attachments to this task." },
        { status: 403 }
      );
    }

    const existingCount = await prisma.attachment.count({
      where: { taskId: task.id },
    });

    if (existingCount >= MAX_ATTACHMENTS_PER_TASK) {
      return NextResponse.json(
        {
          message: `A task cannot have more than ${MAX_ATTACHMENTS_PER_TASK} attachments.`,
        },
        { status: 400 }
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { message: "Invalid multipart form data." },
        { status: 400 }
      );
    }

    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { message: "A file is required." },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { message: "Uploaded file is empty." },
        { status: 400 }
      );
    }

    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      return NextResponse.json(
        { message: "File exceeds the 10 MB maximum size limit." },
        { status: 413 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = validateAttachmentBuffer(file.name, buffer, file.type);

    if (!validation.ok) {
      return NextResponse.json(
        { message: validation.message },
        { status: 400 }
      );
    }

    const originalName = sanitizeAttachmentFilename(file.name);
    const storageKey = generateAttachmentStorageKey(
      task.id,
      validation.extension
    );

    await saveAttachmentFile(storageKey, buffer);

    try {
      const attachment = await prisma.attachment.create({
        data: {
          taskId: task.id,
          uploadedById: session.user.id,
          originalName,
          storageKey,
          mimeType: validation.verifiedMimeType,
          sizeBytes: buffer.byteLength,
        },
        select: {
          id: true,
          taskId: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          createdAt: true,
          uploadedBy: {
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
          message: "Attachment uploaded successfully.",
          attachment: {
            ...attachment,
            canDelete: true,
          },
        },
        { status: 201 }
      );
    } catch (dbError) {
      await deleteAttachmentFile(storageKey).catch((cleanupError) => {
        console.error("Failed to clean up orphan attachment file:", cleanupError);
      });
      throw dbError;
    }
  } catch (error) {
    console.error("Attachment upload error:", error);

    return NextResponse.json(
      { message: "Something went wrong while uploading the attachment." },
      { status: 500 }
    );
  }
}
