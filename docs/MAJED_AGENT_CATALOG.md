# Majed — Catalogue des agents

Date : 28 novembre 2026. Code : `backend/src/majed/`. Statuts : **IMPLEMENTED** (fonctionnel et
testé), **PARTIAL**, **PLANNED**, **BLOCKED** (données, accès ou validations externes).

Principe commun : seul l'agent juridique appelle le LLM. Tous les autres agents sont du code
déterministe et testé. Aucun agent n'attribue, n'élimine, n'approuve, ne signe, ne notifie, ne
paie ni ne modifie un contrat.

---

## 1. Majed Orchestrator

| | |
|---|---|
| Fichiers | `orchestrator/majed.orchestrator.ts`, `language-detector.ts`, `intent-router.ts` |
| Mission | Point d'entrée unique (`POST /majed/ask`, `POST /chat`) |
| Responsabilités | Détecter la langue (FR / AR / derja en lettres arabes ou latines, texte mixte) ; extraire montants, dates, articles ; détecter une action réservée ; choisir l'intention et l'assistant ; résoudre le marché cité (dans le périmètre) ; appeler l'assistant ; fusionner ; tracer (`AgentRun`) ; enregistrer le tour (`Conversation`) |
| Outils | les 3 assistants, Security, ChatService |
| Entrées | `{ message, chatId?, assistant?, marcheId?, language? }` + utilisateur authentifié |
| Sorties | contrat `/chat` existant (`answer, sources, chatId, conversationId, noSource`) + `majed { status, assistant, intent, language, agents, calculations, data, missing, warnings, humanValidation, routing, trace }` |
| Permissions | tout utilisateur connecté ; le reste est délégué |
| Limites | routage lexical pondéré : une formulation inédite peut tomber en « question juridique » ; dans ce cas l'assistant choisi dans l'interface est utilisé |
| Tests | `orchestrator/routing.spec.ts` (langues, entités, 15 intentions, actions réservées, cas ambigus), `orchestrator/majed.orchestrator.spec.ts`, `test/app.e2e-spec.ts` |
| Statut | IMPLEMENTED |

## 2. Assistant Passation

| | |
|---|---|
| Fichier | `assistants/passation.assistant.ts` |
| Mission | De la programmation à la notification |
| Fonctionnalités | Q&R réglementaire (IMPLEMENTED) ; seuils art. 50 avec nature et montant extraits de la question (IMPLEMENTED) ; délais de procédure art. 53 / 58 / 72 (IMPLEMENTED) ; convocation de la commission d'achats (art. 51 modifié) et délai interne du rapport d'évaluation (BLOCKED, source à fournir) ; pièces du dossier à partir des textes (PARTIAL : modèles AFI absents) ; comparaison arithmétique des offres (IMPLEMENTED, outil dédié) ; programmation, cohérence documentaire, cahiers des charges, projets de documents (PLANNED / BLOCKED : modèles et manuel AFI absents) |
| Outils | LegalRag, RulesEngine, DocumentIntelligence |
| Limites | ne classe pas définitivement, n'élimine pas, n'attribue pas, ne notifie pas |
| Tests | orchestrator spec (seuil, nature manquante, règle bloquée), routing spec |

## 3. Assistant Suivi d'exécution

| | |
|---|---|
| Fichier | `assistants/execution.assistant.ts` |
| Fonctionnalités | situation d'un marché : fin contractuelle, retard, avancement prévu/réel, OS (IMPLEMENTED) ; pénalités de retard à partir des clauses saisies, plafond art. 171 (IMPLEMENTED) ; délais de constatation / motifs / mandatement / paiement art. 101-103, par décompte ou depuis une date (IMPLEMENTED) ; règlement définitif art. 104 (IMPLEMENTED ; le délai de 20 j demande la date du dossier complet) ; garanties et échéances (IMPLEMENTED) ; avenants : prise en compte des jours approuvés (IMPLEMENTED), analyse au regard des art. 84-87 (PLANNED) ; checklists de réception, rapprochement des pièces (PLANNED) |
| Outils | Analytics (données), RulesEngine, LegalRag (citation de l'article), Security |
| Limites | n'approuve pas de décompte, ne prononce pas de réception, ne déclenche aucun paiement ; un retard n'entraîne jamais automatiquement une pénalité (avertissement systématique) |
| Tests | rules-engine spec, orchestrator spec (workflow pénalité complet, marché manquant, délai de mandatement) |

## 4. Assistant Direction Générale

| | |
|---|---|
| Fichier | `assistants/direction.assistant.ts` ; page `/direction` |
| Fonctionnalités | tableau de bord, marchés par statut, montants, engagements, paiements déclarés, taux, avancement moyen, marchés en retard avec justification, risques avec facteurs, échéances à 60 j, écart programmation prévu/réel, synthèse exécutive (IMPLEMENTED sur données saisies) ; comparaison de performances entre directions et simulation de scénarios (PLANNED) |
| Outils | Analytics, Security |
| Permissions | rôles `DIRECTION` et `ADMIN` uniquement (vérifié côté backend, refus journalisé) |
| Limites | chaque indicateur porte sa définition ; sans données, Majed le dit et n'estime rien |
| Tests | analytics tests, orchestrator spec (refus, liste des retards, absence de données), e2e |

## 5. Agent juridique — Legal RAG

| | |
|---|---|
| Fichier | `agents/legal/legal-rag.agent.ts` |
| Responsabilités | recherche sémantique (Qdrant, existante) + lexicale (numéro d'article cité, Postgres) ; exclusion des textes abrogés/remplacés ; préférence au périmètre de l'assistant ; signalement d'un même article dans deux textes ; génération sourcée `[S1]` ; mode dégradé (passages seuls) si le LLM échoue ; réponse fixe sans appel LLM si aucun passage |
| Sorties | `{ status, answer, sources[], warnings[], degraded }` ; chaque source : document, article, type, statut, version, validation, mode de récupération |
| Limites | pas de numéro de page (non extrait par l'indexation actuelle) ; filtre par date des faits non automatisé (PARTIAL) ; base limitée à deux décrets |
| Tests | `agents/agents.spec.ts` (6 tests : sans source FR/AR, langue transmise, lexical en tête, abrogé écarté + contradiction, panne de recherche, mode dégradé) |

## 6. Moteur de règles — Rules Engine

| | |
|---|---|
| Fichiers | `agents/rules/calendar.ts`, `rule-registry.ts`, `rules-engine.ts` (fonctions pures), `rules.service.ts` |
| Règles | `PUBLICATION_AVIS_AO` (art. 53, 2018-416), `CONVOCATION_COMMISSION_OUVERTURE` (art. 58), `AVIS_COMMISSION_CONTROLE` (art. 72), `CONSTATATION_DECOMPTE_TRAVAUX` / `CONSTATATION_FOURNITURES_SERVICES` (art. 101), `NOTIFICATION_MOTIFS_REFUS` (art. 102), `MANDATEMENT` / `PAIEMENT_COMPTABLE` (art. 103), `REGLEMENT_DEFINITIF_SOUMISSION` / `_EXAMEN` (art. 104), `SEUILS_ART_50`, `FIN_EXECUTION_CONTRACTUELLE`, `PENALITE_RETARD` (plafond art. 171) ; **bloquées** : `CONVOCATION_COMMISSION_ACHATS_PS`, `RAPPORT_EVALUATION_INTERNE` |
| Traçabilité | chaque calcul renvoie règle, version, source (texte, article, version), statut de validation AFI (`A_VALIDER` / `VALIDE_AFI` / `BLOQUE`), entrées, étapes, réserves |
| Gestion | jours ouvrables (lundi-vendredi + jours fériés saisis), jours calendaires, unité « non précisée » signalée ; validation d'une version par l'administrateur (`POST /rules/:code/validate`) |
| Limites | taux de pénalité, base et unité du délai jamais présumés : demandés s'ils manquent ; convention de computation (jour initial exclu) à confirmer par l'AFI ; intérêts moratoires non calculés (taux BCT non disponible) |
| Tests | `agents/rules/rules-engine.spec.ts` (22 tests : calendrier, bornes, art. 58, 103, 104 avec déclencheurs distincts, 53 urgence, règle bloquée, suspensions, prolongations, avenants non approuvés, plafond, base actualisée, données manquantes) |

## 7. Agent documentaire — Document Intelligence

| | |
|---|---|
| Fichier | `agents/documents/document-intelligence.agent.ts` |
| Fonctionnalités | extraction de dates, montants, références, articles, clauses (pénalités, délais, garanties, paiement, réception, résiliation, révision, avance), parties nommées (IMPLEMENTED, par motifs) ; comparaison de deux documents article par article (IMPLEMENTED) ; contrôle arithmétique et comparaison des offres (IMPLEMENTED) ; résumé (PLANNED, nécessiterait le LLM sur des pièces potentiellement confidentielles) ; détection des pièces manquantes (BLOCKED : listes AFI) |
| Formats | ceux de l'ingestion existante : PDF texte, DOCX, TXT, MD. Pas d'OCR, pas de `.doc` |
| APIs | `POST /majed/documents/:id/extract`, `/majed/documents/extract-text`, `/majed/documents/compare`, `/majed/tools/offers/compare` |
| Tests | agents spec (4 tests) |

## 8. Agent analytique — Analytics

| | |
|---|---|
| Fichiers | `agents/analytics/analytics.agent.ts`, `alerts.service.ts` |
| Fonctionnalités | situation par marché, retards, score de risque à facteurs explicites, engagements/paiements par mois/trimestre/année, échéances, tableau de bord ; alertes persistées (dédupliquées, résolues quand la condition disparaît) |
| Limites | pondérations du score et seuils de rappel = paramètres indicatifs à valider ; « engagement » défini comme montant contractuel + avenants approuvés (à valider par la direction financière) |
| Tests | agents spec (4 tests), orchestrator spec, e2e |

## 9. Agent de veille — Monitoring

| | |
|---|---|
| Fichier | `agents/monitoring/monitoring.agent.ts` ; page `/veille` |
| Fonctionnement | à la demande (`POST /monitoring/check`) ou toutes les `MONITORING_INTERVAL_HOURS` heures ; empreinte SHA-256 du texte visible et liste des liens ; nouveaux liens → alerte « collecte ≠ validation » ; historique des relevés |
| État réel au 28/11/2026 | **BLOCKED** : le certificat TLS de `www.marchespublics.gov.tn` est expiré (`CERT_HAS_EXPIRED`). Majed enregistre l'erreur et ne contourne pas la vérification TLS |
| Limites | ne lit pas les PDF publiés ; pas de temps réel |
| Tests | agents spec (5 tests : empreinte, premier relevé → changement → alerte, erreur réseau, toutes sources en erreur, aucun changement) |

## 10. Agent de contrôle — Security and Audit

| | |
|---|---|
| Fichiers | `agents/security/permissions.ts`, `security.agent.ts` |
| Fonctionnalités | matrice rôle × capacité ; périmètre des marchés (direction de l'utilisateur ou affectation `MarcheAccess`) ; rôles décideurs par type de validation ; journal `AuditLog` de chaque refus, action réservée bloquée, saisie, décision |
| Rôles | `ADMIN`, `AGENT` (existants), `DIRECTION`, `MARCHES`, `EXECUTION`, `FINANCE` |
| Tests | agents spec (4 tests), e2e (403 par rôle, marché hors périmètre) |

## 11. Validation humaine

`validations/validations.service.ts`, page `/validations`. Majed ou un utilisateur prépare une
demande (texte précédé de « PROJET À VALIDER ») ; seule une personne d'un rôle habilité, autre que
l'auteur, la tranche ; la décision est enregistrée et journalisée, **sans aucun effet externe**.
Tests : orchestrator spec (3 tests). Statut : IMPLEMENTED.
