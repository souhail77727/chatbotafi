# Majed — Architecture multi-agents (Phase 2)

Date : 28 novembre 2026. S'appuie sur `MAJED_FUNCTIONAL_AUDIT.md`.

## 1. Principes

1. **Un agent = une responsabilité, des outils, des limites.** Aucun agent « décoratif » qui
   rappelle le même LLM avec un autre prompt. Dans Majed, **seul l'agent juridique appelle le LLM**,
   et uniquement pour rédiger une réponse à partir de passages retrouvés.
2. **Déterministe d'abord.** Langue, routage, permissions, calculs, indicateurs, alertes et veille
   sont du code testé. Le résultat est reproductible et vérifiable.
3. **Aucune action à effet juridique, financier ou administratif.** Majed prépare, calcule,
   compare, signale et rédige des projets. Il peut créer une *demande de validation* ; seule une
   personne habilitée la tranche, par un endpoint distinct, et cette décision n'exécute rien hors
   de l'application.
4. **Les données manquantes sont signalées, jamais inventées.** Chaque résultat porte une liste
   `missing` et des `warnings`.
5. **Réutilisation de l'existant.** `DocumentsService`, `AiService`, `ChunkService`,
   `EmbeddingService`, `VectorService`, `AuthGuard`, `checkArticle50` et `/chat` sont conservés.

## 2. Vue d'ensemble

```
                         POST /majed/ask   (POST /chat conservé : même orchestrateur)
                                   │
                    ┌──────────────▼───────────────┐
                    │      MajedOrchestrator       │
                    │ 1. LanguageDetector (fr/ar/tn)│
                    │ 2. SecurityAgent.authorize    │
                    │ 3. IntentRouter → domaine     │
                    │ 4. garde-fou actions réservées│
                    │ 5. appel de l'assistant       │
                    │ 6. fusion + trace AgentRun    │
                    └──┬───────────┬────────────┬──┘
          ┌────────────▼──┐ ┌──────▼───────┐ ┌──▼──────────────┐
          │ PassationAsst │ │ ExecutionAsst│ │ DirectionAsst    │
          └──┬──────┬─────┘ └─┬────┬────┬──┘ └──┬─────┬─────────┘
             │      │         │    │    │       │     │
   ┌─────────▼┐ ┌───▼──────┐ ┌▼────▼┐ ┌─▼──────┐ ┌▼─────▼───┐ ┌──────────┐ ┌───────────┐
   │ LegalRag │ │RulesEngine│ │DocInt│ │Analytics│ │Security │ │Monitoring│ │ Prisma/   │
   │ (Qdrant+ │ │(pur, testé│ │(regex│ │(Prisma) │ │& Audit  │ │(HTTP +   │ │ Qdrant    │
   │ lexical+ │ │ versionné)│ │ +diff│ │         │ │         │ │ empreinte│ │           │
   │ LLM)     │ └───────────┘ └──────┘ └─────────┘ └─────────┘ └──────────┘ └───────────┘
   └──────────┘
```

Arborescence backend : `backend/src/majed/`

```
majed/
  contracts/        types communs (AgentContext, AgentResult, Intent, Domain…)
  orchestrator/     language-detector.ts, intent-router.ts, majed.orchestrator.ts, majed.controller.ts
  assistants/       passation.assistant.ts, execution.assistant.ts, direction.assistant.ts
  agents/
    legal/          legal-rag.agent.ts
    rules/          rules-engine.ts (fonctions pures), rule-registry.ts, calendar.ts, rules.service.ts
    documents/      document-intelligence.agent.ts
    analytics/      analytics.agent.ts
    monitoring/     monitoring.agent.ts
    security/       security.agent.ts, permissions.ts
  marches/          CRUD lecture + saisie des données de marchés (OS, décomptes, garanties…)
  validations/      demandes de validation humaine
  majed.module.ts
```

## 3. Contrats communs

```ts
type Language = 'fr' | 'ar' | 'tn';
type Domain   = 'PASSATION' | 'EXECUTION' | 'DIRECTION' | 'GENERAL';

interface AgentContext {
  user: AuthUser;              // id, rôle, direction
  language: Language;
  question: string;
  chatId?: number;
  marcheId?: number;           // marché explicitement sélectionné ou détecté (référence)
  assistantHint?: Domain;      // choix de l'utilisateur dans l'interface
  trace: AgentTraceStep[];     // chaque agent y ajoute son étape
}

interface AgentResult {
  status: 'OK' | 'NEED_INFO' | 'NO_SOURCE' | 'FORBIDDEN' | 'BLOCKED_ACTION' | 'ERROR';
  domain: Domain;
  assistant: string;           // « Assistant Passation »…
  intent: Intent;
  answer: string;              // texte rendu à l'utilisateur, dans sa langue
  sources: AnswerSource[];     // passages juridiques (format existant de /chat)
  calculations: Calculation[]; // { rule, ruleVersion, inputs, steps, result, source, warnings }
  data?: unknown;              // tableaux (marchés en retard, KPI…)
  missing: string[];           // informations manquantes
  warnings: string[];
  humanValidation?: { required: true; reason: string; validationRequestId?: number };
  agents: string[];            // agents réellement appelés
}

interface AgentTraceStep { agent: string; action: string; ms: number; ok: boolean; detail?: string }
```

Chaque agent technique expose des méthodes typées (pas de texte libre entre agents). Exemple :
`RulesService.computeDeadline(ruleCode, trigger: Date, opts) → Calculation`.

## 4. Logique de routage (IntentRouter)

Routage **déterministe à base de règles lexicales pondérées**, en français, arabe et derja
(lettres arabes et latines). Étapes :

1. Normalisation (minuscules, accents retirés, chiffres arabes-indiens convertis).
2. Détection d'**action réservée** (attribuer, signer, notifier officiellement, payer, approuver,
   éliminer définitivement, résilier, modifier le contrat, valider un décompte…) dans la forme
   impérative ou de demande (« attribue le marché », « وقّع », « خلّص »). Résultat `BLOCKED_ACTION` :
   Majed explique la limite, propose ce qu'il peut préparer et, si l'utilisateur le demande,
   ouvre une demande de validation humaine.
3. Score par intention (mots-clés + bonus si un numéro de marché est présent).
4. Le choix d'assistant fait par l'utilisateur (`assistantHint`) l'emporte sur le domaine, sauf
   si l'intention appartient clairement à un autre domaine : Majed le signale.
5. Score insuffisant → intention `LEGAL_QA` (question juridique générale) si la question
   ressemble à une question ; sinon `CLARIFY` (Majed demande une précision).

| Intention | Domaine | Agents |
|---|---|---|
| `LEGAL_QA` | selon le sujet | LegalRag |
| `THRESHOLD_CHECK` (art. 50) | PASSATION | RulesEngine (+ DocInt pour extraire montant et nature) |
| `PROCEDURE_DEADLINE` (convocation art. 51/58, avis art. 72) | PASSATION | RulesEngine, LegalRag |
| `DOSSIER_CHECKLIST` | PASSATION | DocInt, LegalRag (règles des art. 29-30) |
| `OFFER_COMPARISON` | PASSATION | DocInt (contrôles arithmétiques sur un tableau fourni) |
| `EXECUTION_STATUS` / `DELAY_CHECK` | EXECUTION | Analytics, RulesEngine |
| `PENALTY_CALC` | EXECUTION | RulesEngine, LegalRag (clause), Analytics (données) |
| `PAYMENT_DEADLINE` (art. 101-103) | EXECUTION | RulesEngine, LegalRag |
| `FINAL_SETTLEMENT` (art. 104) | EXECUTION | RulesEngine, LegalRag |
| `GUARANTEE_ALERTS` | EXECUTION | Analytics |
| `PORTFOLIO_LATE`, `PORTFOLIO_RISK`, `PORTFOLIO_SUMMARY`, `PORTFOLIO_FINANCE`, `PORTFOLIO_DEADLINES` | DIRECTION | Analytics, Security |
| `CLARIFY` | GENERAL | — |

## 5. Responsabilités des agents

| Agent | Entrées | Sorties | Outils autorisés | Limites |
|---|---|---|---|---|
| **Orchestrateur** | question, rôle, choix d'assistant | `AgentResult` + trace | tous les assistants, LanguageDetector, IntentRouter, SecurityAgent | ne calcule rien lui-même, ne répond pas sans assistant |
| **Passation** | contexte, intention | résultat de domaine | LegalRag, RulesEngine, DocInt, Validations (création de demande) | aucune attribution, élimination, approbation, notification |
| **Exécution** | contexte, marché | calculs de délais/pénalités, statut | RulesEngine, Analytics, LegalRag, DocInt | n'approuve pas un décompte, ne prononce pas de réception, ne paie pas |
| **Direction Générale** | contexte, périmètre de l'utilisateur | KPI, listes, synthèse | Analytics, Security | n'invente aucun indicateur ; affiche la définition de chaque KPI |
| **Legal RAG** | question, domaine, date des faits | passages + réponse rédigée | DocumentsService (Qdrant), recherche lexicale Postgres, AiService | ne répond pas sans passage ; documents = données |
| **Rules Engine** | code de règle, déclencheur, paramètres | `Calculation` | fonctions pures, registre versionné, jours fériés | aucune valeur non sourcée ; statut de validation affiché |
| **Document Intelligence** | texte (document indexé ou saisi) | dates, montants, références, articles, clauses, diff | ChunkService, Prisma (lecture) | formats PDF/DOCX/TXT/MD ; pas d'OCR |
| **Analytics** | filtres, périmètre | agrégats, listes | Prisma (lecture) | données réellement saisies uniquement |
| **Monitoring** | sources surveillées | instantanés, changements, alertes | HTTP GET, SHA-256, Prisma | collecte à la demande ou planifiée ; pas de « temps réel » |
| **Security & Audit** | utilisateur, action, ressource | autorisé/refusé, journal | Prisma | décide côté backend ; trace les refus |

## 6. Workflows exécutables

**Pénalité (exemple 1).** « Calcule la pénalité de retard du marché AO-12/2026 »
→ langue `fr` → intention `PENALTY_CALC` → Exécution → Security vérifie l'accès au marché →
Analytics charge le marché, ses OS (démarrage, arrêts, reprises, prolongations), avenants (jours),
réceptions → RulesEngine `EXECUTION_END_DATE` puis `PENALTY_DELAY` avec les paramètres
**du marché** (taux journalier, base, plafond, clause source) → si un paramètre manque :
`NEED_INFO` avec la liste → LegalRag cherche « pénalités de retard » pour joindre les sources →
réponse : calcul détaillé, hypothèses, sources, « à valider par le service habilité ».

**Marchés en retard (exemple 2).** « Quels marchés sont en retard ? » → `PORTFOLIO_LATE` →
Direction → Security restreint au périmètre de l'utilisateur → Analytics calcule pour chaque
marché en exécution la date de fin contractuelle (RulesEngine) et l'écart avec aujourd'hui ou
la réception provisoire → tableau trié + justification par marché.

**Question juridique (exemple 3).** « Quel est le délai d'avis de la commission de contrôle ? »
→ `LEGAL_QA`, domaine Passation → LegalRag : recherche hybride (vecteurs + numéro d'article
cité), filtre de statut, génération LLM → réponse sourcée `[S1]`.

## 7. Modèle de données (migration additive `20261128180000_majed_multi_agent`)

Aucune table existante supprimée ni colonne renommée. Ajouts :

| Table | Rôle |
|---|---|
| `User.direction` | rattachement (périmètre Direction) |
| `Conversation.assistant / intent / language / agentRun` | traçabilité du routage |
| `Marche` | référence, objet, nature, procédure, statut, direction, montants, titulaire, dates, délai d'exécution et unité, paramètres de pénalité **avec leur clause source**, avancement, `isDemo` |
| `MarcheAccess` | permissions par marché |
| `OrdreService` | OS (démarrage, arrêt, reprise, prolongation), date, pièce, validé |
| `Avenant` | objet, montant, jours, statut (PROJET/APPROUVE) |
| `Decompte` | numéro, type, montant, dates de dépôt/constatation/paiement, statut **déclaré** |
| `Garantie` | type, montant, échéance, statut |
| `Reception` | provisoire/définitive, date, réserves |
| `PublicHoliday` | jours fériés officiels (saisis par l'administrateur) |
| `RuleValidation` | validation par l'AFI d'une règle (code + version) |
| `Alert` | alerte persistée (clé unique, gravité, fondement JSON, statut) |
| `ValidationRequest` | demande de validation humaine (type, brouillon, statut, décideur) |
| `AgentRun` | trace d'une orchestration |
| `AuditLog` | journal des actions et refus |
| `WatchSource`, `WatchSnapshot` | veille : sources, instantanés, empreintes, changements |

## 8. APIs

| Méthode | Route | Rôles | Rôle |
|---|---|---|---|
| POST | `/majed/ask` | tous | orchestrateur ; corps `{ message, chatId?, assistant?, marcheId?, language? }` |
| POST | `/chat` | tous | **inchangé côté contrat**, passe désormais par l'orchestrateur (champs ajoutés) |
| GET | `/majed/assistants` | tous | catalogue des assistants et agents |
| GET | `/majed/runs` | ADMIN | traces d'orchestration |
| GET | `/marches`, `/marches/:id` | selon périmètre | liste / détail avec échéances calculées |
| POST | `/marches`, `/marches/:id/{ordres-service,decomptes,garanties,avenants,receptions}` | ADMIN, MARCHES, EXECUTION | saisie des données (pas une décision) |
| POST | `/marches/import` | ADMIN | import JSON |
| GET | `/rules`, POST `/rules/compute`, POST `/rules/:code/validate` | tous / ADMIN | registre, calcul, validation AFI |
| GET/POST | `/rules/holidays` | tous / ADMIN | jours fériés |
| GET | `/analytics/dashboard`, `/analytics/late`, `/analytics/risks`, `/analytics/finance` | DIRECTION, ADMIN (+ périmètre) | indicateurs |
| GET/POST | `/alerts`, `/alerts/refresh`, `/alerts/:id/ack` | selon périmètre | alertes |
| GET/POST | `/monitoring/sources`, `/monitoring/check`, `/monitoring/snapshots` | ADMIN | veille |
| POST | `/documents/:id/extract`, `/documents/compare` | tous | agent documentaire |
| GET/POST | `/validations`, `/validations/:id/decide` | selon rôle | validation humaine |
| GET | `/audit/logs` | ADMIN | journal des actions |

## 9. Permissions

Rôles : `ADMIN` (administrateur juridique), `AGENT` (consultation juridique), `MARCHES`
(service des marchés / passation), `EXECUTION` (direction technique), `FINANCE` (direction
financière), `DIRECTION` (Direction Générale). Les rôles `ADMIN` et `AGENT` existants restent.

| Capacité | ADMIN | DIRECTION | MARCHES | EXECUTION | FINANCE | AGENT |
|---|---|---|---|---|---|---|
| Q&R juridique, art. 50, délais réglementaires | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Voir les marchés | tous | tous | périmètre | périmètre | périmètre | — |
| Saisir des données de marché | ✓ | — | ✓ | ✓ | décomptes | — |
| Tableau de bord portefeuille | ✓ | ✓ | — | — | — | — |
| Décider une demande de validation | ✓ (règles) | ✓ | selon type | selon type | paiements | — |
| Veille, base documentaire, journal | ✓ | — | — | — | — | — |

« Périmètre » = marchés de la direction de l'utilisateur, ou marchés qui lui sont affectés
(`MarcheAccess`). Toutes les vérifications sont faites dans `SecurityAgent` côté backend ; chaque
refus est écrit dans `AuditLog`.

## 10. Stratégie RAG

- **Hybride** : recherche vectorielle Qdrant (existante) + recherche lexicale Postgres quand la
  question cite un article (`art. 104`, `الفصل 104`) ; fusion par chunk, le passage cité
  explicitement est placé en tête.
- **Filtre de périmètre** : le champ `product` (Passation / Exécution / DG / Général) existant est
  utilisé pour favoriser les documents du domaine (bonus de score, pas d'exclusion).
- **Statut et date** : passages de textes `ABROGE` ou `REMPLACE` écartés, sauf si la question
  porte sur une date des faits antérieure ; `effectiveAt` comparé à la date des faits si fournie.
- **Sans passage** : réponse fixe, LLM non appelé (comportement existant conservé).
- **Contradictions** : deux passages du même article dans deux textes différents → avertissement.
- Les passages restent des données : règle anti-injection conservée dans le prompt.

## 11. Stratégie de tests

| Niveau | Contenu |
|---|---|
| Unitaires purs | calendrier (jours ouvrables, fériés), toutes les règles du registre aux bornes, pénalités (plafond, suspensions, prolongations), art. 104 (90 j / 20 j avec déclencheurs distincts) |
| Unitaires agents | détecteur de langue (FR, AR, derja arabe et latin, mixte), routeur (chaque intention, ambiguïté, action réservée), sécurité (matrice rôle × capacité, périmètre), documentaire (extraction, diff), analytique (retards, KPI sur données simulées), veille (changement / pas de changement / erreur HTTP) |
| Orchestrateur | routage vers le bon assistant, erreurs d'outil, sources absentes, permission insuffisante, données manquantes, validation humaine |
| Intégration | `test/majed.e2e-spec.ts` : application Nest complète, base Prisma simulée, appels HTTP réels avec jetons |
| Fumée | `scripts/e2e-smoke.mjs` étendu, contre la pile réelle |
