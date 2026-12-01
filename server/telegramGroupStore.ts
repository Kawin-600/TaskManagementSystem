// File format of `ai-groups.json`: connected Telegram groups and the TaskFlow projects linked to each.

export type GroupConfig = { name: string; projectIds: string[] };

const groupId = /^-\d+$/;
const projectId = /^[A-Za-z0-9_-]{1,64}$/;

const projectIdsOf = (value: unknown) =>
  Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && projectId.test(id)))] : [];

/** Reads the current `{ id: { name, projectIds } }` format and the older `{ id: name }` and `string[]` formats. */
export function parseGroupFile(data: unknown): Map<string, GroupConfig> {
  const groups = new Map<string, GroupConfig>();
  if (Array.isArray(data)) {
    for (const id of data) if (typeof id === 'string' && groupId.test(id)) groups.set(id, { name: '', projectIds: [] });
    return groups;
  }
  if (!data || typeof data !== 'object') return groups;
  for (const [id, value] of Object.entries(data)) {
    if (!groupId.test(id)) continue;
    if (typeof value === 'string') groups.set(id, { name: value.slice(0, 150), projectIds: [] });
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const entry = value as { name?: unknown; projectIds?: unknown };
      groups.set(id, { name: typeof entry.name === 'string' ? entry.name.slice(0, 150) : '', projectIds: projectIdsOf(entry.projectIds) });
    }
  }
  return groups;
}

/** Groups from the environment are only written when they carry project links. */
export function serializeGroupFile(groups: Map<string, GroupConfig>, envIds: Set<string>): Record<string, GroupConfig> {
  return Object.fromEntries([...groups]
    .filter(([id, config]) => !envIds.has(id) || config.projectIds.length > 0)
    .map(([id, config]) => [id, { name: config.name, projectIds: [...config.projectIds] }]));
}
