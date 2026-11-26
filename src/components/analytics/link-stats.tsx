"use client";

import { MethodNote, NoData, StatCard, StatGrid } from "@/components/analytics/widgets";
import { formatListened, summarizePlays } from "@/lib/analytics/stats";
import type { AnalyticsData } from "@/lib/data/analytics";
import { relativeDate, shortDate } from "@/lib/utils";

/**
 * Listening links (Partager → copy the link): visits and listens per link, split between
 * people who came from an email and those who opened the link directly (WhatsApp, DM…).
 */
export function LinkStats({
  view,
  projectName,
}: {
  view: AnalyticsData;
  projectName: (id: string | null) => string;
}) {
  const direct = view.sessions.filter((s) => s.source === "direct");
  const directIds = new Set(direct.map((s) => s.id));
  const directListens = summarizePlays(view.plays.filter((p) => directIds.has(p.session_id)));

  const rows = view.shares
    .map((share) => {
      const sessions = view.sessions.filter((s) => s.project_share_id === share.id);
      const plays = view.plays.filter((p) => p.project_share_id === share.id);
      const listens = summarizePlays(plays);
      const last = [listens.lastActivity, ...sessions.map((s) => s.last_activity_at)]
        .filter((x): x is string => !!x)
        .sort()
        .at(-1);
      return {
        share,
        visits: sessions.length,
        fromEmail: sessions.filter((s) => s.source === "email").length,
        direct: sessions.filter((s) => s.source === "direct").length,
        listens,
        last: last ?? null,
      };
    })
    .filter((r) => r.visits || r.share.view_count || r.listens.starts)
    .sort((a, b) => (b.last ?? b.share.created_at).localeCompare(a.last ?? a.share.created_at));

  return (
    <>
      <StatGrid>
        <StatCard label="Liens actifs" value={view.shares.length} />
        <StatCard label="Visites via lien direct" value={direct.length} hint="Lien copié et partagé (pas un e-mail)" />
        <StatCard label="Écoutes qualifiées (lien direct)" value={directListens.qualified} accent />
        <StatCard label="Temps d’écoute (lien direct)" value={formatListened(directListens.listenedSeconds)} />
      </StatGrid>

      <div className="mt-3">
        {rows.length ? (
          <div className="border-line overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="bg-panel text-faint border-line border-b text-xs">
                <tr>
                  <th className="px-3 py-2 font-medium">Lien</th>
                  <th className="px-3 py-2 text-right font-medium" title="Ouvertures de la page depuis la création du lien">
                    Ouvertures
                  </th>
                  <th className="px-3 py-2 text-right font-medium" title="Visites sur la période · via e-mail / directes">
                    Visites (e-mail · direct)
                  </th>
                  <th className="px-3 py-2 text-right font-medium" title="≥ 30 s écoutées (ou la moitié si < 1 min)">
                    Écoutes qualifiées
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Temps écouté</th>
                  <th className="px-3 py-2 text-right font-medium">Dernière activité</th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {rows.map((r) => (
                  <tr key={r.share.id}>
                    <td className="max-w-72 px-3 py-2">
                      <p className="truncate font-medium">{projectName(r.share.project_id)}</p>
                      <p className="text-faint truncate text-xs">
                        {r.share.label?.trim() || "Lien"} · créé le {shortDate(r.share.created_at)}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.share.view_count}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.visits} <span className="text-faint text-xs">({r.fromEmail} · {r.direct})</span>
                    </td>
                    <td className="text-accent px-3 py-2 text-right font-medium tabular-nums">{r.listens.qualified}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatListened(r.listens.listenedSeconds)}</td>
                    <td className="text-muted px-3 py-2 text-right">{r.last ? relativeDate(r.last) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <NoData>Aucune visite sur tes liens pour l’instant.</NoData>
        )}
      </div>
      <MethodNote>
        « Direct » = quelqu’un a ouvert le lien sans passer par un e-mail CREATE (lien copié dans un message, une
        story…). Tes propres visites ne comptent pas. Les ouvertures sont comptées depuis la création du lien.
      </MethodNote>
    </>
  );
}
