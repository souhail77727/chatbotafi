# Majed — Audit fonctionnel du dépôt (Phase 1)

Date : 28 novembre 2026. Branche d'audit : `main` (commit `d5f6098`).
Méthode : lecture de chaque fichier source (backend NestJS, frontend Next.js, schéma Prisma et
migrations, scripts), exécution des tests unitaires et contrôle de l'instance locale en marche
(`GET /health`). Les affirmations du README ont été vérifiées dans le code, pas reprises telles quelles.

Statuts utilisés : **OPÉRATIONNEL** (code présent, testé), **PARTIEL**, **ABSENT**.

## 1. État actuel en une phrase

Le dépôt contient un **assistant RAG mono-agent** solide (questions juridiques sourcées sur les
décrets 2014-1039 et 2018-416, gestion documentaire, authentification, journal), plus un unique
outil déterministe (seuils de l'article 50). Il n'existe **aucune donnée de marché**, aucun
routage, aucun assistant spécialisé, aucun moteur de délais/pénalités, aucune veille, aucun
tableau de bord portefeuille.

## 2. Architecture actuelle

```
Navigateur ── Next.js 16 (nextjs/documind-ai, port 3100) ── Bearer token ──► NestJS 11 (backend, port 3101)
   ├─ AuthModule      garde globale, rôles ADMIN / AGENT, jetons HMAC 12 h, scrypt
   ├─ ChatModule      ChatService = pipeline RAG unique (recherche → LLM → réponse + sources)
   ├─ AiModule        OpenRouter (deepseek/deepseek-chat), prompt système AFI
   ├─ DocumentsModule pdf-parse / mammoth → ChunkService (par article) → EmbeddingService
   │                  (Gemini gemini-embedding-001, 3072 dim.) → VectorService (Qdrant afi_documents)
   ├─ ToolsModule     article 50 (déterministe)
   └─ DatabaseModule  Prisma → PostgreSQL afi_chatbot
```

Instance locale au moment de l'audit : `/health` = `ok`, base OK, Qdrant 292 points
(2 décrets indexés). Tests backend : 5 suites, 32 tests, tous verts.

### Modèle de données (Prisma)

| Table | Contenu |
|---|---|
| `User` | email, nom, hash, rôle (`ADMIN`, `AGENT`), actif |
| `Document` | métadonnées de source (type, statut juridique, référence, dates, version, validation, empreinte, périmètre assistant `product`) |
| `Chunk` | passage + libellé d'article |
| `Chat` | conversation d'un utilisateur |
| `Conversation` | tour question/réponse, sources JSON, `noSource`, signalement |

Aucune table pour : marchés, ordres de service, décomptes, garanties, avenants, réceptions,
échéances, alertes, règles métier, traces d'agents, journal d'audit des actions, veille.

## 3. Fonctionnalités existantes (vérifiées dans le code)

| Fonctionnalité | Statut | Preuve |
|---|---|---|
| Authentification (login, jetons signés, expiration, comptes désactivables) | OPÉRATIONNEL | `auth.service.ts`, `auth.service.spec.ts` |
| RBAC à deux rôles, contrôlé côté backend (garde globale, `@Roles`) | OPÉRATIONNEL | `auth.guard.ts` |
| Isolement des conversations par utilisateur | OPÉRATIONNEL | `chat.service.ts#getOwnedChat`, test 403 |
| Import PDF/DOCX/TXT/MD, doublons (nom + SHA-256), métadonnées, validation, réindexation, suppression | OPÉRATIONNEL | `documents.service.ts` |
| Découpage par article (FR/AR) | OPÉRATIONNEL | `chunk.service.ts`, spec |
| Recherche sémantique Qdrant + enrichissement Postgres | OPÉRATIONNEL | `searchDocuments` |
| Q&R sourcée, étiquettes `[S1]`, hiérarchie des sources, règle anti-injection, refus sans source (LLM non appelé) | OPÉRATIONNEL | `ai.service.ts`, `chat.service.ts`, specs |
| Réponse dans la langue (FR/AR forcé ; tunisien laissé au LLM) | PARTIEL | détection arabe par proportion de caractères ; pas de détection du derja en lettres latines |
| Historique, signalement d'une réponse erronée, journal d'audit des questions (admin) | OPÉRATIONNEL | `chat.controller.ts`, page `/logs` |
| Seuils article 50 (4 catégories, bornes testées) | OPÉRATIONNEL | `tools/procedure-simplifiee.ts`, spec |
| Tableau de bord d'usage (documents, questions, signalements) | OPÉRATIONNEL | page `/dashboard` |
| Affichage RTL des messages (`dir="auto"`) | PARTIEL | messages seulement ; interface toujours en français, pas de sélecteur de langue |
| Périmètre assistant d'un document (`product`) | PARTIEL | stocké mais **jamais utilisé** au moment de la recherche |
| Métadonnées temporelles (dates d'effet, statut juridique) | PARTIEL | stockées, pas de filtre par date des faits |
| Health check | OPÉRATIONNEL | `GET /health` |

## 4. Écarts avec le cahier des charges Majed

| Exigence | État | Commentaire |
|---|---|---|
| Orchestrateur Majed, détection de langue, routage par domaine | ABSENT | `ChatService` appelle toujours la même chaîne RAG |
| Assistant Passation | PARTIEL | seuls Q&R juridique et art. 50 existent |
| Assistant Suivi d'exécution | ABSENT | aucune donnée d'exécution |
| Assistant Direction Générale | ABSENT | aucun indicateur portefeuille |
| Agent juridique (sémantique + lexical, filtres, version, contradiction) | PARTIEL | sémantique seulement ; pas de recherche lexicale par numéro d'article ; pas de filtre de validité |
| Moteur de règles (délais, échéances, pénalités, seuils) versionné | PARTIEL | art. 50 seulement, non versionné en base |
| Agent documentaire (extraction dates/montants/références, comparaison de versions) | ABSENT | extraction de texte brut uniquement |
| Agent de veille ONMP/HAICOP | ABSENT | aucune collecte |
| Agent de contrôle (permissions par ressource, journal des actions) | PARTIEL | rôles globaux ; journal limité aux questions |
| Agent analytique | ABSENT | — |
| Validation humaine des actions sensibles | PARTIEL | règle inscrite dans le prompt uniquement ; aucun mécanisme technique |
| Alertes et échéances | ABSENT | — |
| Interface trilingue, sélecteur de langue, RTL global | PARTIEL | voir §3 |
| Tests d'intégration | PARTIEL | script `e2e-smoke.mjs` (nécessite la pile réelle) ; `test/app.e2e-spec.ts` est un reste du gabarit Nest, **cassé** (attend « Hello World! ») |

## 5. Sources juridiques réellement disponibles

Vérifié dans `knowledge-base/` et dans la base : **deux textes seulement**.

1. Décret n° 2014-1039 du 13 mars 2014 (JORT n° 22, texte initial non consolidé), statut `MODIFIE`.
2. Décret gouvernemental n° 2018-416 du 11 mai 2018 (texte modificatif).

Le cahier des charges AFI (`use cas 2/CC_AFI_assistant AI vérifiée.doc`, non publié) cite en plus
des références à intégrer : version consolidée du décret, CCAG travaux et études, guides ONMP, FAQ
ONMP, notes de la Direction Générale, manuel de procédures art. 51. **Aucun de ces documents n'est
présent.** Conséquence : toute règle tirée du cahier (délais des art. 72, 101, 102, 103, 104, délai
interne de 15 jours) doit rester « à valider par l'AFI » tant que le texte consolidé n'est pas versé.

Données de marchés : le dossier `use cas 2/` contient un tableau de suivi 2026 réel (feuilles
« آجال الصفقات » et « لوحة القيادة », ~1 370 lignes). Il est confidentiel, exclu du dépôt, et **n'a
pas été importé** : son import nécessite l'accord explicite de l'AFI.

## 6. Risques de sécurité

| Risque | Gravité | État |
|---|---|---|
| Clés OpenRouter / Gemini et mot de passe Postgres présents dans l'ancien historique Git (DocuMind) | Élevée | historique non republié ; **rotation des clés toujours à faire** |
| Questions et passages envoyés à des services externes (Google, OpenRouter/DeepSeek) | Élevée pour les données de marchés | les futures données de marché ne doivent pas partir vers le LLM sans politique AFI (cahier §XI) |
| Jetons en `localStorage`, pas de limitation de débit, pas de réinitialisation de mot de passe | Moyenne | inchangé |
| Rôles globaux uniquement : un agent voit tout document | Moyenne | à compléter par des permissions par marché |
| Pas de validation de schéma des entrées (DTO) | Moyenne | validations manuelles dans les services |
| `GET /documents/search` ouvert à tout utilisateur connecté (renvoie le texte des passages) | Faible | acceptable tant que la base ne contient que des textes publics |
| Règles d'interdiction (attribuer, signer, payer) seulement dans le prompt | Moyenne | à rendre techniques |

## 7. Problèmes techniques et dépendances

- `test/app.e2e-spec.ts` échoue (gabarit). Le lint strict backend signale 47 erreurs `no-unsafe-*` préexistantes.
- `backend/generated/prisma` est un reste non utilisé (le client vient de `@prisma/client`).
- `groq-sdk` est installé mais non utilisé.
- OpenRouter était à court de crédits (HTTP 402) en fin de MVP : les réponses générées peuvent échouer. **Blocage externe connu**, pas un bogue.
- Qdrant tourne dans Docker Desktop (`afi-qdrant`, volume `afi_qdrant_storage`) : ne jamais réinitialiser Docker.
- Port 3001 occupé par une autre application : la pile utilise 3101/3100.
- Pas de bibliothèque Excel dans le projet : un import de tableaux de suivi passera par un format JSON/CSV.

## 8. Architecture cible (résumé — détail dans `MAJED_MULTI_AGENT_ARCHITECTURE.md`)

```
Utilisateur ─► Majed Orchestrator (langue, rôle, domaine, routage, fusion, trace)
                 ├─ Assistant Passation ─────┐
                 ├─ Assistant Suivi d'exécution ├─► agents techniques partagés :
                 └─ Assistant Direction Générale┘   Legal RAG · Rules Engine · Document Intelligence
                                                    Analytics · Monitoring · Security & Audit
```

Principe : chaque agent est un service NestJS avec des entrées/sorties typées et des outils
autorisés. Le LLM n'est appelé que par l'agent juridique (rédaction d'une réponse à partir de
passages retrouvés). Routage, calculs, indicateurs, permissions et alertes sont déterministes.

## 9. Plan d'implémentation

| Lot | Contenu | Dépend de |
|---|---|---|
| 1 | Contrats communs, détecteur de langue (FR/AR/derja), routeur d'intentions, orchestrateur, trace `AgentRun`, `POST /majed/ask` (et `/chat` conservé) | — |
| 2 | Trois assistants métier branchés sur les agents | 1, 3 |
| 3 | Agent juridique (hybride sémantique + lexical, filtre par périmètre et par date), Rules Engine versionné (art. 50, délais, pénalités contractuelles), agent documentaire (extraction, comparaison) | 1 |
| 4 | Modèle de données des marchés (migration additive), agent analytique, agent de veille (collecte HTTP réelle + empreinte), agent de contrôle (permissions par marché, `AuditLog`) | 1 |
| 5 | Frontend : sélecteur d'assistant et de langue, RTL global, panneau de traitement, pages Marchés, Direction Générale, Alertes, Veille, Validations | 2–4 |
| 6 | Demandes de validation humaine, alertes persistées, tests unitaires et d'intégration, documentation | tout |

Ordre adapté : le lot 3 (agents techniques) est construit avant le lot 2, parce que les assistants
ne font qu'orchestrer ces agents ; et le modèle de données (lot 4) est nécessaire avant l'agent
analytique et l'assistant Exécution.

## 10. Risques et dépendances externes

1. **Données de marchés** : aucune dans l'application. Un jeu de démonstration fictif, marqué
   « DÉMO » et désactivable, sert aux tests ; l'import du tableau réel attend l'accord de l'AFI.
2. **Textes** : version consolidée du décret, CCAG, notes DG, manuel art. 51 à fournir et valider.
3. **Paramètres de pénalités** : propres à chaque marché (taux, plafond, base) ; jamais codés en dur.
4. **Jours fériés officiels** : nécessaires au calcul en jours ouvrables ; à fournir par l'AFI.
5. **Veille** : la collecte du portail `marchespublics.gov.tn` dépend de son accessibilité et de
   sa structure HTML ; aucune API officielle n'est connue.
6. **Fournisseurs IA** : politique de confidentialité AFI non encore définie.
7. **Mascotte** : l'image « Captain Majed » fournie est une œuvre protégée (Captain Tsubasa). Elle
   n'est pas intégrée ; l'interface utilise le logo AFI et le nom « Majed ».
