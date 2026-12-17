"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type NotificationType =
  | "TASK_ASSIGNED"
  | "TASK_STATUS_CHANGED"
  | "TASK_COMMENT_ADDED"
  | "TASK_MENTIONED";

type NotificationItem = {
  id: string;
  type: NotificationType;
  message: string;
  isRead: boolean;
  createdAt: string;
  taskId: string;
  task: {
    id: string;
    key: string | null;
    title: string;
    archivedAt: string | null;
    projectId: string;
    project: {
      id: string;
      name: string;
      key: string;
    };
  };
};

function formatNotificationType(type: NotificationType): {
  label: string;
  className: string;
} {
  switch (type) {
    case "TASK_ASSIGNED":
      return {
        label: "Assigned",
        className: "bg-indigo-50 text-indigo-700 border-indigo-200",
      };
    case "TASK_STATUS_CHANGED":
      return {
        label: "Status",
        className: "bg-amber-50 text-amber-700 border-amber-200",
      };
    case "TASK_COMMENT_ADDED":
      return {
        label: "Comment",
        className: "bg-blue-50 text-blue-700 border-blue-200",
      };
    case "TASK_MENTIONED":
      return {
        label: "Mentioned",
        className: "bg-purple-50 text-purple-700 border-purple-200",
      };
  }
}

function formatTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);

  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString();
}

type NotificationsFetchResult =
  | { unauthorized: true }
  | {
      unauthorized: false;
      notifications: NotificationItem[];
      unreadCount: number;
    };

async function requestNotifications(
  signal?: AbortSignal
): Promise<NotificationsFetchResult> {
  const response = await fetch("/api/notifications", {
    signal,
    cache: "no-store",
  });

  if (response.status === 401) {
    return { unauthorized: true };
  }

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Unable to load notifications.");
  }

  return {
    unauthorized: false,
    notifications: Array.isArray(data.notifications) ? data.notifications : [],
    unreadCount: typeof data.unreadCount === "number" ? data.unreadCount : 0,
  };
}

export default function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const fetchNotifications = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await requestNotifications(signal);

      if (signal?.aborted) {
        return;
      }

      if (result.unauthorized) {
        setNotifications([]);
        setUnreadCount(0);
        return;
      }

      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
      setError("");
    } catch (err) {
      if (
        signal?.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }

      setError(
        err instanceof Error ? err.message : "Unable to load notifications."
      );
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  // Load notifications initially and when navigating between routes
  useEffect(() => {
    const controller = new AbortController();

    async function loadNotifications() {
      try {
        const result = await requestNotifications(controller.signal);

        if (controller.signal.aborted) {
          return;
        }

        if (result.unauthorized) {
          setNotifications([]);
          setUnreadCount(0);
          return;
        }

        setNotifications(result.notifications);
        setUnreadCount(result.unreadCount);
        setError("");
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        setError(
          err instanceof Error ? err.message : "Unable to load notifications."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadNotifications();

    return () => {
      controller.abort();
    };
  }, [pathname]);

  // Refresh notifications when window regains focus or periodically
  useEffect(() => {
    function handleFocus() {
      fetchNotifications();
    }

    window.addEventListener("focus", handleFocus);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchNotifications();
      }
    }, 30_000);

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.clearInterval(intervalId);
    };
  }, [fetchNotifications]);

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    if (!isOpen) return;

    function handleMouseDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  function handleToggle() {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);

    if (nextOpen) {
      fetchNotifications();
    }
  }

  async function handleNotificationClick(notification: NotificationItem) {
    if (busyId) return;

    if (!notification.isRead) {
      setBusyId(notification.id);
      setError("");

      const previousNotifications = notifications;
      const previousUnread = unreadCount;

      setNotifications((current) =>
        current.map((item) =>
          item.id === notification.id ? { ...item, isRead: true } : item
        )
      );
      setUnreadCount((current) => Math.max(0, current - 1));

      try {
        const response = await fetch(
          `/api/notifications/${encodeURIComponent(notification.id)}`,
          {
            method: "PATCH",
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.message || "Unable to mark notification as read."
          );
        }
      } catch (err) {
        setNotifications(previousNotifications);
        setUnreadCount(previousUnread);
        setError(
          err instanceof Error
            ? err.message
            : "Unable to mark notification as read."
        );
        setBusyId(null);
        return;
      } finally {
        setBusyId(null);
      }
    }

    setIsOpen(false);
    router.push(
      `/projects/${encodeURIComponent(notification.task.projectId)}/tasks/${encodeURIComponent(notification.task.id)}`
    );
  }

  async function handleMarkAllAsRead() {
    if (markingAll || unreadCount === 0) return;

    setMarkingAll(true);
    setError("");

    const previousNotifications = notifications;
    const previousUnread = unreadCount;

    setNotifications((current) =>
      current.map((item) => ({ ...item, isRead: true }))
    );
    setUnreadCount(0);

    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to mark notifications as read."
        );
      }
    } catch (err) {
      setNotifications(previousNotifications);
      setUnreadCount(previousUnread);
      setError(
        err instanceof Error
          ? err.message
          : "Unable to mark notifications as read."
      );
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"
          />
        </svg>

        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-[#0b1222]">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:w-96"
        >
          {/* Dropdown Header */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Notifications
              </h2>

              {unreadCount > 0 && (
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                  {unreadCount} unread
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleMarkAllAsRead}
              disabled={markingAll || unreadCount === 0}
              className="text-xs font-semibold text-blue-600 transition hover:text-blue-700 disabled:cursor-not-allowed disabled:text-slate-400"
            >
              {markingAll ? "Marking..." : "Mark all as read"}
            </button>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="flex items-center justify-between gap-2 border-b border-red-100 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => fetchNotifications()}
                className="font-semibold underline hover:text-red-800"
              >
                Retry
              </button>
            </div>
          )}

          {/* Notification List */}
          <div className="max-h-96 overflow-y-auto">
            {loading && notifications.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-slate-500">
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  No notifications yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Updates on task assignments, status changes, and comments will
                  appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {notifications.map((notification) => {
                  const typeMeta = formatNotificationType(notification.type);

                  return (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => handleNotificationClick(notification)}
                        disabled={busyId === notification.id}
                        className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 disabled:opacity-60 ${
                          notification.isRead ? "bg-white" : "bg-blue-50/60"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            notification.isRead
                              ? "bg-transparent"
                              : "bg-blue-600"
                          }`}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${typeMeta.className}`}
                            >
                              {typeMeta.label}
                            </span>

                            <time
                              dateTime={notification.createdAt}
                              title={new Date(
                                notification.createdAt
                              ).toLocaleString()}
                              className="text-[11px] text-slate-400"
                            >
                              {formatTimestamp(notification.createdAt)}
                            </time>
                          </div>

                          <p
                            className={`mt-1.5 text-xs leading-5 ${
                              notification.isRead
                                ? "text-slate-600"
                                : "font-medium text-slate-900"
                            }`}
                          >
                            {notification.message}
                          </p>

                          <p className="mt-1 truncate text-[11px] text-slate-400">
                            {notification.task.project.key} ·{" "}
                            {notification.task.key || notification.task.title}
                            {notification.task.archivedAt ? " (Archived)" : ""}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
