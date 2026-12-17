
"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SubtaskForm from "@/features/tasks/components/subtask-form";
import {
  ALLOWED_ATTACHMENT_ACCEPT,
  ALLOWED_ATTACHMENT_EXTENSIONS,
  MAX_ATTACHMENT_SIZE_BYTES,
  formatFileSize,
  getFileExtension,
} from "@/lib/attachments";
import {
  formatMentionToken,
  getActiveMentionMatch,
  parseCommentSegments,
  type ActiveMentionMatch,
} from "@/lib/mentions";

type RelatedTask = {
  id: string;
  key: string | null;
  title: string;
  status: string;
  priority: string;
};

type Subtask = RelatedTask & {
  dueDate: string | null;
  createdAt: string;
  assignee: {
    id: string;
    name: string;
    email: string;
  } | null;
};

type Comment = {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  author: {
    id: string;
    name: string;
    image: string | null;
  };
  canEdit: boolean;
  canDelete: boolean;
};

type Activity = {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
  actor: {
    id: string;
    name: string;
    image: string | null;
  };
};

type Attachment = {
  id: string;
  taskId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy: {
    id: string;
    name: string;
    image: string | null;
  };
  canDelete: boolean;
};

type ProjectMember = {
  user: {
    id: string;
    name: string;
    email: string;
  };
};

type Task = {
  id: string;
  key: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
  assigneeId: string | null;
  assignee: {
    id: string;
    name: string;
    email: string;
  } | null;
  createdBy: {
    name: string;
    email: string;
  };
  parent: RelatedTask | null;
  subtasks: Subtask[];
};

const statuses = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"];

const priorities = [
  {
    value: "LOW",
    description: "Minor importance",
    color: "border-slate-300 bg-slate-50 text-slate-700",
  },
  {
    value: "MEDIUM",
    description: "Normal importance",
    color: "border-blue-300 bg-blue-50 text-blue-700",
  },
  {
    value: "HIGH",
    description: "High importance",
    color: "border-orange-300 bg-orange-50 text-orange-700",
  },
  {
    value: "URGENT",
    description: "Needs immediate attention",
    color: "border-red-300 bg-red-50 text-red-700",
  },
];

function formatActivityField(field: string) {
  const labels: Record<string, string> = {
    title: "task title",
    status: "status",
    priority: "priority",
    assigneeId: "assignee",
    dueDate: "due date",
  };

  return labels[field] || field;
}

function formatActivityValue(
  field: string,
  value: string | null,
  members: ProjectMember[]
) {
  if (value === null || value === "") {
    return "None";
  }

  if (field === "status") {
    return value.replaceAll("_", " ");
  }

  if (field === "assigneeId") {
    const member = members.find(
      (item) => item.user.id === value
    );

    return member?.user.name || "Assigned user";
  }

  if (field === "dueDate") {
    const date = new Date(value);

    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString();
  }

  return value;
}

function renderCommentContent(content: string, members: ProjectMember[]) {
  const segments = parseCommentSegments(content);

  if (segments.length === 0) {
    return content;
  }

  return segments.map((segment, index) => {
    if (segment.type === "text") {
      return <Fragment key={`text-${index}`}>{segment.value}</Fragment>;
    }

    const matchedMember = members.find(
      (member) => member.user.id === segment.userId
    );
    const displayName = matchedMember?.user.name || segment.displayName;

    return (
      <span
        key={`mention-${segment.userId}-${index}`}
        className="inline rounded bg-blue-100 px-1 py-0.5 font-medium text-blue-700"
      >
        @{displayName}
      </span>
    );
  });
}

export default function TaskDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; taskId: string }>;
}) {
  const router = useRouter();

  const [task, setTask] = useState<Task | null>(null);
  const [projectId, setProjectId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState("");
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState("");

  const [showArchiveConfirmation, setShowArchiveConfirmation] =
    useState(false);
  const [archiving, setArchiving] = useState(false);

  // Comments state
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentText, setCommentText] = useState("");
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [postingComment, setPostingComment] = useState(false);
  const [commentsError, setCommentsError] = useState("");
  const commentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mentionMatch, setMentionMatch] = useState<ActiveMentionMatch | null>(
    null
  );
  const [activeMentionIndex, setActiveMentionIndex] = useState(0);

  // Edit and delete comment state
  const [editingCommentId, setEditingCommentId] = useState<string | null>(
    null
  );
  const [editingCommentText, setEditingCommentText] = useState("");
  const [updatingComment, setUpdatingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null
  );

  // Activity timeline state
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(true);
  const [activitiesError, setActivitiesError] = useState("");

  // Attachments state
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(true);
  const [attachmentsError, setAttachmentsError] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<
    string | null
  >(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);

  // Load task
  useEffect(() => {
    let cancelled = false;

    async function loadTask() {
      try {
        const route = await params;

        if (cancelled) return;

        setProjectId(route.projectId);

        const response = await fetch(
          `/api/tasks/${encodeURIComponent(route.taskId)}`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load task.");
        }

        if (!cancelled) {
          setTask(data.task);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Something went wrong."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadTask();

    return () => {
      cancelled = true;
    };
  }, [params]);

  // Load project members for the assignee dropdown
  useEffect(() => {
    if (!projectId) return;

    let cancelled = false;

    async function loadMembers() {
      setMembersLoading(true);
      setMembersError("");

      try {
        const response = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/members`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.message || "Unable to load project members."
          );
        }

        if (!cancelled) {
          setMembers(data.members ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setMembersError(
            err instanceof Error
              ? err.message
              : "Unable to load project members."
          );
        }
      } finally {
        if (!cancelled) {
          setMembersLoading(false);
        }
      }
    }

    loadMembers();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Load comments when task is available
  useEffect(() => {
    const currentTaskId = task?.id;
    if (!currentTaskId) return;

    let cancelled = false;

    async function loadComments(id: string) {
      setCommentsLoading(true);
      setCommentsError("");

      try {
        const response = await fetch(
          `/api/tasks/${encodeURIComponent(id)}/comments`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load comments.");
        }

        if (!cancelled) {
          setComments(data.comments ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setCommentsError(
            err instanceof Error
              ? err.message
              : "Unable to load comments."
          );
        }
      } finally {
        if (!cancelled) {
          setCommentsLoading(false);
        }
      }
    }

    loadComments(currentTaskId);

    return () => {
      cancelled = true;
    };
  }, [task?.id]);

  // Load task activity history
  useEffect(() => {
    const currentTaskId = task?.id;
    if (!currentTaskId) return;

    let cancelled = false;

    async function loadActivities(id: string) {
      setActivitiesLoading(true);
      setActivitiesError("");

      try {
        const response = await fetch(
          `/api/tasks/${encodeURIComponent(id)}/activities`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.message || "Unable to load activity history."
          );
        }

        if (!cancelled) {
          setActivities(data.activities ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setActivitiesError(
            err instanceof Error
              ? err.message
              : "Unable to load activity history."
          );
        }
      } finally {
        if (!cancelled) {
          setActivitiesLoading(false);
        }
      }
    }

    loadActivities(currentTaskId);

    return () => {
      cancelled = true;
    };
  }, [task?.id]);

  // Load task attachments
  useEffect(() => {
    const currentTaskId = task?.id;
    if (!currentTaskId) return;

    let cancelled = false;

    async function loadAttachments(id: string) {
      setAttachmentsLoading(true);
      setAttachmentsError("");

      try {
        const response = await fetch(
          `/api/tasks/${encodeURIComponent(id)}/attachments`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load attachments.");
        }

        if (!cancelled) {
          setAttachments(data.attachments ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setAttachmentsError(
            err instanceof Error
              ? err.message
              : "Unable to load attachments."
          );
        }
      } finally {
        if (!cancelled) {
          setAttachmentsLoading(false);
        }
      }
    }

    loadAttachments(currentTaskId);

    return () => {
      cancelled = true;
    };
  }, [task?.id]);

  const filteredMentionMembers = mentionMatch
    ? members.filter((member) => {
        const query = mentionMatch.query.trim().toLowerCase();
        if (!query) return true;
        return (
          member.user.name.toLowerCase().includes(query) ||
          member.user.email.toLowerCase().includes(query)
        );
      })
    : [];

  const showMentionDropdown =
    mentionMatch !== null &&
    (!mentionMatch.query.includes(" ") || filteredMentionMembers.length > 0);

  const safeMentionIndex =
    filteredMentionMembers.length > 0 &&
    activeMentionIndex < filteredMentionMembers.length
      ? activeMentionIndex
      : 0;

  function updateMentionState(value: string, caretIndex: number | null) {
    if (caretIndex === null) {
      setMentionMatch(null);
      return;
    }

    const match = getActiveMentionMatch(value, caretIndex);
    setMentionMatch(match);
    setActiveMentionIndex(0);
  }

  function handleInsertMention(member: ProjectMember) {
    if (!mentionMatch) return;

    const token = `${formatMentionToken(member.user.name, member.user.id)} `;
    const before = commentText.slice(0, mentionMatch.atIndex);
    const after = commentText.slice(mentionMatch.caretIndex);
    const nextText = `${before}${token}${after}`;

    if (nextText.length > 5000) {
      setCommentsError(
        "Adding this mention exceeds the 5000-character comment limit."
      );
      setMentionMatch(null);
      return;
    }

    const nextCaretPosition = before.length + token.length;
    setCommentText(nextText);
    setMentionMatch(null);
    setActiveMentionIndex(0);
    setCommentsError("");

    requestAnimationFrame(() => {
      const textarea = commentTextareaRef.current;
      if (textarea) {
        textarea.focus();
        textarea.setSelectionRange(nextCaretPosition, nextCaretPosition);
      }
    });
  }

  function handleCommentKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!showMentionDropdown) return;

    if (event.key === "Escape") {
      event.preventDefault();
      setMentionMatch(null);
      return;
    }

    if (filteredMentionMembers.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveMentionIndex(
        (current) => (current + 1) % filteredMentionMembers.length
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveMentionIndex(
        (current) =>
          (current - 1 + filteredMentionMembers.length) %
          filteredMentionMembers.length
      );
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const selected =
        filteredMentionMembers[safeMentionIndex] ?? filteredMentionMembers[0];
      if (selected) {
        handleInsertMention(selected);
      }
    }
  }

  function startEditing() {
    if (!task) return;

    setStatus(task.status);
    setPriority(task.priority);
    setAssigneeId(task.assigneeId ?? "");
    setDueDate(task.dueDate ? task.dueDate.slice(0, 10) : "");
    setError("");
    setSuccess("");
    setIsEditing(true);
  }

  function cancelEditing() {
    if (saving) return;

    setIsEditing(false);
    setError("");
  }

  // Update task
  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!task || saving) return;

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const { taskId } = await params;

      const initialDueDate = task.dueDate ? task.dueDate.slice(0, 10) : "";
      const dueDatePayload =
        dueDate === initialDueDate ? task.dueDate : dueDate || null;

      const response = await fetch(
        `/api/tasks/${encodeURIComponent(taskId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status,
            priority,
            assigneeId: assigneeId || null,
            dueDate: dueDatePayload,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to update task.");
      }

      const selectedMember = members.find(
        (member) => member.user.id === assigneeId
      );

      setTask((current) =>
        current
          ? {
              ...current,
              status,
              priority,
              dueDate:
                data.task && "dueDate" in data.task
                  ? (data.task.dueDate ?? null)
                  : dueDatePayload,
              assigneeId: assigneeId || null,
              assignee: selectedMember
                ? selectedMember.user
                : null,
            }
          : current
      );

      // Refresh activity history after a successful task update
      const activityResponse = await fetch(
        `/api/tasks/${encodeURIComponent(taskId)}/activities`
      );

      const activityData = await activityResponse.json();

      if (activityResponse.ok) {
        setActivities(activityData.activities ?? []);
      }

      setIsEditing(false);
      setSuccess("Your task has been updated successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setSaving(false);
    }
  }

  // Post a new comment
  async function handlePostComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!task || !commentText.trim() || postingComment) return;

    setPostingComment(true);
    setCommentsError("");

    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/comments`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            content: commentText.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to post comment.");
      }

      if (!data.comment) {
        throw new Error("The server did not return the created comment.");
      }

      const newComment: Comment = {
        ...data.comment,
        canEdit: true,
        canDelete: true,
      };

      setComments((current) => [...current, newComment]);
      setCommentText("");
      setMentionMatch(null);
      setActiveMentionIndex(0);
    } catch (err) {
      setCommentsError(
        err instanceof Error ? err.message : "Unable to post comment."
      );
    } finally {
      setPostingComment(false);
    }
  }

  // Start editing a comment
  function handleEditComment(comment: Comment) {
    if (!comment.canEdit) return;

    setEditingCommentId(comment.id);
    setEditingCommentText(comment.content);
    setCommentsError("");
  }

  // Cancel comment editing
  function cancelCommentEditing() {
    if (updatingComment) return;

    setEditingCommentId(null);
    setEditingCommentText("");
  }

  // Update an existing comment
  async function handleUpdateComment(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !task ||
      !editingCommentId ||
      !editingCommentText.trim() ||
      updatingComment
    ) {
      return;
    }

    setUpdatingComment(true);
    setCommentsError("");

    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/comments/${encodeURIComponent(editingCommentId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            content: editingCommentText.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to update comment.");
      }

      if (!data.comment) {
        throw new Error("The server did not return the updated comment.");
      }

      setComments((current) =>
        current.map((comment) =>
          comment.id === editingCommentId
            ? {
                ...data.comment,
                canEdit: comment.canEdit,
                canDelete: comment.canDelete,
              }
            : comment
        )
      );

      setEditingCommentId(null);
      setEditingCommentText("");
    } catch (err) {
      setCommentsError(
        err instanceof Error ? err.message : "Unable to update comment."
      );
    } finally {
      setUpdatingComment(false);
    }
  }

  // Delete an existing comment
  async function handleDeleteComment(commentId: string) {
    if (!task || deletingCommentId) return;

    const confirmed = window.confirm(
      "Are you sure you want to delete this comment? This action cannot be undone."
    );

    if (!confirmed) return;

    setDeletingCommentId(commentId);
    setCommentsError("");

    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to delete comment.");
      }

      setComments((current) =>
        current.filter((comment) => comment.id !== commentId)
      );

      if (editingCommentId === commentId) {
        setEditingCommentId(null);
        setEditingCommentText("");
      }
    } catch (err) {
      setCommentsError(
        err instanceof Error ? err.message : "Unable to delete comment."
      );
    } finally {
      setDeletingCommentId(null);
    }
  }

  function handleAttachmentFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setAttachmentsError("");

    if (!file) {
      setSelectedFile(null);
      return;
    }

    const extension = getFileExtension(file.name);
    if (!ALLOWED_ATTACHMENT_EXTENSIONS.includes(extension)) {
      setAttachmentsError(
        "Unsupported file type. Allowed: PNG, JPG, WEBP, PDF, TXT, CSV, DOCX, XLSX."
      );
      setSelectedFile(null);
      event.target.value = "";
      return;
    }

    if (file.size === 0) {
      setAttachmentsError("Selected file is empty.");
      setSelectedFile(null);
      event.target.value = "";
      return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setAttachmentsError("File exceeds the 10 MB maximum size limit.");
      setSelectedFile(null);
      event.target.value = "";
      return;
    }

    setSelectedFile(file);
  }

  async function handleUploadAttachment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!task || !selectedFile || uploadingAttachment) return;

    setUploadingAttachment(true);
    setAttachmentsError("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/attachments`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to upload attachment.");
      }

      if (!data.attachment) {
        throw new Error("The server did not return the uploaded attachment.");
      }

      setAttachments((current) => [data.attachment, ...current]);
      setSelectedFile(null);

      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = "";
      }
    } catch (err) {
      setAttachmentsError(
        err instanceof Error ? err.message : "Unable to upload attachment."
      );
    } finally {
      setUploadingAttachment(false);
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    if (!task || deletingAttachmentId) return;

    const confirmed = window.confirm(
      "Are you sure you want to delete this attachment? This action cannot be undone."
    );

    if (!confirmed) return;

    setDeletingAttachmentId(attachmentId);
    setAttachmentsError("");

    try {
      const response = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/attachments/${encodeURIComponent(attachmentId)}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to delete attachment.");
      }

      setAttachments((current) =>
        current.filter((item) => item.id !== attachmentId)
      );
    } catch (err) {
      setAttachmentsError(
        err instanceof Error ? err.message : "Unable to delete attachment."
      );
    } finally {
      setDeletingAttachmentId(null);
    }
  }

  // Archive task
  async function handleArchive() {
    if (!task || archiving) return;

    setArchiving(true);
    setError("");

    try {
      const { taskId } = await params;

      const response = await fetch(
        `/api/tasks/${encodeURIComponent(taskId)}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to archive task.");
      }

      router.push(
        `/projects/${encodeURIComponent(projectId)}/tasks/list`
      );
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
      setArchiving(false);
      setShowArchiveConfirmation(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <p className="text-slate-500">Loading task...</p>
      </main>
    );
  }

  if (error && !task) {
    return <p className="p-6 text-red-600">{error}</p>;
  }

  if (!task) {
    return <p className="p-6">Task not found.</p>;
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-blue-600">
              Nexora / Task Management
            </p>

            {task.key && (
              <p className="mt-2 text-sm font-semibold text-slate-500">
                {task.key}
              </p>
            )}

            <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
              {task.title}
            </h1>

            <p className="mt-2 text-sm text-slate-500">
              View and manage your task details.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={startEditing}
              className="rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              Edit Task
            </button>

            <button
              type="button"
              onClick={() => {
                setError("");
                setShowArchiveConfirmation(true);
              }}
              disabled={archiving}
              className="rounded-lg border border-red-200 bg-white px-5 py-3 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
            >
              Archive Task
            </button>
          </div>
        </div>

        {/* Success Message */}
        {success && (
          <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">
            {success}
          </div>
        )}

        {/* Error Message */}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Task Overview */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-5">
            <h2 className="font-semibold text-slate-900">
              Task Overview
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              General information about this task.
            </p>
          </div>

          <div className="space-y-7 p-6">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">
                Description
              </h3>

              <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600">
                {task.description || "No description provided."}
              </p>
            </div>

            <div className="grid gap-6 border-t border-slate-100 pt-6 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Status
                </p>
                <p className="mt-2 inline-flex rounded-full bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-700">
                  {task.status.replaceAll("_", " ")}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Priority
                </p>
                <p className="mt-2 inline-flex rounded-full bg-orange-50 px-3 py-1.5 text-sm font-semibold text-orange-700">
                  {task.priority}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Assignee
                </p>
                <p className="mt-2 text-sm font-medium text-slate-800">
                  {task.assignee?.name || "Unassigned"}
                </p>

                {task.assignee?.email && (
                  <p className="mt-1 text-xs text-slate-500">
                    {task.assignee.email}
                  </p>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Created By
                </p>
                <p className="mt-2 text-sm font-medium text-slate-800">
                  {task.createdBy.name}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {task.createdBy.email}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Due Date
                </p>
                <p className="mt-2 text-sm font-medium text-slate-800">
                  {task.dueDate
                    ? new Date(task.dueDate).toLocaleDateString()
                    : "No due date"}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Parent Task */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-semibold text-slate-900">
            Parent Task
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            The task this subtask belongs to.
          </p>

          {task.parent ? (
            <Link
              href={`/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(task.parent.id)}`}
              className="mt-4 block rounded-xl border border-slate-200 p-4 transition hover:border-blue-300 hover:bg-blue-50"
            >
              <p className="text-xs font-semibold text-blue-600">
                {task.parent.key || "Parent Task"}
              </p>

              <p className="mt-2 font-semibold text-slate-900">
                {task.parent.title}
              </p>

              <p className="mt-2 text-xs text-slate-500">
                {task.parent.status.replaceAll("_", " ")} ·{" "}
                {task.parent.priority}
              </p>
            </Link>
          ) : (
            <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
              This task does not have a parent task.
            </p>
          )}
        </section>

        {/* Subtasks */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">
                Subtasks
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Smaller tasks associated with this task.
              </p>
            </div>

            <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-700">
              {task.subtasks.length}
            </span>
          </div>

          <SubtaskForm
            projectId={projectId}
            parentId={task.id}
          />

          {task.subtasks.length > 0 ? (
            <div className="mt-5 divide-y divide-slate-100">
              {task.subtasks.map((subtask) => (
                <Link
                  key={subtask.id}
                  href={`/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(subtask.id)}`}
                  className="block rounded-lg px-3 py-4 transition hover:bg-slate-50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-blue-600">
                        {subtask.key || "Subtask"}
                      </p>

                      <p className="mt-1 font-medium text-slate-900">
                        {subtask.title}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        Assignee: {subtask.assignee?.name || "Unassigned"}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-xs font-semibold text-slate-600">
                        {subtask.status.replaceAll("_", " ")}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        {subtask.priority}
                      </p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
              No subtasks have been created yet.
            </p>
          )}
        </section>

        {/* Attachments */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">
                Attachments
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Upload and share files securely with project members.
              </p>
            </div>

            <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-700">
              {attachments.length}
            </span>
          </div>

          <form
            onSubmit={handleUploadAttachment}
            className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="task-attachment-input"
                  className="block text-sm font-semibold text-slate-700"
                >
                  Add attachment
                </label>

                <input
                  ref={attachmentInputRef}
                  id="task-attachment-input"
                  type="file"
                  accept={ALLOWED_ATTACHMENT_ACCEPT}
                  onChange={handleAttachmentFileChange}
                  disabled={uploadingAttachment}
                  className="mt-2 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100 disabled:opacity-50"
                />

                <p className="mt-2 text-xs text-slate-400">
                  Max 10 MB · Allowed: PNG, JPG, WEBP, PDF, TXT, CSV, DOCX, XLSX
                  {selectedFile
                    ? ` · Selected: ${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                    : ""}
                </p>
              </div>

              <button
                type="submit"
                disabled={!selectedFile || uploadingAttachment}
                className="shrink-0 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploadingAttachment ? "Uploading..." : "Upload File"}
              </button>
            </div>
          </form>

          {attachmentsError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {attachmentsError}
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-5">
            {attachmentsLoading ? (
              <p className="py-5 text-center text-sm text-slate-500">
                Loading attachments...
              </p>
            ) : attachments.length > 0 ? (
              <div className="space-y-3">
                {attachments.map((attachment) => (
                  <div
                    key={attachment.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {attachment.originalName}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        {formatFileSize(attachment.sizeBytes)} · Uploaded by{" "}
                        {attachment.uploadedBy.name} ·{" "}
                        {new Date(attachment.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <a
                        href={`/api/tasks/${encodeURIComponent(task.id)}/attachments/${encodeURIComponent(attachment.id)}`}
                        download={attachment.originalName}
                        className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-600 transition hover:bg-blue-50"
                      >
                        Download
                      </a>

                      {attachment.canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteAttachment(attachment.id)}
                          disabled={deletingAttachmentId !== null}
                          className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                        >
                          {deletingAttachmentId === attachment.id
                            ? "Deleting..."
                            : "Delete"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 p-6 text-center">
                <p className="font-medium text-slate-700">
                  No attachments yet
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Upload files relevant to this task above.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Activity Timeline */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">
                Activity Timeline
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Track changes made to this task.
              </p>
            </div>

            <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-700">
              {activities.length}
            </span>
          </div>

          {activitiesError && (
            <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {activitiesError}
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-5">
            {activitiesLoading ? (
              <p className="py-5 text-center text-sm text-slate-500">
                Loading activity history...
              </p>
            ) : activities.length > 0 ? (
              <div className="relative space-y-5">
                {activities.map((activity) => (
                  <article
                    key={activity.id}
                    className="relative flex gap-3"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">
                      {activity.actor.name?.charAt(0).toUpperCase() || "U"}
                    </div>

                    <div className="min-w-0 flex-1 rounded-xl bg-slate-50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {activity.actor.name}
                        </p>

                        <time
                          dateTime={activity.createdAt}
                          className="text-xs text-slate-400"
                        >
                          {new Date(activity.createdAt).toLocaleString()}
                        </time>
                      </div>

                      <p className="mt-2 text-sm text-slate-600">
                        Changed the{" "}
                        <span className="font-semibold text-slate-800">
                          {formatActivityField(activity.field)}
                        </span>
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                        <span className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-600">
                          {formatActivityValue(
                            activity.field,
                            activity.oldValue,
                            members
                          )}
                        </span>

                        <span className="font-semibold text-slate-400">
                          →
                        </span>

                        <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-medium text-blue-700">
                          {formatActivityValue(
                            activity.field,
                            activity.newValue,
                            members
                          )}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 p-6 text-center">
                <p className="font-medium text-slate-700">
                  No activity yet
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Changes made to this task will appear here.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Comments */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">
                Comments
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Discuss updates and share information about this task.
              </p>
            </div>

            <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-700">
              {comments.length}
            </span>
          </div>

          {/* Comment Form */}
          <form onSubmit={handlePostComment} className="mt-6">
            <label
              htmlFor="comment"
              className="mb-2 block text-sm font-semibold text-slate-700"
            >
              Write a comment
            </label>

            <div className="relative">
              <textarea
                ref={commentTextareaRef}
                id="comment"
                value={commentText}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setCommentText(nextValue);
                  updateMentionState(nextValue, event.target.selectionStart);
                }}
                onClick={(event) =>
                  updateMentionState(
                    event.currentTarget.value,
                    event.currentTarget.selectionStart
                  )
                }
                onKeyDown={handleCommentKeyDown}
                onKeyUp={(event) => {
                  if (
                    event.key === "ArrowLeft" ||
                    event.key === "ArrowRight" ||
                    event.key === "Home" ||
                    event.key === "End"
                  ) {
                    updateMentionState(
                      event.currentTarget.value,
                      event.currentTarget.selectionStart
                    );
                  }
                }}
                onBlur={() => setMentionMatch(null)}
                placeholder="Share your thoughts about this task... Type @ to mention a project member"
                rows={4}
                maxLength={5000}
                aria-controls={
                  showMentionDropdown ? "comment-mention-listbox" : undefined
                }
                aria-activedescendant={
                  showMentionDropdown && filteredMentionMembers[safeMentionIndex]
                    ? `mention-option-${filteredMentionMembers[safeMentionIndex].user.id}`
                    : undefined
                }
                className="w-full resize-y rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
              />

              {showMentionDropdown && (
                <div
                  id="comment-mention-listbox"
                  role="listbox"
                  aria-label="Project members"
                  className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg sm:max-w-md"
                >
                  {membersLoading ? (
                    <p className="px-3 py-2 text-xs text-slate-500">
                      Loading project members...
                    </p>
                  ) : membersError ? (
                    <p className="px-3 py-2 text-xs text-red-600">
                      {membersError}
                    </p>
                  ) : filteredMentionMembers.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-slate-500">
                      No matching project members
                    </p>
                  ) : (
                    filteredMentionMembers.map((member, index) => {
                      const isActive = index === safeMentionIndex;

                      return (
                        <button
                          key={member.user.id}
                          id={`mention-option-${member.user.id}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            handleInsertMention(member);
                          }}
                          className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${
                            isActive
                              ? "bg-blue-50 text-blue-900"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
                            {member.user.name?.charAt(0).toUpperCase() || "U"}
                          </span>

                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">
                              {member.user.name}
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              {member.user.email}
                            </span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                {commentText.length}/5000 characters
              </p>

              <button
                type="submit"
                disabled={!commentText.trim() || postingComment}
                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {postingComment ? "Posting..." : "Post Comment"}
              </button>
            </div>
          </form>

          {/* Comment Error */}
          {commentsError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {commentsError}
            </div>
          )}

          {/* Comments List */}
          <div className="mt-6 border-t border-slate-100 pt-5">
            {commentsLoading ? (
              <p className="py-5 text-center text-sm text-slate-500">
                Loading comments...
              </p>
            ) : comments.length > 0 ? (
              <div className="space-y-5">
                {comments.map((comment) => (
                  <article
                    key={comment.id}
                    className="flex gap-3 rounded-xl bg-slate-50 p-4"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                      {comment.author.name?.charAt(0).toUpperCase() || "U"}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {comment.author.name}
                          </p>

                          <time
                            dateTime={comment.createdAt}
                            className="mt-1 block text-xs text-slate-400"
                          >
                            {new Date(comment.createdAt).toLocaleString()}
                            {comment.updatedAt !== comment.createdAt && (
                              <span> · Edited</span>
                            )}
                          </time>
                        </div>

                        <div className="flex items-center gap-2">
                          {comment.canEdit && (
                            <button
                              type="button"
                              onClick={() => handleEditComment(comment)}
                              disabled={
                                updatingComment ||
                                deletingCommentId !== null
                              }
                              className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-600 transition hover:bg-blue-50 disabled:opacity-50"
                            >
                              Edit
                            </button>
                          )}

                          {comment.canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(comment.id)}
                              disabled={
                                deletingCommentId !== null ||
                                updatingComment
                              }
                              className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                            >
                              {deletingCommentId === comment.id
                                ? "Deleting..."
                                : "Delete"}
                            </button>
                          )}
                        </div>
                      </div>

                      {editingCommentId === comment.id ? (
                        <form
                          onSubmit={handleUpdateComment}
                          className="mt-4 space-y-3"
                        >
                          <textarea
                            value={editingCommentText}
                            onChange={(event) =>
                              setEditingCommentText(event.target.value)
                            }
                            rows={3}
                            maxLength={5000}
                            required
                            aria-label="Edit comment"
                            className="w-full resize-y rounded-xl border border-blue-200 bg-white p-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                          />

                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-xs text-slate-400">
                              {editingCommentText.length}/5000 characters
                            </p>

                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={cancelCommentEditing}
                                disabled={updatingComment}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                              >
                                Cancel
                              </button>

                              <button
                                type="submit"
                                disabled={
                                  !editingCommentText.trim() ||
                                  updatingComment
                                }
                                className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {updatingComment
                                  ? "Saving..."
                                  : "Save Changes"}
                              </button>
                            </div>
                          </div>
                        </form>
                      ) : (
                        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                          {renderCommentContent(comment.content, members)}
                        </p>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 p-6 text-center">
                <p className="font-medium text-slate-700">
                  No comments yet
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Be the first to comment on this task.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Edit Task Modal */}
      {isEditing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              cancelEditing();
            }
          }}
        >
          <div className="my-auto w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="border-b border-slate-100 px-6 py-5">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    Edit Task
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Update the status, priority, assignee, and due date of this task.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={cancelEditing}
                  disabled={saving}
                  aria-label="Close edit dialog"
                  className="rounded-lg p-2 text-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
                >
                  ×
                </button>
              </div>
            </div>

            <form onSubmit={handleSave}>
              <div className="space-y-6 px-6 py-6">
                <div>
                  <label className="mb-2 block text-sm font-semibold text-slate-700">
                    Task Status
                  </label>

                  <select
                    value={status}
                    onChange={(event) => setStatus(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                  >
                    {statuses.map((item) => (
                      <option key={item} value={item}>
                        {item.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-3 block text-sm font-semibold text-slate-700">
                    Task Priority
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    {priorities.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => setPriority(item.value)}
                        className={`rounded-xl border p-3 text-left transition ${
                          priority === item.value
                            ? `${item.color} ring-2 ring-blue-500 ring-offset-1`
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                        }`}
                      >
                        <span className="block text-sm font-bold">
                          {item.value}
                        </span>
                        <span className="mt-1 block text-xs opacity-75">
                          {item.description}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="task-assignee"
                    className="mb-2 block text-sm font-semibold text-slate-700"
                  >
                    Assign To
                  </label>

                  {membersLoading ? (
                    <p className="text-sm text-slate-500">
                      Loading project members...
                    </p>
                  ) : membersError ? (
                    <p className="text-sm text-red-600">
                      {membersError}
                    </p>
                  ) : (
                    <select
                      id="task-assignee"
                      value={assigneeId}
                      onChange={(event) =>
                        setAssigneeId(event.target.value)
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                    >
                      <option value="">Unassigned</option>

                      {members.map((member) => (
                        <option
                          key={member.user.id}
                          value={member.user.id}
                        >
                          {member.user.name} ({member.user.email})
                        </option>
                      ))}
                    </select>
                  )}

                  <p className="mt-2 text-xs text-slate-400">
                    Only members of this project can be assigned.
                  </p>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label
                      htmlFor="task-due-date"
                      className="block text-sm font-semibold text-slate-700"
                    >
                      Due Date
                    </label>

                    {dueDate && (
                      <button
                        type="button"
                        onClick={() => setDueDate("")}
                        disabled={saving}
                        className="text-xs font-semibold text-slate-500 transition hover:text-red-600 disabled:opacity-50"
                      >
                        Clear date
                      </button>
                    )}
                  </div>

                  <input
                    id="task-due-date"
                    type="date"
                    value={dueDate}
                    onChange={(event) => setDueDate(event.target.value)}
                    disabled={saving}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100 disabled:opacity-50"
                  />

                  <p className="mt-2 text-xs text-slate-400">
                    Leave empty or clear to remove the due date.
                  </p>
                </div>

                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {error}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">
                <button
                  type="button"
                  onClick={cancelEditing}
                  disabled={saving}
                  className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving || membersLoading || !!membersError}
                  className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive Confirmation Dialog */}
      {showArchiveConfirmation && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="archive-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-xl text-red-600">
              !
            </div>

            <h2
              id="archive-title"
              className="mt-4 text-xl font-bold text-slate-900"
            >
              Archive this task?
            </h2>

            <p className="mt-2 text-sm leading-6 text-slate-600">
              Are you sure you want to archive{" "}
              <strong>{task.title}</strong>? It will disappear from the
              active task board, but its data will remain preserved in the
              database.
            </p>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={archiving}
                onClick={() => setShowArchiveConfirmation(false)}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={archiving}
                onClick={handleArchive}
                className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {archiving ? "Archiving..." : "Yes, Archive Task"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
