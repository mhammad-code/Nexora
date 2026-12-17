
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

import {
  WorkspaceRole,
  TaskStatus,
} from "@/lib/generated/prisma/enums";

import DashboardTaskTable from "@/components/dashboard-task-table";

export const instant = false;

export default async function DashboardPage() {
  // 1. Check authenticated user
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  // 2. Get user's workspace membership
  const workspaceMembership = await prisma.workspaceMember.findFirst({
    where: {
      userId: session.user.id,
    },
    select: {
      workspaceId: true,
      role: true,
    },
  });

  if (!workspaceMembership) {
    return (
      <main className="min-h-screen bg-slate-950 p-8 text-white">
        <h1 className="text-2xl font-bold">No workspace found</h1>
        <p className="mt-2 text-slate-400">
          You are not a member of any workspace yet.
        </p>
      </main>
    );
  }

  const { workspaceId, role } = workspaceMembership;

  // 3. Get projects the user can access
  const projects = await prisma.project.findMany({
    where: {
      workspaceId,
      ...(role === WorkspaceRole.OWNER ||
      role === WorkspaceRole.ADMIN
        ? {}
        : {
            members: {
              some: {
                userId: session.user.id,
              },
            },
          }),
    },
    select: {
      id: true,
      name: true,
      key: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  const projectIds = projects.map((project) => project.id);

  // 4. Get task statistics for accessible projects
  const projectTaskGroups = await prisma.task.groupBy({
    by: ["projectId", "status"],
    where: {
      projectId: {
        in: projectIds,
      },
      archivedAt: null,
    },
    _count: {
      _all: true,
    },
  });

  // 5. Calculate project statistics and completion percentage
  const projectStats = projects.map((project) => {
    const projectTasks = projectTaskGroups.filter(
      (group) => group.projectId === project.id
    );

    const getCount = (status: TaskStatus) =>
      projectTasks.find(
        (group) => group.status === status
      )?._count._all ?? 0;

    const totalTasks = projectTasks.reduce(
      (total, group) => total + group._count._all,
      0
    );

    const completedTasks = getCount(TaskStatus.DONE);

    const completionPercentage =
      totalTasks === 0
        ? 0
        : Math.round((completedTasks / totalTasks) * 100);

    return {
      ...project,
      totalTasks,
      todoTasks: getCount(TaskStatus.TODO),
      inProgressTasks: getCount(TaskStatus.IN_PROGRESS),
      inReviewTasks: getCount(TaskStatus.IN_REVIEW),
      completedTasks,
      completionPercentage,
    };
  });

  // 6. Get tasks assigned to the logged-in user
  const tasks = await prisma.task.findMany({
    where: {
      assigneeId: session.user.id,
      archivedAt: null,
      projectId: {
        in: projectIds,
      },
    },
    select: {
      id: true,
      projectId: true,
      key: true,
      title: true,
      status: true,
      priority: true,
      dueDate: true,
      project: {
        select: {
          name: true,
          key: true,
        },
      },
    },
    orderBy: {
      dueDate: "asc",
    },
  });

  // 7. Get all active tasks from accessible projects
  const dashboardTasks = await prisma.task.findMany({
    where: {
      archivedAt: null,
      projectId: {
        in: projectIds,
      },
    },
    select: {
      id: true,
      projectId: true,
      key: true,
      title: true,
      status: true,
      priority: true,
      dueDate: true,
      assignee: {
        select: {
          name: true,
          email: true,
        },
      },
      project: {
        select: {
          name: true,
          key: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  // 8. Calculate date boundaries using UTC
  const now = new Date();

  const todayStart = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate()
    )
  );

  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);

  // 9. Filter overdue and upcoming tasks
  const overdueTasks = tasks.filter(
    (task) =>
      task.dueDate !== null &&
      task.dueDate < todayStart &&
      task.status !== TaskStatus.DONE
  );

  const upcomingTasks = tasks.filter(
    (task) =>
      task.dueDate !== null &&
      task.dueDate >= tomorrowStart &&
      task.status !== TaskStatus.DONE
  );

  // 10. Reusable task list
  const renderTasks = (taskList: typeof tasks) => {
    if (taskList.length === 0) {
      return (
        <p className="mt-3 text-slate-400">
          No tasks found.
        </p>
      );
    }

    return (
      <ul className="mt-4 space-y-3">
        {taskList.map((task) => (
          <li
            key={task.id}
            className="rounded-lg bg-slate-800 p-4"
          >
            <Link
              href={`/projects/${encodeURIComponent(task.projectId)}/tasks/${encodeURIComponent(task.id)}`}
              className="font-semibold text-blue-400 hover:underline"
            >
              {task.key} - {task.title}
            </Link>

            <p className="mt-2 text-sm text-slate-400">
              Project: {task.project.name}
            </p>

            <p className="mt-1 text-sm text-slate-400">
              Status: {task.status} | Priority: {task.priority}
            </p>

            <p className="mt-1 text-sm text-slate-400">
              Due Date:{" "}
              {task.dueDate
                ? task.dueDate.toLocaleDateString("en-GB", {
                    timeZone: "UTC",
                  })
                : "No due date"}
            </p>
          </li>
        ))}
      </ul>
    );
  };

  // 11. Dashboard UI
  return (
    <main className="min-h-screen bg-slate-950 p-8 text-white">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-3xl font-bold">
          Welcome to Nexora, {session.user.name}!
        </h1>

        {/* Workspace Information */}
        <section className="mt-6 rounded-xl bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">
            Workspace Information
          </h2>

          <p className="mt-3 text-slate-300">
            Workspace ID: {workspaceId}
          </p>

          <p className="mt-2 text-slate-300">
            Your Role: {role}
          </p>
        </section>

        {/* Accessible Projects with Kanban Navigation */}
        <section className="mt-6 rounded-xl bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">
            Accessible Projects ({projects.length})
          </h2>

          {projects.length === 0 ? (
            <p className="mt-3 text-slate-400">
              No projects found.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {projects.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-col justify-between gap-4 rounded-lg bg-slate-800 p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="font-semibold">
                      {project.key} - {project.name}
                    </p>
                  </div>

                  <Link
                    href={`/projects/${encodeURIComponent(project.id)}/tasks/list`}
                    className="w-fit rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500"
                  >
                    Open Kanban Board →
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Project Statistics */}
        <section className="mt-6 rounded-xl bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">
            Project Statistics
          </h2>

          {projectStats.length === 0 ? (
            <p className="mt-3 text-slate-400">
              No project statistics available.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {projectStats.map((project) => (
                <div
                  key={project.id}
                  className="rounded-lg bg-slate-800 p-5"
                >
                  <h3 className="text-lg font-semibold">
                    {project.key} - {project.name}
                  </h3>

                  <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
                    <div className="rounded-lg bg-slate-700 p-3">
                      <p className="text-sm text-slate-300">Total</p>
                      <p className="mt-1 text-2xl font-bold">
                        {project.totalTasks}
                      </p>
                    </div>

                    <div className="rounded-lg bg-slate-700 p-3">
                      <p className="text-sm text-slate-300">To Do</p>
                      <p className="mt-1 text-2xl font-bold">
                        {project.todoTasks}
                      </p>
                    </div>

                    <div className="rounded-lg bg-slate-700 p-3">
                      <p className="text-sm text-slate-300">In Progress</p>
                      <p className="mt-1 text-2xl font-bold">
                        {project.inProgressTasks}
                      </p>
                    </div>

                    <div className="rounded-lg bg-slate-700 p-3">
                      <p className="text-sm text-slate-300">In Review</p>
                      <p className="mt-1 text-2xl font-bold">
                        {project.inReviewTasks}
                      </p>
                    </div>

                    <div className="rounded-lg bg-slate-700 p-3">
                      <p className="text-sm text-slate-300">Completed</p>
                      <p className="mt-1 text-2xl font-bold">
                        {project.completedTasks}
                      </p>
                    </div>
                  </div>

                  {/* PF-604: Completion Progress */}
                  <div className="mt-6">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold">
                        Project Completion
                      </h4>

                      <span className="text-lg font-bold text-blue-400">
                        {project.completionPercentage}%
                      </span>
                    </div>

                    <div
                      className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-700"
                      role="progressbar"
                      aria-label={`${project.name} completion`}
                      aria-valuenow={project.completionPercentage}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="h-full rounded-full bg-blue-500 transition-all duration-500"
                        style={{
                          width: `${project.completionPercentage}%`,
                        }}
                      />
                    </div>

                    <p className="mt-2 text-sm text-slate-400">
                      {project.completedTasks} of {project.totalTasks} tasks completed
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* PF-603: Sortable Task Table */}
        <DashboardTaskTable
          tasks={dashboardTasks.map((task) => ({
            ...task,
            dueDate: task.dueDate?.toISOString() ?? null,
          }))}
        />

        {/* Assigned Tasks */}
        <section className="mt-6 rounded-xl bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">
            My Assigned Tasks ({tasks.length})
          </h2>

          {renderTasks(tasks)}
        </section>

        {/* Overdue Tasks */}
        <section className="mt-6 rounded-xl bg-slate-900 p-6">
          <h2 className="text-xl font-semibold text-red-400">
            Overdue Tasks ({overdueTasks.length})
          </h2>

          {renderTasks(overdueTasks)}
        </section>

        {/* Upcoming Tasks */}
        <section className="mt-6 rounded-xl bg-slate-900 p-6">
          <h2 className="text-xl font-semibold text-blue-400">
            Upcoming Tasks ({upcomingTasks.length})
          </h2>

          {renderTasks(upcomingTasks)}
        </section>
      </div>
    </main>
  );
}
