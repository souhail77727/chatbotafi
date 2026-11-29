"use client";

import { useEffect, useState } from "react";
import { apiRequest, errorMessage } from "@/lib/api";
import { ErrorNote, Loading, Section, Tag } from "@/components/ui/states";
import { ROLE_LABELS, type SessionUser } from "@/lib/types";

const CAPABILITY_LABELS: Record<string, string> = {
  LEGAL_QA: "Questions juridiques et réglementaires à Majed",
  RULES_COMPUTE: "Calculs de délais et de seuils",
  MARCHES_READ: "Consultation des projets de son périmètre",
  MARCHES_READ_ALL: "Consultation de tous les projets",
  MARCHES_WRITE: "Saisie des données de projet",
  DECOMPTES_WRITE: "Saisie des décomptes",
  PORTFOLIO: "Pilotage du portefeuille (Direction Générale)",
  ALERTS_READ: "Consultation des alertes",
  MONITORING: "Veille réglementaire",
  KNOWLEDGE_ADMIN: "Gestion de la base documentaire officielle",
  AUDIT_READ: "Journal d'audit",
  RULES_VALIDATE: "Validation des règles du moteur",
  VALIDATION_REQUEST: "Demandes de validation humaine",
};

export default function ProfilePage() {
  const [me, setMe] = useState<SessionUser | null>(null);
  const [caps, setCaps] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<SessionUser>("/auth/me").then(setMe).catch((e) => setError(errorMessage(e)));
    apiRequest<{ capabilities?: string[] }>("/majed/assistants")
      .then((r) => setCaps(r.capabilities ?? []))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <ErrorNote message={error} />;
  if (!me) return <Loading />;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Section title="Identité">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-muted-foreground">Nom</dt><dd>{me.name}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Adresse</dt><dd>{me.email}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Rôle</dt><dd>{ROLE_LABELS[me.role] ?? me.role}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Direction / périmètre</dt><dd>{me.direction ?? "—"}</dd></div>
        </dl>
      </Section>
      <Section title="Droits accordés par le backend">
        {!caps ? (
          <Loading />
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {caps.map((c) => (
              <li key={c}><Tag tone="info">{CAPABILITY_LABELS[c] ?? c}</Tag></li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Les droits sont appliqués par le backend ; l&apos;interface masque seulement ce qui vous serait refusé. Pour une modification,
          contactez l&apos;administrateur.
        </p>
      </Section>
    </div>
  );
}
