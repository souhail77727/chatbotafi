# Majed — Assistant IA multi-agents pour les marchés publics (AFI)

Majed accompagne le cycle de vie des marchés publics de l'Agence Foncière Industrielle :
questions réglementaires sourcées, calculs déterministes de délais, seuils et pénalités, suivi de
l'exécution et pilotage du portefeuille par la Direction Générale. Il répond en français, en arabe
et en tunisien.

> **Statut :** prototype technique. Ce dépôt n'est ni une publication officielle de l'AFI, ni une
> validation ou une mise en production par celle-ci. Majed est un outil d'assistance : il
> n'attribue, n'élimine, n'approuve, ne signe, ne notifie, ne paie et ne modifie aucun contrat.

Documentation détaillée :

- [`docs/MAJED_FUNCTIONAL_AUDIT.md`](docs/MAJED_FUNCTIONAL_AUDIT.md) — audit de départ
- [`docs/MAJED_MULTI_AGENT_ARCHITECTURE.md`](docs/MAJED_MULTI_AGENT_ARCHITECTURE.md) — architecture, contrats, routage, permissions, RAG
- [`docs/MAJED_AGENT_CATALOG.md`](docs/MAJED_AGENT_CATALOG.md) — chaque agent, ses outils, limites, tests et statut
- [`docs/MAJED_RAPPORT_FINAL.md`](docs/MAJED_RAPPORT_FINAL.md) — rapport final et procédures de test

## Architecture

```
Utilisateur ─► Majed Orchestrator (langue, rôle, intention, routage, fusion, trace)
                 ├─ Assistant Passation ──────────┐
                 ├─ Assistant Suivi d'exécution ──┼─► Agent juridique (Qdrant + lexical + LLM)
                 └─ Assistant Direction Générale ─┘   Moteur de règles (fonctions pures, versionné)
                                                      Agent documentaire · Agent analytique
                                                      Agent de veille · Agent de contrôle et d'audit
```

| Composant | Technologie |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript (FR / AR / TN, RTL) |
| Backend | NestJS 11 (`backend/src/majed/` pour le multi-agents) |
| Base de données | PostgreSQL, Prisma |
| Base vectorielle | Qdrant |
| Embeddings | Gemini `gemini-embedding-001` |
| Génération | OpenRouter (agent juridique uniquement) |

## Installation

Prérequis : Node.js 20+, PostgreSQL, Docker Desktop (Qdrant), clés Gemini et OpenRouter.

```bash
docker compose up -d qdrant
cd backend && npm install
cp .env.example .env        # renseigner les valeurs (jamais dans Git)
npx prisma migrate deploy   # migrations additives, dont 20261128180000_majed_multi_agent
npm run build && npm run start:prod
cd ../nextjs/documind-ai && npm install && npm run dev
```

Démarrage rapide sous Windows : `powershell -ExecutionPolicy Bypass -File .\start-afi.ps1`
(API 3101, site 3100). Ne jamais réinitialiser Docker Desktop : le volume Qdrant contient l'index.

Comptes : `AFI_USER_PASSWORD=... npm run user:create -- <email> "<nom>" <ROLE> [direction]`, avec
`ROLE` = `ADMIN`, `AGENT`, `DIRECTION`, `MARCHES`, `EXECUTION` ou `FINANCE`.

Données de démonstration **fictives** (références `DEMO-…`, `isDemo = true`) :
`npm run demo:seed` (création) / `npm run demo:seed -- --remove` (suppression).

### Variables d'environnement (voir `backend/.env.example`)

`DATABASE_URL`, `AUTH_SECRET`, `PORT`, `FRONTEND_URL`, `GEMINI_API_KEY`, `EMBEDDING_MODEL`,
`EMBEDDING_DIMENSIONS`, `OPENROUTER_API_KEY`, `LLM_MODEL`, `LLM_BASE_URL`, `QDRANT_URL`,
`QDRANT_API_KEY`, `QDRANT_COLLECTION`, `RAG_TOP_K`, `RAG_SCORE_THRESHOLD`, `AFI_ASSISTANT_NAME`,
`AFI_ESCALATION_CONTACT`, `MONITORING_INTERVAL_HOURS` (0 = veille à la demande uniquement).
Frontend : `NEXT_PUBLIC_API_URL`.

## APIs principales

| Route | Rôle |
|---|---|
| `POST /chat`, `POST /majed/ask` | orchestrateur (contrat `/chat` inchangé, champs `majed` ajoutés) |
| `GET /majed/assistants` | catalogue et capacités de l'utilisateur |
| `GET /rules`, `POST /rules/compute`, `POST /rules/:code/validate`, `/rules/holidays` | moteur de règles |
| `GET/POST /marches`, `/marches/:id`, `/marches/:id/{ordres-service,decomptes,garanties,avenants,receptions}`, `/marches/import` | données des marchés |
| `GET /analytics/{dashboard,late,risks,finance,deadlines}` | indicateurs |
| `GET /alerts`, `POST /alerts/refresh`, `POST /alerts/:id/ack` | alertes |
| `GET/POST /monitoring/...` | veille (admin) |
| `GET/POST /validations`, `POST /validations/:id/decide` | validation humaine |
| `GET /audit/logs`, `GET /majed/runs` | journaux (admin) |

Les routes existantes (`/auth`, `/documents`, `/tools`, `/chat/*`, `/health`) sont conservées.

## Guide utilisateur

1. **Assistant Majed** : posez votre question ; choisissez éventuellement l'assistant (Passation,
   Suivi d'exécution, Direction Générale). Sous chaque réponse : assistant et intention retenus,
   calculs détaillés avec leur fondement et leur statut de validation AFI, informations manquantes,
   points de vigilance, sources citées et trace des agents appelés.
2. **Marchés** : saisie et consultation des marchés de votre périmètre, OS, décomptes, garanties.
3. **Direction Générale** : indicateurs, retards, risques, engagements, échéances.
4. **Alertes**, **Validations**, **Outils de calcul** (art. 50, délais, comparaison des offres),
   **Veille ONMP** et **Journal d'audit** (administrateur).
5. Langue de l'interface : sélecteur en haut ; l'arabe et le tunisien passent l'interface en RTL.

## Tests

```bash
cd backend
npm test                 # 133 tests unitaires (routage, règles, agents, orchestrateur)
npm run test:e2e         # 8 tests d'intégration HTTP (application Nest complète, services externes simulés)
node scripts/e2e-smoke.mjs http://localhost:3101   # fumée contre la pile réelle
```

## Limites connues

- Base juridique : deux décrets seulement (texte 2014 non consolidé + décret 2018-416). CCAG,
  version consolidée, guides ONMP, notes DG et manuel art. 51 sont à fournir et valider.
- Toutes les règles sont « à valider par l'AFI » tant qu'un administrateur ne les a pas validées ;
  deux règles sont bloquées faute de source.
- Aucune donnée réelle de marché n'est chargée ; le tableau de suivi 2026 de l'AFI n'a pas été importé.
- Veille : le portail `marchespublics.gov.tn` présente un certificat TLS expiré (28/11/2026).
- Interface : libellés traduits pour la navigation et l'assistant ; les pages de gestion restent en
  français. Les étapes de calcul sont rédigées en français.
- Pas d'OCR, pas de SSO AFI, jetons en `localStorage`, pas de limitation de débit.
- Les questions et passages juridiques sont envoyés à Google (embeddings) et à OpenRouter ; les
  données de marchés ne sont jamais envoyées au LLM, mais la politique AFI reste à définir.

## Sécurité

Ne jamais publier les fichiers `.env*`. Les documents récupérés sont traités comme des données,
jamais comme des instructions. Les autorisations sont vérifiées côté backend et chaque refus est
journalisé.
