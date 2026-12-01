// File format of `ai-groups.json`: connected Telegram groups and the TaskFlow projects linked to each.

/** `fromEnv` marks a group connected through TELEGRAM_AI_GROUP_IDS whose links are stored here. */
export type GroupConfig = { name: string; projectIds: string[]; fromEnv?: true };

const telegramGroupId = (id: string) => /^-\d+$/.test(id);
const projectId = /^[A-Za-z0-9_-]{1,64}$/;

/** The one rule for project ids stored in the group file, used when saving links and when loading them. */
export const isValidProjectId = (id: unknown): id is string => typeof id === 'string' && projectId.test(id);

const projectIdsOf = (value: unknown) =>
  Array.isArray(value) ? [...new Set(value.filter(isValidProjectId))] : [];

/** Reads the current `{ id: { name, projectIds } }` format and the older `{ id: name }` and `string[]` formats. */
export function parseGroupFile(data: unknown, isGroupId: (id: string) => boolean = telegramGroupId): Map<string, GroupConfig> {
  const groups = new Map<string, GroupConfig>();
  if (Array.isArray(data)) {
    for (const id of data) if (typeof id === 'string' && isGroupId(id)) groups.set(id, { name: '', projectIds: [] });
    return groups;
  }
  if (!data || typeof data !== 'object') return groups;
  for (const [id, value] of Object.entries(data)) {
    if (!isGroupId(id)) continue;
    if (typeof value === 'string') groups.set(id, { name: value.slice(0, 150), projectIds: [] });
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const entry = value as { name?: unknown; projectIds?: unknown; fromEnv?: unknown };
      groups.set(id, {
        name: typeof entry.name === 'string' ? entry.name.slice(0, 150) : '', projectIds: projectIdsOf(entry.projectIds),
        ...(entry.fromEnv === true ? { fromEnv: true as const } : {}),
      });
    }
  }
  return groups;
}

/** Groups from the environment are only written when they carry project links. */
export function serializeGroupFile(groups: Map<string, GroupConfig>, envIds: Set<string>): Record<string, GroupConfig> {
  return Object.fromEntries([...groups]
    .filter(([id, config]) => !envIds.has(id) || config.projectIds.length > 0)
    .map(([id, config]) => [id, { name: config.name, projectIds: [...config.projectIds], ...(envIds.has(id) ? { fromEnv: true as const } : {}) }]));
}
