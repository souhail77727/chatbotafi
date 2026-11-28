# Majed — Rapport final de la transformation multi-agents

Date : 28 novembre 2026. Branche locale `feature/majed-multi-agent` (rien n'a été poussé sur GitHub).

## 1. Architecture initiale

Assistant RAG mono-agent : `ChatService` enchaînait toujours recherche Qdrant → LLM. Un seul outil
déterministe (art. 50). Rôles `ADMIN` / `AGENT`. Aucune donnée de marché, aucun routage, aucun
moteur de délais, aucune veille, aucun tableau de bord portefeuille. Détail : `MAJED_FUNCTIONAL_AUDIT.md`.

## 2. Architecture finale

Orchestrateur Majed → 3 assistants métier → 6 agents techniques partagés (voir
`MAJED_MULTI_AGENT_ARCHITECTURE.md`). Le LLM n'est appelé que par l'agent juridique ; routage,
calculs, indicateurs, permissions, alertes et veille sont déterministes et testés. `POST /chat`
conserve son contrat et passe désormais par l'orchestrateur.

## 3. Agents créés

Orchestrateur ; assistants Passation, Suivi d'exécution, Direction Générale ; agents Legal RAG,
Rules Engine, Document Intelligence, Analytics (+ alertes), Monitoring, Security & Audit ; service
de validation humaine. Fiches : `MAJED_AGENT_CATALOG.md`.

## 4. Fonctionnalités implémentées (IMPLEMENTED) et comment les tester

Pile de test : API sur le port 3101 (ou 3102), site sur 3100 (ou 3103). Données fictives :
`cd backend && npm run demo:seed`.

| Fonctionnalité | Comment tester |
|---|---|
| Détection FR / AR / derja (arabe et latin), réponse dans la langue | Chat : « chnowa el délai mta3 règlement définitif ba3d réception définitive ? » → réponse en derja, langue `tn` sous la réponse |
| Routage vers le bon assistant, signalement si le choix de l'utilisateur ne convient pas | Choisir « Passation » puis demander « Quels sont les marchés actuellement en retard ? » → réponse de l'Assistant Direction Générale avec mention du réacheminement |
| Seuils art. 50 depuis une question | « Un marché de travaux estimé à 350 000 DT TTC peut-il suivre la procédure simplifiée ? » → carte de calcul ELIGIBLE, source art. 50 |
| Délais réglementaires art. 53, 58, 72, 101, 102, 103, 104 | « Ouverture des offres le 15/12/2026 : avant quelle date convoquer les membres de la commission d'ouverture ? » → 10/12/2026 (3 jours ouvrables) ; menu Outils → Calcul d'un délai |
| Règles bloquées faute de source | « Procédure simplifiée : ouverture le 15/12/2026, quand convoquer la commission d'achats ? » → règle bloquée, explication |
| Pénalités de retard (workflow complet) | Compte admin : « Calcule les pénalités de retard du marché DEMO-AO-01/2026 » → fin 01/11/2026 (OS + 180 j + 20 j de suspension), 27 j, 60 750 DT, plafond art. 171, validation humaine requise |
| Données manquantes demandées, jamais présumées | Fiche `DEMO-CS-03/2026` : unité du délai et OS validé manquants |
| Marchés en retard / risques / synthèse / engagements / échéances | Compte DG ou admin : questions d'exemple de l'assistant DG ; page Direction Générale |
| Permissions backend | Compte agent : question DG → refus ; `GET /analytics/dashboard` → 403 ; journal d'audit (admin) montre le refus |
| Actions réservées bloquées | « Attribue le marché à la société X » → refus, bouton « Préparer une demande de validation » |
| Validation humaine | Page Validations : la demande ne peut être tranchée que par un rôle habilité autre que l'auteur |
| Sources juridiques traçables, recherche hybride | « Que prévoit l'art. 104 ? » → passage art. 104 récupéré en lexical en tête |
| Mode dégradé si le LLM échoue | Couper la clé OpenRouter → passages sourcés sans reformulation et avertissement |
| Extraction documentaire, comparaison de versions | `POST /majed/documents/:id/extract`, `POST /majed/documents/compare` |
| Comparaison arithmétique des offres | Outils → Comparaison des offres |
| Alertes persistées | Page Alertes → Recalculer (admin / DG) |
| Trace d'orchestration | Sous chaque réponse : « Traitement » ; `GET /majed/runs` (admin) |
| Interface RTL | Sélecteur de langue → العربية : menu à droite, sens RTL |

## 5. Fonctionnalités partielles (PARTIAL)

- Pièces du dossier : tirées des textes seulement (modèles AFI absents).
- Filtre par date des faits : statut juridique filtré, date d'effet non exploitée automatiquement.
- Numéro de page des citations : non disponible (non extrait à l'indexation).
- Interface trilingue : navigation et assistant traduits ; pages de gestion en français.
- Derja en réponse : générée par le LLM pour les questions juridiques ; réponses calculées en
  français (lettres latines) ou en arabe (lettres arabes).
- Avenants : jours approuvés pris en compte ; analyse au regard des art. 84-87 non faite.

## 6. Fonctionnalités non implémentées (PLANNED / BLOCKED)

- BLOCKED : veille effective (certificat TLS du portail expiré), délai interne de 15 jours (note DG),
  convocation de la commission d'achats (art. 51 modifié), listes de pièces et modèles AFI,
  import des données réelles (accord AFI), jours fériés officiels, intérêts moratoires (taux BCT).
- PLANNED : résumé de documents, comparaison de performances entre directions, simulation de
  scénarios, checklists de réception, rapprochement automatique des pièces, OCR, SSO.

## 7. Fichiers

Créés : `backend/src/majed/**` (contrats, orchestrateur, routeur, détecteur de langue, 3 assistants,
6 agents, marchés, validations, contrôleurs, catalogue, 4 fichiers de tests),
`backend/scripts/seed-demo-marches.ts`, migration `20261128180000_majed_multi_agent`,
`nextjs/.../providers/LanguageProvider.tsx`, `chat/MajedPanel.tsx`, `tools/MajedTools.tsx`, pages
`direction`, `marches`, `marches/[id]`, `alertes`, `validations`, `veille`, docs `MAJED_*`.
Modifiés : `prisma/schema.prisma`, `app.module.ts`, `auth/*` (6 rôles, direction), `ai.service.ts`
(consigne derja), `chat/*` (persistance ; génération déplacée vers l'orchestrateur),
`documents.service.ts` (périmètre exposé), `scripts/create-user.ts`, `package.json` (`demo:seed`),
`.env.example`, `test/app.e2e-spec.ts` (remplace le gabarit cassé), frontend : layout, Sidebar,
Navbar, MainLayout, page chat, ChatMessage, ChatWindow, ChatInput, outils, types, README.
Supprimé : `chat.service.spec.ts` (ses cas sont repris dans les tests de l'agent juridique et de l'orchestrateur).

## 8. Base de données

Migration **additive** (aucun `DROP`) appliquée à la base locale `afi_chatbot` : colonnes
`User.direction`, `Conversation.{assistant,intent,language,agentRunId}` ; tables `Marche`,
`MarcheAccess`, `OrdreService`, `Avenant`, `Decompte`, `Garantie`, `Reception`, `PublicHoliday`,
`RuleValidation`, `Alert`, `ValidationRequest`, `AgentRun`, `AuditLog`, `WatchSource`,
`WatchSnapshot`. Les 4 marchés `DEMO-…` sont fictifs et supprimables (`npm run demo:seed -- --remove`).

## 9. APIs ajoutées

Voir README §APIs et architecture §8.

## 10. Résultats des tests

| Vérification | Résultat |
|---|---|
| Tests unitaires backend | 8 suites, 133 tests, tous verts |
| Tests d'intégration HTTP (Nest complet, services externes simulés) | 8/8 |
| Build backend / frontend (`next build`) | OK / OK (15 routes) |
| Lint frontend | 0 erreur, 0 avertissement |
| Lint backend strict | erreurs `no-unsafe-*` de typage, même catégorie que les 47 préexistantes ; non bloquant |
| Prisma | schéma valide, 6 migrations, migration additive appliquée |
| Essais réels (API 3102 + site 3103) | seuil, délais 58/103/104, action réservée, refus DG pour un agent, retards, risques, synthèse, pénalité, derja ; navigateur : chat, carte de calcul, page DG en RTL |
| Conversations existantes | historique rechargé avec les détails Majed ; contrat `/chat` conservé |

## 11. Problèmes rencontrés

- Le serveur API lancé par `start-afi.ps1` (port 3101) tourne encore sur l'ancien build : je n'ai
  pas pu l'arrêter ; les essais ont été faits sur 3102 / 3103. **Relancer `start-afi.ps1`** pour
  servir Majed sur 3100 / 3101.
- `prisma generate` a renouvelé les types mais n'a pas pu remplacer le moteur verrouillé par ce
  processus (même version, sans effet).
- Normalisation arabe : la décomposition Unicode séparait la hamza (« المتأخرة ») ; corrigé et testé.
- Veille : `CERT_HAS_EXPIRED` sur le portail national ; l'erreur est enregistrée, pas contournée.

## 12. Risques restants

Règles non encore validées par l'AFI ; base juridique incomplète ; confidentialité des fournisseurs
IA ; routage lexical (formulations inédites) ; rotation des clés de l'ancien historique Git toujours à faire.

## 13. Données et validations attendues de l'AFI

Version consolidée du décret 2014-1039 ; CCAG travaux et études ; guides et FAQ ONMP ; notes DG
(dont le délai de 15 jours) ; manuel de procédures art. 51 ; modèles de dossiers et listes de pièces ;
calendrier des jours fériés ; validation de chaque règle du registre et de la convention de
computation ; définitions des indicateurs (engagement) et pondérations du score de risque ; accord
pour importer le tableau de suivi 2026 ; politique sur les fournisseurs IA ; répertoire des
décideurs par type de validation.

## 14. Étapes suivantes recommandées

1. Relancer la pile et valider les règles une à une (`POST /rules/:code/validate`).
2. Verser les textes manquants, puis activer les règles bloquées.
3. Décider de l'import du tableau de suivi 2026 (script JSON prêt : `POST /marches/import`).
4. Saisir le calendrier officiel des jours fériés.
5. Ajouter l'indexation des pages PDF et le filtre par date des faits.
6. Traduire les pages de gestion et étendre les gabarits derja.
