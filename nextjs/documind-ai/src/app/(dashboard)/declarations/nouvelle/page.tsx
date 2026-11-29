"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Paperclip } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { ErrorNote, Loading, PendingBackend } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/types";
import {
  DECLARERS,
  listMarches,
  probeMilestones,
  probeProjectDeclarations,
  PROJECT_TYPE_LABELS,
  projectTypeOf,
  submitDeclaration,
  type MarcheRow,
  type Milestone,
  type Probe,
} from "@/lib/operations";

const field = "w-full rounded-md border bg-white px-2.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring disabled:bg-muted disabled:text-muted-foreground";
const label = "mb-1 block text-xs font-semibold text-foreground";

function NewDeclaration() {
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useSession();
  const [projects, setProjects] = useState<MarcheRow[] | null>(null);
  const [projectId, setProjectId] = useState<number | null>(Number(params.get("marcheId")) || null);
  const [milestones, setMilestones] = useState<Probe<Milestone[]> | null>(null);
  const [endpoint, setEndpoint] = useState<Probe<unknown> | null>(null);
  const [milestoneId, setMilestoneId] = useState<string>("");
  const [description, setDescription] = useState("");
  const [observedAt, setObservedAt] = useState("");
  const [observations, setObservations] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    listMarches().then(setProjects).catch((e) => setError(errorMessage(e)));
  }, []);

  // When a project is chosen, load its milestones and check that the
  // declaration endpoint exists (both are backend contracts).
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    probeMilestones(projectId)
      .then((r) => !cancelled && setMilestones(r))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    probeProjectDeclarations(projectId)
      .then((r) => !cancelled && setEndpoint(r))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const project = useMemo(() => projects?.find((p) => p.id === projectId) ?? null, [projects, projectId]);
  const available = endpoint?.available === true;
  const milestoneOk = milestones?.available === true;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !available) return;
    setSending(true);
    setError(null);
    try {
      const r = await submitDeclaration(
        {
          projectId: project.id,
          projectType: projectTypeOf(project),
          milestoneId: milestoneId ? Number(milestoneId) : null,
          description: description.trim(),
          observedAt,
          observations: observations.trim() || undefined,
        },
        files,
      );
      if (!r.available) {
        setEndpoint({ available: false, endpoint: r.endpoint });
        return;
      }
      router.push(`/marches/${project.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  if (user && !DECLARERS.includes(user.role)) {
    return <ErrorNote message="Votre rôle ne permet pas d'enregistrer des déclarations de travaux réalisés." />;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={project ? `/marches/${project.id}` : "/declarations"} className="inline-flex items-center gap-1 text-sm text-afi-ocean">
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {project ? project.reference : "Déclarations"}
      </Link>

      <p className="text-sm text-muted-foreground">
        Déclarez qu&apos;un travail ou un jalon a été constaté réalisé. La déclaration est partagée avec les agents autorisés dès son
        enregistrement ; elle ne vaut ni réception, ni validation administrative ou juridique.
      </p>

      {endpoint && !endpoint.available && (
        <PendingBackend title="Enregistrement des déclarations" endpoint={endpoint.endpoint.replace(/^GET /, "GET / POST ")}>
          Le formulaire est prêt mais ne peut pas être envoyé : aucune donnée n&apos;est enregistrée localement ni simulée.
        </PendingBackend>
      )}
      {error && <ErrorNote message={error} />}

      <form onSubmit={submit} className="space-y-4 rounded-lg border bg-white p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="project" className={label}>Projet *</label>
            {!projects ? (
              <Loading />
            ) : (
              <select id="project" required value={projectId ?? ""} onChange={(e) => {
                  setProjectId(Number(e.target.value) || null);
                  setMilestones(null);
                  setEndpoint(null);
                  setMilestoneId("");
                }} className={field}>
                <option value="">Choisir un projet…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.reference} — {p.objet.slice(0, 60)}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <span className={label}>Type de projet</span>
            <p className={`${field} bg-muted`}>{project ? PROJECT_TYPE_LABELS[projectTypeOf(project)] : "—"}</p>
          </div>
        </div>

        <div>
          <label htmlFor="milestone" className={label}>Jalon / travail concerné *</label>
          {projectId && !milestones ? (
            <Loading />
          ) : (
            <select
              id="milestone"
              required={milestoneOk}
              disabled={!milestoneOk}
              value={milestoneId}
              onChange={(e) => setMilestoneId(e.target.value)}
              className={field}
            >
              <option value="">{milestoneOk ? "Choisir le jalon…" : "Jalons non disponibles (backend)"}</option>
              {milestoneOk &&
                milestones.data.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.label}
                    {j.deadline ? ` — échéance ${new Date(j.deadline).toLocaleDateString("fr-FR", { timeZone: "UTC" })}` : ""}
                  </option>
                ))}
            </select>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">Les jalons proviennent des documents contractuels ou du dossier validé ; ils ne sont pas saisis ici.</p>
        </div>

        <div>
          <label htmlFor="description" className={label}>Description du travail constaté *</label>
          <textarea id="description" required rows={3} dir="auto" value={description} onChange={(e) => setDescription(e.target.value)} className={field} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="observedAt" className={label}>Date de constat *</label>
            <input id="observedAt" type="date" required max={today} value={observedAt} onChange={(e) => setObservedAt(e.target.value)} className={field} />
          </div>
          <div>
            <span className={label}>Déclarant</span>
            <p className={`${field} bg-muted`}>
              {user?.name} · {user ? ROLE_LABELS[user.role] : ""}
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="files" className={label}>Pièces justificatives</label>
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground hover:bg-muted">
            <Paperclip className="h-4 w-4" />
            {files.length ? files.map((f) => f.name).join(", ") : "Ajouter des fichiers (photos, PV, rapports)"}
            <input id="files" type="file" multiple className="sr-only" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          </label>
        </div>

        <div>
          <label htmlFor="observations" className={label}>Observations complémentaires</label>
          <textarea id="observations" rows={2} dir="auto" value={observations} onChange={(e) => setObservations(e.target.value)} className={field} />
        </div>

        <div className="flex items-center justify-end gap-2 border-t pt-3">
          <Link href={project ? `/marches/${project.id}` : "/declarations"} className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted">
            Annuler
          </Link>
          <button
            disabled={!available || sending || !project}
            title={!available ? "Endpoint backend non disponible" : undefined}
            className="rounded-md bg-primary px-4 py-1.5 text-sm text-primary-foreground hover:bg-afi-ocean disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? "Enregistrement…" : "Enregistrer la déclaration"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function NewDeclarationPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewDeclaration />
    </Suspense>
  );
}
