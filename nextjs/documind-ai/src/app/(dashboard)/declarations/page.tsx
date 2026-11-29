"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { Empty, ErrorNote, Loading, PendingBackend, Tag } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { dateTime, day, DECLARERS, probeDeclarations, PROJECT_TYPE_LABELS, type Declaration, type Probe } from "@/lib/operations";

const TIMING = {
  AVANT_ECHEANCE: { label: "Avant l'échéance", tone: "ok" },
  APRES_ECHEANCE: { label: "Après l'échéance", tone: "warn" },
  SANS_ECHEANCE: { label: "Échéance non renseignée", tone: "neutral" },
} as const;

export default function DeclarationsPage() {
  const { user } = useSession();
  const [res, setRes] = useState<Probe<Declaration[]> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    probeDeclarations(200).then(setRes).catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Travaux constatés réalisés par les agents AFI, partagés avec tous les agents autorisés dès leur enregistrement. Une déclaration
          n&apos;est pas une validation administrative.
        </p>
        {user && DECLARERS.includes(user.role) && (
          <Link href="/declarations/nouvelle" className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground">
            <Plus className="h-4 w-4" /> Nouvelle déclaration
          </Link>
        )}
      </div>

      {error && <ErrorNote message={error} />}
      {!res && !error ? (
        <Loading />
      ) : res && !res.available ? (
        <PendingBackend title="Historique des déclarations" endpoint={res.endpoint}>
          Une fois l&apos;endpoint disponible, cette page liste les déclarations (projet, jalon, déclarant, dates, position par rapport à
          l&apos;échéance) et Majed peut les citer dans ses réponses.
        </PendingBackend>
      ) : res && res.available && res.data.length === 0 ? (
        <Empty>Aucune déclaration enregistrée.</Empty>
      ) : res && res.available ? (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">Projet</th>
                <th className="px-3 py-2 text-start font-medium">Jalon / travail</th>
                <th className="px-3 py-2 text-start font-medium">Constaté le</th>
                <th className="px-3 py-2 text-start font-medium">Déclarant</th>
                <th className="px-3 py-2 text-start font-medium">Position</th>
                <th className="px-3 py-2 text-start font-medium">Enregistré</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {res.data.map((d) => (
                <tr key={d.id}>
                  <td className="px-3 py-2">
                    <Link href={`/marches/${d.projectId}`} className="font-medium text-afi-ocean hover:underline">{d.projectReference}</Link>
                    <p className="text-[11px] text-muted-foreground">{PROJECT_TYPE_LABELS[d.projectType]}</p>
                  </td>
                  <td className="px-3 py-2" dir="auto">
                    {d.milestoneLabel ?? "—"}
                    <p className="text-xs text-muted-foreground">{d.description}</p>
                  </td>
                  <td className="px-3 py-2 text-xs">{day(d.observedAt)}</td>
                  <td className="px-3 py-2 text-xs">{d.declaredBy.name}</td>
                  <td className="px-3 py-2">{d.timing ? <Tag tone={TIMING[d.timing].tone}>{TIMING[d.timing].label}</Tag> : "—"}</td>
                  <td className="px-3 py-2 text-xs">{dateTime(d.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
