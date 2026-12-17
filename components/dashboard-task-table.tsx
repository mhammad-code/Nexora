
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

type DashboardTask = {
  id: string;
  projectId: string;
  key: string | null;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  assignee: {
    name: string;
    email: string;
  } | null;
  project: {
    name: string;
    key: string | null;
  };
};

type SortField =
  | "title"
  | "project"
  | "status"
  | "priority"
  | "assignee"
  | "dueDate";

type Props = {
  tasks: DashboardTask[];
};

export default function DashboardTaskTable({ tasks }: Props) {
  const [sortField, setSortField] = useState<SortField>("dueDate");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortDirection((current) =>
        current === "asc" ? "desc" : "asc"
      );
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  }

  const sortedTasks = useMemo(() => {
    return [...tasks].sort((a, b) => {
      let first = "";
      let second = "";

      switch (sortField) {
        case "title":
          first = a.title;
          second = b.title;
          break;
        case "project":
          first = a.project.name;
          second = b.project.name;
          break;
        case "status":
          first = a.status;
          second = b.status;
          break;
        case "priority":
          first = a.priority;
          second = b.priority;
          break;
        case "assignee":
          first = a.assignee?.name ?? "";
          second = b.assignee?.name ?? "";
          break;
        case "dueDate":
          first = a.dueDate ?? "";
          second = b.dueDate ?? "";
          break;
      }

      const comparison = first.localeCompare(second);

      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [tasks, sortField, sortDirection]);

  const columns: { label: string; field: SortField }[] = [
    { label: "Task", field: "title" },
    { label: "Project", field: "project" },
    { label: "Status", field: "status" },
    { label: "Priority", field: "priority" },
    { label: "Assignee", field: "assignee" },
    { label: "Due Date", field: "dueDate" },
  ];

  return (
    <section className="mt-6 rounded-xl bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">
        All Project Tasks ({tasks.length})
      </h2>

      <p className="mt-2 text-sm text-slate-400">
        Click a column heading to sort tasks.
      </p>

      {tasks.length === 0 ? (
        <p className="mt-4 text-slate-400">
          No active tasks found.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[750px] text-left text-sm">
            <thead className="bg-slate-800 text-slate-300">
              <tr>
                {columns.map((column) => (
                  <th key={column.field} className="p-3">
                    <button
                      type="button"
                      onClick={() => handleSort(column.field)}
                      className="font-semibold hover:text-blue-400"
                    >
                      {column.label}
                      {sortField === column.field
                        ? sortDirection === "asc"
                          ? " ↑"
                          : " ↓"
                        : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {sortedTasks.map((task) => (
                <tr
                  key={task.id}
                  className="border-b border-slate-800 hover:bg-slate-800/70"
                >
                  <td className="p-3">
                    <Link
                      href={`/projects/${task.projectId}/tasks/${task.id}`}
                      className="font-medium text-blue-400 hover:underline"
                    >
                      {task.key ? `${task.key} - ` : ""}
                      {task.title}
                    </Link>
                  </td>

                  <td className="p-3 text-slate-300">
                    {task.project.key
                      ? `${task.project.key} - `
                      : ""}
                    {task.project.name}
                  </td>

                  <td className="p-3 text-slate-300">
                    {task.status.replaceAll("_", " ")}
                  </td>

                  <td className="p-3 text-slate-300">
                    {task.priority}
                  </td>

                  <td className="p-3 text-slate-300">
                    {task.assignee?.name ?? "Unassigned"}
                  </td>

                  <td className="p-3 text-slate-300">
                    {task.dueDate
                      ? new Date(task.dueDate).toLocaleDateString(
                          "en-GB",
                          { timeZone: "UTC" }
                        )
                      : "No due date"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}