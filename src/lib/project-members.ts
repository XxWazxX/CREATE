/**
 * A prod can be in several projects: `project_id` is its main project, `extra_projects`
 * (table project_tracks, migration 0007) the other ones, each with its own place.
 * Shared by the app and the server routes (pure functions, no client).
 */

export type ProjectMembership = { project_id: string; position: number | null };

type Member = { id: string; project_id: string | null; position?: number | null; extra_projects?: ProjectMembership[] };

export function inProject(t: Member, projectId: string): boolean {
  return t.project_id === projectId || !!t.extra_projects?.some((m) => m.project_id === projectId);
}

/** Every project the prod is in, main one first. */
export function projectIdsOf(t: Member): string[] {
  const ids = t.extra_projects?.map((m) => m.project_id) ?? [];
  return t.project_id ? [t.project_id, ...ids.filter((id) => id !== t.project_id)] : ids;
}

/** Place of the prod in that project's order (null = not placed yet, goes last). */
export function positionIn(t: Member, projectId: string): number | null {
  if (t.project_id === projectId) return t.position ?? null;
  return t.extra_projects?.find((m) => m.project_id === projectId)?.position ?? null;
}

// ---------------------------------------------------------------------------
// Server helpers: rows of project_tracks for one project → which extra prods, in which place.
// ---------------------------------------------------------------------------

export function extrasOf(rows: unknown[] | null | undefined): Map<string, number | null> {
  return new Map(
    ((rows ?? []) as { track_id: string; position: number | null }[]).map((r) => [
      r.track_id,
      r.position == null ? null : Number(r.position),
    ]),
  );
}

/** PostgREST `or` filter: the project's own prods + its extra ones (ids come from the database). */
export function membersFilter(projectId: string, extras: Map<string, unknown>): string {
  const ids = [...extras.keys()];
  return ids.length ? `project_id.eq.${projectId},id.in.(${ids.join(",")})` : `project_id.eq.${projectId}`;
}

/** The project's order: placed prods first (1, 2, 3…), then the others oldest first. */
export function sortForProject<T extends { id: unknown; project_id?: unknown; position?: unknown; created_at?: unknown }>(
  list: T[],
  projectId: string,
  extras: Map<string, number | null>,
): T[] {
  const pos = (t: T) => {
    const p = t.project_id === projectId ? t.position : extras.get(t.id as string);
    return p == null ? Number.POSITIVE_INFINITY : Number(p);
  };
  return list
    .slice()
    .sort((a, b) => pos(a) - pos(b) || String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
}
