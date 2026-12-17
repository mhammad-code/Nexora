
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

type CalendarTask = {
  id: string;
  key: string | null;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  assignee: {
    name: string;
    email: string;
  } | null;
};

type TaskCalendarProps = {
  projectId: string;
};

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const statusStyles: Record<string, string> = {
  TODO: "border-slate-500 bg-slate-500/10 text-slate-300",
  IN_PROGRESS: "border-blue-500 bg-blue-500/10 text-blue-300",
  IN_REVIEW: "border-amber-500 bg-amber-500/10 text-amber-300",
  DONE: "border-emerald-500 bg-emerald-500/10 text-emerald-300",
};

function getDateKey(date: Date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function getMonthLabel(year: number, month: number) {
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function TaskCalendar({ projectId }: TaskCalendarProps) {
  const [tasks, setTasks] = useState<CalendarTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();

    return {
      year: now.getUTCFullYear(),
      month: now.getUTCMonth(),
    };
  });

  const loadTasks = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const firstResponse = await fetch(
        `/api/tasks?projectId=${encodeURIComponent(projectId)}&page=1&limit=100`
      );

      const firstData = await firstResponse.json();

      if (!firstResponse.ok) {
        throw new Error(firstData.message || "Failed to load tasks.");
      }

      let allTasks: CalendarTask[] = firstData.tasks ?? [];
      const totalPages = firstData.pagination?.totalPages ?? 1;

      for (let page = 2; page <= totalPages; page++) {
        const response = await fetch(
          `/api/tasks?projectId=${encodeURIComponent(projectId)}&page=${page}&limit=100`
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Failed to load tasks.");
        }

        allTasks = [...allTasks, ...(data.tasks ?? [])];
      }

      setTasks(allTasks);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(
      Date.UTC(currentMonth.year, currentMonth.month, 1)
    );

    const lastDay = new Date(
      Date.UTC(currentMonth.year, currentMonth.month + 1, 0)
    );

    // Convert Sunday-first index into Monday-first index.
    const leadingDays = (firstDay.getUTCDay() + 6) % 7;
    const totalDays = lastDay.getUTCDate();
    const totalCells = Math.ceil((leadingDays + totalDays) / 7) * 7;

    return Array.from({ length: totalCells }, (_, index) => {
      const dayNumber = index - leadingDays + 1;
      const date = new Date(
        Date.UTC(currentMonth.year, currentMonth.month, dayNumber)
      );

      return {
        date,
        dateKey: getDateKey(date),
        day: date.getUTCDate(),
        isCurrentMonth: date.getUTCMonth() === currentMonth.month,
      };
    });
  }, [currentMonth]);

  const tasksByDate = useMemo(() => {
    const grouped: Record<string, CalendarTask[]> = {};

    for (const task of tasks) {
      if (!task.dueDate) continue;

      const dateKey = getDateKey(new Date(task.dueDate));

      if (!grouped[dateKey]) {
        grouped[dateKey] = [];
      }

      grouped[dateKey].push(task);
    }

    return grouped;
  }, [tasks]);

  const todayKey = getDateKey(new Date());

  const undatedTasks = tasks.filter((task) => !task.dueDate);

  function changeMonth(amount: number) {
    setCurrentMonth((previous) => {
      const date = new Date(
        Date.UTC(previous.year, previous.month + amount, 1)
      );

      return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth(),
      };
    });
  }

  function goToToday() {
    const now = new Date();

    setCurrentMonth({
      year: now.getUTCFullYear(),
      month: now.getUTCMonth(),
    });
  }

  return (
    <section className="min-h-screen bg-[#080e1c] px-4 py-8 text-white sm:px-8">
      <div className="mx-auto max-w-[1600px]">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <Link
              href={`/projects/${encodeURIComponent(projectId)}/tasks/list`}
              className="text-sm text-slate-400 hover:text-white"
            >
              ← Back to Tasks
            </Link>

            <h1 className="mt-4 text-3xl font-bold">Task Calendar</h1>

            <p className="mt-2 text-sm text-slate-400">
              View project tasks by their due dates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              className="rounded-lg border border-slate-700 px-4 py-2 hover:bg-slate-800"
            >
              ← Previous
            </button>

            <button
              type="button"
              onClick={goToToday}
              className="rounded-lg border border-slate-700 px-4 py-2 hover:bg-slate-800"
            >
              Today
            </button>

            <button
              type="button"
              onClick={() => changeMonth(1)}
              className="rounded-lg border border-slate-700 px-4 py-2 hover:bg-slate-800"
            >
              Next →
            </button>
          </div>
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">
            {getMonthLabel(currentMonth.year, currentMonth.month)}
          </h2>

          <p className="text-sm text-slate-400">
            {tasks.length} active tasks
          </p>
        </div>

        {error && (
          <div className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}

            <button
              type="button"
              onClick={() => void loadTasks()}
              className="ml-3 underline"
            >
              Retry
            </button>
          </div>
        )}

        <div className="mt-5 overflow-x-auto rounded-xl border border-slate-800">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-7 border-b border-slate-800 bg-[#111b2d]">
              {weekdays.map((day) => (
                <div
                  key={day}
                  className="p-3 text-center text-xs font-semibold text-slate-400"
                >
                  {day}
                </div>
              ))}
            </div>

            {loading ? (
              <div className="p-12 text-center text-slate-400">
                Loading calendar tasks...
              </div>
            ) : (
              <div className="grid grid-cols-7">
                {calendarDays.map((day) => {
                  const dayTasks = tasksByDate[day.dateKey] ?? [];
                  const isToday = day.dateKey === todayKey;

                  return (
                    <div
                      key={day.dateKey}
                      className={`min-h-32 border-b border-r border-slate-800 p-2 ${
                        day.isCurrentMonth
                          ? "bg-[#0d1728]"
                          : "bg-[#080e1c] opacity-50"
                      }`}
                    >
                      <div
                        className={`mb-2 flex h-7 w-7 items-center justify-center rounded-full text-xs ${
                          isToday
                            ? "bg-blue-600 font-bold text-white"
                            : "text-slate-400"
                        }`}
                      >
                        {day.day}
                      </div>

                      <div className="space-y-1.5">
                        {dayTasks.map((task) => (
                          <Link
                            key={task.id}
                            href={`/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(task.id)}`}
                            title={`${task.title} • ${task.status}`}
                            className={`block truncate rounded-md border px-2 py-1 text-[11px] transition hover:brightness-125 ${
                              statusStyles[task.status] ??
                              "border-slate-600 bg-slate-700/20 text-slate-300"
                            }`}
                          >
                            <span className="font-semibold">
                              {task.key ? `${task.key} ` : ""}
                            </span>
                            {task.title}
                          </Link>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {!loading && undatedTasks.length > 0 && (
          <section className="mt-7 rounded-xl border border-slate-800 bg-[#111b2d] p-5">
            <h2 className="text-lg font-semibold">Tasks without due dates</h2>

            <p className="mt-1 text-sm text-slate-400">
              {undatedTasks.length} tasks have no due date.
            </p>

            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {undatedTasks.map((task) => (
                <Link
                  key={task.id}
                  href={`/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(task.id)}`}
                  className="rounded-lg border border-slate-700 p-3 text-sm hover:border-blue-500"
                >
                  <span className="font-semibold">{task.key ?? "Task"}</span>
                  <span className="ml-2 text-slate-300">{task.title}</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
