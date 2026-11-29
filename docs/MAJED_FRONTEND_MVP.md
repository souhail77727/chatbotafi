# Majed — Frontend MVP (audit, implémentation, contrats manquants)

Branche locale `feature/majed-multi-agent` (non poussée). Périmètre : **frontend uniquement**
(`nextjs/documind-ai`). Aucun fichier du backend NestJS, du schéma Prisma ni des migrations n'a été modifié.

## 1. Architecture existante découverte

| Élément | Constat |
|---|---|
| Framework | Next.js 16.2 (App Router, Turbopack), React 19.2, TypeScript, Tailwind 4, shadcn, lucide-react, react-markdown |
| Design system | Jetons AFI dans `src/app/globals.css` (charte graphique 2023 : bleu profond, océan, ciel, vert, surfaces mist/sage) |
| Auth | `POST /auth/login` → jeton Bearer en `localStorage` (`afi_session`), `SessionProvider`, redirection `MainLayout`, garde globale backend |
| Client API | `src/lib/api.ts` (`apiRequest`, messages d'erreur FR, déconnexion sur 401) |
| i18n | `LanguageProvider` FR / العربية / تونسي (RTL) ; Majed répond dans la langue de la question |
| Rôles backend | `ADMIN` (= Super Admin / administrateur juridique), `DIRECTION` (= Admin Expert DG), `MARCHES`, `EXECUTION`, `FINANCE` (agents AFI opérationnels), `AGENT` (questions seules). Capacités dans `backend/src/majed/agents/security/permissions.ts`, périmètre par marché (`MarcheAccess` ou direction) |
| Majed | `POST /chat` → `MajedOrchestrator` (détection de langue, routage d'intention, assistants Passation / Exécution / Direction, RAG juridique, moteur de règles, sécurité, journal `AgentRun`). Accepte `marcheId` (contexte projet) |
| Données opérationnelles | `Marche` + OS, avenants, décomptes, garanties, réceptions ; `Alert` persistées (`POST /alerts/refresh`) ; échéances calculées `GET /analytics/deadlines` ; validations humaines |

## 2. Fonctions existantes préservées

Assistant conversationnel multilingue et sélection d'assistant (automatique, Passation, Exécution, DG) ; sources citées
(`SourceCard`, statut juridique, validation AFI, lien officiel) ; panneau Majed (agents, calculs versionnés, données
manquantes, validation humaine requise) ; signalement de réponse ; historique des conversations ; base documentaire
(upload, validation, réindexation, suppression — ADMIN) ; pages Direction, Validations, Outils, Veille, Journal ;
saisie d'un marché et d'ordres de service ; recalcul des alertes. Aucune route n'a été supprimée.

## 3. Correspondance des rôles demandés

| Rôle du cahier MVP | Rôle backend | Navigation |
|---|---|---|
| Super Admin | `ADMIN` | tout, dont gestion de la base, veille, journal |
| Agent AFI | `MARCHES`, `EXECUTION`, `FINANCE` | tableau de bord, projets, déclarations, alertes, validations, Majed, base (lecture) |
| Admin Expert DG | `DIRECTION` | pilotage DG + suivi (lecture de tout le portefeuille) |
| (existant) | `AGENT` | Majed, outils, base en lecture, profil |

Aucun rôle ni permission nouvelle n'a été inventé. L'affectation de tâches / la charge des agents n'existent pas côté backend :
non implémentées.

## 4. Pages et composants

Nouvelles pages : `/declarations`, `/declarations/nouvelle`, `/profil`.
Pages refondues : `/dashboard` (tableau de bord opérationnel selon le rôle), `/marches` (projets : onglets Tous /
Entrepreneurs / Investisseurs, filtres), `/marches/[id]` (détail projet : jalons, échéances, alertes actives et résolues,
déclarations, historique chronologique, bouton « Demander à Majed »), `/alertes` (filtres statut / gravité / projet,
historique des alertes résolues, hiérarchie Critique / Attention / Information), `/documents` (sections, recherche, filtre
d'indexation, actualisation automatique pendant l'indexation, fiche de métadonnées), `/chat` (contexte projet, question
pré-remplie, provenance de la réponse).

Nouveaux modules : `src/lib/operations.ts` (couche de données opérationnelles typée + sonde des contrats manquants),
`src/components/ui/states.tsx` (chargement, vide, erreur, « en attente backend », sections, badges, chiffres clés),
`src/components/operations/AlertItem.tsx`, `src/components/operations/Timeline.tsx`.
Modifiés : `Sidebar` (navigation groupée par rôle), `Navbar` (cloche des alertes ouvertes, lien profil, titres),
`LoginForm` (atterrissage sur le tableau de bord), `ChatMessage` (provenance), `SourceCard` (version),
`LanguageProvider` (libellés).

Parcours clé : **Tableau de bord → Projet → Déclaration → Historique → conversation Majed** (le bouton du projet ouvre
Majed avec `marcheId`, le backend charge les données du projet dans le périmètre de l'utilisateur).

## 5. Endpoints backend intégrés

`POST /auth/login`, `GET /auth/me`, `GET /majed/assistants`, `POST /chat` (avec `marcheId`), `GET /chat/chats|history|stats`,
`GET /documents`, `GET /documents/stats`, `POST /documents/upload|:id/validate|:id/reindex`, `DELETE /documents/:id`,
`GET /marches`, `POST /marches`, `GET /marches/:id`, `POST /marches/:id/ordres-service`,
`POST /marches/ordres-service/:id/validate`, `GET /alerts?status=`, `POST /alerts/refresh`, `POST /alerts/:id/ack`,
`GET /analytics/deadlines?days=`, `GET /audit/logs?take=`.

## 6. Contrats backend manquants (à implémenter côté NestJS)

Le front appelle déjà ces routes via `probe()` (`src/lib/operations.ts`). Une réponse 404/405 affiche un encart
« en attente d'intégration backend » ; **aucune donnée n'est simulée**. Dès que la route existe, l'écran fonctionne.

### 6.1 Jalons d'un projet — `GET /marches/:id/milestones`
```json
[{ "id": 1, "projectId": 1, "label": "Achèvement des VRD lot 1",
   "deadline": "2026-12-15", "deadlineSource": "CCAP art. 8",
   "status": "A_VENIR | DECLARE | DECLARE_EN_RETARD | EN_RETARD | SANS_ECHEANCE",
   "deadlineChangedAt": null }]
```
Jalons issus du marché / CCAP ou de données validées AFI ; jamais saisis librement dans l'interface. Les jalons
investisseur sont propres au dossier investisseur.

### 6.2 Déclarations — `GET /declarations?take=`, `GET /marches/:id/declarations`, `POST /marches/:id/declarations`
Requête (JSON, ou `multipart/form-data` avec `payload` JSON + `files[]`) :
```json
{ "projectId": 1, "projectType": "ENTREPRENEUR", "milestoneId": 1,
  "description": "…", "observedAt": "2026-11-28", "observations": "…" }
```
Réponse / éléments de liste :
```json
{ "id": 1, "projectId": 1, "projectType": "ENTREPRENEUR", "projectReference": "AO-01/2026",
  "milestoneId": 1, "milestoneLabel": "…", "description": "…", "observedAt": "2026-11-28",
  "observations": null, "attachments": [{ "id": 3, "name": "pv.pdf" }],
  "declaredBy": { "id": 7, "name": "…" }, "createdAt": "…",
  "timing": "AVANT_ECHEANCE | APRES_ECHEANCE | SANS_ECHEANCE" }
```
Déclarant = utilisateur du jeton. Pas d'étape d'approbation : visible immédiatement des agents autorisés. La déclaration
doit être lisible par l'orchestrateur Majed (contexte `marcheId`) pour le scénario 4.

### 6.3 Alertes T-5 / T / T+5 — champs `level` et `escalated` sur `GET /alerts`, et `GET /alerts/escalated`
`level: "T_MINUS_5" | "T" | "T_PLUS_5"`, `escalated: boolean`, `basis.daysLeft: number`. Calcul exclusivement backend
(jalon sans déclaration). À T+5 l'alerte est renvoyée par `/alerts/escalated` à **tous** les agents autorisés (sans
exposer les documents confidentiels du projet). Une déclaration tardive résout l'alerte sans effacer le retard historique.

### 6.4 Projets investisseurs — `GET /projets-investisseurs` (+ détail)
Investisseur, terrain / lot industriel, projet d'investissement, engagements et jalons propres, agent AFI affecté.

### 6.5 Autres
- Agent AFI affecté à un projet (champ non exposé par `GET /marches/:id`).
- Lien projet ↔ documents contractuels.
- Historique de versions d'un document : `GET /documents/:id/versions` ; remplacement d'un document en conservant l'historique.
- Catégorie « appel d'offres » pour les documents ; import Excel (l'upload n'accepte que PDF/DOCX/texte ; `POST /marches/import` n'accepte que du JSON).
- Numéro de page des passages cités (absent du modèle `Chunk`).
- Notifications dédiées (la cloche utilise les alertes ouvertes).

## 7. Mocks

Aucun. Les projets `DEMO-…` sont des données fictives **du backend** (`npm run demo:seed`), marquées « démo » dans l'interface.

## 8. Tests effectués (29/11/2026, API locale port 3101, front `next dev` port 3100)

| Test | Résultat |
|---|---|
| `eslint src`, `tsc --noEmit` | OK, 0 erreur |
| `next build` (copie du projet, webpack) | OK, 18 routes |
| Tableau de bord ADMIN | OK : 4 projets, échéances backend (dont retards), activité d'audit, base documentaire, encarts « en attente backend » pour déclarations et T+5 |
| Détail projet DEMO-AO-01/2026 | OK : identification, échéances du moteur de règles, situation, historique chronologique (OS, décomptes, passation), jalons et déclarations marqués en attente |
| Majed avec contexte projet (« Chnowa l'avancement w el retard mta3 projet DEMO-AO-01/2026 ? ») | OK : routé vers l'assistant Suivi d'exécution, données opérationnelles du projet, calcul versionné, source citée |
| Formulaire de déclaration | Affiché, bouton d'envoi désactivé (endpoint absent), rien n'est simulé |
| Rôle AGENT : navigation et base documentaire | OK : seuls Tableau de bord, Majed, Outils, Base (lecture), Profil ; aucune action d'écriture affichée |
| Scénario 7 : `POST /documents/upload` avec un jeton AGENT | **403** (refus backend) |
| Recalcul des alertes (ADMIN) | Backend : 6 alertes actives créées |

Non testé : rôles MARCHES / EXECUTION / FINANCE / DIRECTION (aucun compte de test de ces rôles dans la base locale),
upload réel d'un document (pour ne pas modifier la base officielle), rendu mobile.

## 9. Limites connues

- **Bug backend constaté** : `GET /alerts` renvoie une liste vide pour ADMIN et DIRECTION alors que 6 alertes OPEN existent.
  Cause : `AlertsService.list` filtre par `{ marche: scope }` avec `scope = {}` pour les rôles `MARCHES_READ_ALL`, et
  Prisma ne renvoie alors aucune ligne (vérifié en base : 6 alertes, 0 avec ce filtre). Correctif suggéré côté backend :
  omettre le filtre relationnel quand le périmètre est vide (ou `marche: { is: scope }`). Non corrigé ici (backend hors périmètre).
- **Routage Majed** : « chnowa l'état actuel mta3 projet X » est routé en question juridique (le routeur ne reconnaît pas
  « état actuel ») ; les questions suggérées utilisent donc « avancement / retard / situation d'exécution ». À ajouter au
  routeur d'intentions côté backend.
- Scénarios 3, 4 (déclaration réelle), 5 et 6 (alertes fondées sur les déclarations, escalade commune) dépendent des contrats
  §6 ; l'interface est prête mais ne peut pas les exécuter.
- Le scénario 7 est garanti par le backend (`@Roles('ADMIN')` sur upload / patch / validate / reindex / delete) ;
  l'interface masque ces actions aux autres rôles.
- Le compte `agent.marches@afi.test` a le rôle `AGENT` dans la base locale (pas `MARCHES`) : il ne voit donc pas les projets.

## 10. Lancer le frontend

```powershell
powershell -ExecutionPolicy Bypass -File .\start-afi.ps1
```
ou, front seul : `cd nextjs\documind-ai` puis `$env:NEXT_PUBLIC_API_URL='http://localhost:3101'; npx next dev -p 3100`.
