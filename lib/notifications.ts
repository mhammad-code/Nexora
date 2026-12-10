import {
  canAccessProject,
  getWorkspaceRole,
  isProjectMember,
} from "@/lib/permissions";

export function formatTaskLabel(
  key: string | null | undefined,
  title: string
): string {
  return key ? `${key}: ${title}` : title;
}

export function formatStatusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

type BuildRecipientsParams = {
  actorId: string;
  candidateIds: Array<string | null | undefined>;
  projectId: string;
  workspaceId: string;
};

/**
 * Deduplicate candidate user IDs, exclude the actor, and ensure every
 * recipient still has project access before creating notifications.
 */
export async function buildTaskNotificationRecipients({
  actorId,
  candidateIds,
  projectId,
  workspaceId,
}: BuildRecipientsParams): Promise<string[]> {
  const uniqueIds = Array.from(
    new Set(
      candidateIds.filter(
        (id): id is string => Boolean(id) && id !== actorId
      )
    )
  );

  if (uniqueIds.length === 0) {
    return [];
  }

  const accessChecks = await Promise.all(
    uniqueIds.map(async (userId) => {
      const [role, isMember] = await Promise.all([
        getWorkspaceRole(userId, workspaceId),
        isProjectMember(userId, projectId),
      ]);

      return canAccessProject(role, isMember) ? userId : null;
    })
  );

  return accessChecks.filter((id): id is string => id !== null);
}
