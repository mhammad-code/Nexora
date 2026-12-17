
import { Suspense } from "react";
import TaskCalendar from "@/features/tasks/components/task-calendar";

type Props = {
  params: Promise<{ projectId: string }>;
};

async function TaskCalendarContent({ params }: Props) {
  const { projectId } = await params;

  return <TaskCalendar projectId={projectId} />;
}

export default function TaskCalendarPage({ params }: Props) {
  return (
    <Suspense fallback={<p className="p-6">Loading calendar...</p>}>
      <TaskCalendarContent params={params} />
    </Suspense>
  );
}
