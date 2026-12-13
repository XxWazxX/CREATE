"use client";

import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Heart,
  HeartOff,
  ListPlus,
  Play,
  SquarePen,
  Trash2,
  Type,
} from "lucide-react";
import { toast } from "sonner";
import type { MenuEntry } from "@/components/ui/menu";
import { getQueryClient, qk } from "@/lib/data/client";
import {
  addToProject,
  duplicateTrack,
  MissingMigrationError,
  removeFromProject,
  restoreTracks,
  toggleFavorite,
  trashTracks,
} from "@/lib/data/tracks";
import { inProject, projectIdsOf } from "@/lib/project-members";
import { usePlayer, trackToItem } from "@/lib/player/store";
import { downloadUrl, triggerDownload } from "@/lib/storage";
import type { Project, Track } from "@/lib/types";
import { useUI } from "@/lib/ui-store";
import { errorMessage, fileExtension, safeFilename } from "@/lib/utils";

type Router = { push: (href: string) => void };

export function findTrack(id: string): Track | undefined {
  const qc = getQueryClient();
  return (
    qc.getQueryData<Track[]>(qk.tracks)?.find((t) => t.id === id) ??
    qc.getQueryData<{ track: Track }>(qk.track(id))?.track
  );
}

export async function downloadTrack(track: Track, kind: "original" | "mp3") {
  try {
    const base = safeFilename(track.title);
    if (kind === "mp3") {
      const path = track.preview_path ?? (track.mime_type === "audio/mpeg" ? track.file_path : null);
      if (!path) throw new Error("Aucun MP3 disponible pour ce morceau pour l'instant");
      triggerDownload(await downloadUrl(path, `${base}.mp3`));
    } else {
      if (!track.file_path) throw new Error("Import en cours");
      const ext = fileExtension(track.original_filename ?? track.file_path) || "wav";
      triggerDownload(await downloadUrl(track.file_path, `${base}.${ext}`));
    }
  } catch (e) {
    toast.error("Échec du téléchargement", { description: errorMessage(e) });
  }
}

export async function trashWithUndo(ids: string[]) {
  try {
    await trashTracks(ids);
    toast(`${ids.length > 1 ? `${ids.length} morceaux déplacés` : "Morceau déplacé"} dans la corbeille`, {
      action: {
        label: "Annuler",
        onClick: () => void restoreTracks(ids).catch((e) => toast.error(errorMessage(e))),
      },
    });
  } catch (e) {
    toast.error("Suppression impossible", { description: errorMessage(e) });
  }
}

export async function addToProjectWithToast(ids: string[], project: Pick<Project, "id" | "name">) {
  try {
    const n = await addToProject(ids, project.id);
    if (!n) return void toast(`Déjà dans ${project.name}`);
    toast.success(`${n > 1 ? `${n} morceaux ajoutés` : "Ajouté"} à ${project.name}`);
  } catch (e) {
    toast.error(errorMessage(e), { duration: e instanceof MissingMigrationError ? 15000 : 5000 });
  }
}

/** Takes the prods out of one project only: they stay in the library and their other projects. */
export async function removeFromProjectWithUndo(ids: string[], project: Pick<Project, "id" | "name">) {
  const inside = ids.filter((id) => {
    const t = findTrack(id);
    return t && inProject(t, project.id);
  });
  if (!inside.length) return;
  try {
    await removeFromProject(inside, project.id);
    toast(`${inside.length > 1 ? `${inside.length} morceaux retirés` : "Morceau retiré"} de ${project.name}`, {
      description: "Toujours disponible dans la bibliothèque",
      action: {
        label: "Annuler",
        onClick: () => void addToProject(inside, project.id).catch((e) => toast.error(errorMessage(e))),
      },
    });
  } catch (e) {
    toast.error("Impossible de retirer du projet", { description: errorMessage(e) });
  }
}

/** "Retirer du projet": the current project, or a choice when the prods are in several. */
function removeEntries(ids: string[], ctx: { projects: Project[]; projectId?: string | null }): MenuEntry[] {
  const byId = new Map(ctx.projects.map((p) => [p.id, p]));
  const tracks = ids.map(findTrack).filter((t): t is Track => !!t);
  const current = ctx.projectId ? byId.get(ctx.projectId) : undefined;
  if (current && tracks.some((t) => inProject(t, current.id))) {
    return [{ label: "Retirer du projet", icon: FolderMinus, onSelect: () => removeFromProjectWithUndo(ids, current) }];
  }
  const ins = [...new Set(tracks.flatMap(projectIdsOf))].map((id) => byId.get(id)).filter((p): p is Project => !!p);
  if (!ins.length) return [];
  if (ins.length === 1) {
    return [{ label: "Retirer du projet", icon: FolderMinus, onSelect: () => removeFromProjectWithUndo(ids, ins[0]) }];
  }
  return [
    {
      type: "submenu",
      label: "Retirer d'un projet",
      icon: FolderMinus,
      items: ins.map<MenuEntry>((p) => ({ label: p.name, onSelect: () => removeFromProjectWithUndo(ids, p) })),
    },
  ];
}

export async function duplicateWithToast(track: Track) {
  const id = toast.loading(`Duplication de « ${track.title} »…`);
  try {
    await duplicateTrack(track.id);
    toast.success("Dupliqué", { id });
  } catch (e) {
    toast.error("Échec de la duplication", { id, description: errorMessage(e) });
  }
}

export function trackMenu(
  track: Track,
  ctx: { router: Router; projects: Project[]; queue?: Track[]; selection?: string[]; projectId?: string | null },
): MenuEntry[] {
  const ui = useUI.getState();
  const ids =
    ctx.selection && ctx.selection.length > 1 && ctx.selection.includes(track.id) ? ctx.selection : [track.id];
  const multi = ids.length > 1;
  const isMp3Available = !!track.preview_path || track.mime_type === "audio/mpeg";
  const isLosslessOriginal = !!track.mime_type && track.mime_type !== "audio/mpeg";
  const selected = ids.map((id) => (id === track.id ? track : findTrack(id))).filter((t): t is Track => !!t);

  // Adds without taking the prods out of their other projects (a prod can be in several).
  const projectItems: MenuEntry[] = [
    ...ctx.projects.slice(0, 30).map<MenuEntry>((p) => {
      const already = selected.length > 0 && selected.every((t) => inProject(t, p.id));
      return {
        label: p.name,
        icon: already ? Check : undefined,
        disabled: already,
        onSelect: () => void addToProjectWithToast(ids, p),
      };
    }),
    ...(ctx.projects.length ? [{ type: "separator" } as MenuEntry] : []),
    {
      label: "Nouveau projet…",
      icon: FolderPlus,
      onSelect: () => ui.openDialog({ type: "project", mode: "create", kind: "project", moveTrackIds: ids }),
    },
    { label: "Choisir…", icon: FolderInput, onSelect: () => ui.openDialog({ type: "move", trackIds: ids, add: true }) },
  ];

  if (multi) {
    return [
      { type: "label", label: `${ids.length} morceaux sélectionnés` },
      {
        label: "Lire la sélection",
        icon: Play,
        onSelect: () => {
          const list = ids.map(findTrack).filter((t): t is Track => !!t);
          void usePlayer.getState().playTracks(list, 0);
        },
      },
      { type: "submenu", label: "Ajouter à un projet", icon: FolderInput, items: projectItems },
      ...removeEntries(ids, ctx),
      { type: "separator" },
      { label: `Supprimer ${ids.length} morceaux`, icon: Trash2, danger: true, onSelect: () => trashWithUndo(ids) },
    ];
  }

  return [
    {
      label: "Lire",
      icon: Play,
      shortcut: "Space",
      onSelect: () => {
        const queue = ctx.queue?.length ? ctx.queue : [track];
        void usePlayer.getState().playTracks(
          queue,
          Math.max(
            0,
            queue.findIndex((t) => t.id === track.id),
          ),
        );
      },
    },
    {
      label: "Lire ensuite",
      icon: ListPlus,
      onSelect: () => {
        const s = usePlayer.getState();
        if (!s.current) return void s.playTracks([track]);
        const q = s.queue.slice();
        q.splice(s.index + 1, 0, trackToItem(track));
        usePlayer.setState({ queue: q });
        toast("Lecture ensuite", { description: track.title });
      },
    },
    { label: "Ouvrir", icon: ExternalLink, onSelect: () => ctx.router.push(`/tracks/${track.id}`) },
    { type: "separator" },
    {
      label: "Modifier les infos",
      icon: SquarePen,
      onSelect: () => ui.openDialog({ type: "edit", trackId: track.id }),
    },
    { label: "Renommer", icon: Type, onSelect: () => ui.openDialog({ type: "rename-track", trackId: track.id }) },
    { type: "submenu", label: "Ajouter à un projet", icon: FolderInput, items: projectItems },
    ...removeEntries(ids, ctx),
    {
      label: track.favorite ? "Retirer des favoris" : "Ajouter aux favoris",
      icon: track.favorite ? HeartOff : Heart,
      shortcut: "F",
      onSelect: () => toggleFavorite(track).catch((e) => toast.error(errorMessage(e))),
    },
    { type: "separator" },
    {
      type: "submenu",
      label: "Télécharger",
      icon: Download,
      items: [
        { label: "MP3", disabled: !isMp3Available, onSelect: () => downloadTrack(track, "mp3") },
        {
          label: isLosslessOriginal
            ? `Original (${fileExtension(track.original_filename ?? "").toUpperCase() || "WAV"})`
            : "Original",
          onSelect: () => downloadTrack(track, "original"),
        },
      ],
    },
    { type: "separator" },
    { label: "Dupliquer", icon: Copy, onSelect: () => duplicateWithToast(track) },
    { label: "Supprimer", icon: Trash2, danger: true, shortcut: "⌫", onSelect: () => trashWithUndo([track.id]) },
  ];
}
