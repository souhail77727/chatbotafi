# Assistant IA pour les marchés publics — AFI

Prototype d’assistant IA multilingue dédié à l’accompagnement du cycle de vie des marchés publics, développé autour des technologies RAG (Retrieval-Augmented Generation).

Le projet vise à faciliter la recherche et la compréhension des informations réglementaires en français et en arabe, avec des réponses contextualisées et des références aux sources documentaires.

> **Statut :** prototype technique. Ce dépôt ne constitue pas une publication officielle de l’Agence Foncière Industrielle (AFI), ni une preuve de validation ou de mise en production par celle-ci.

## Fonctionnalités

- Assistant conversationnel multilingue.
- Recherche sémantique dans une base documentaire.
- Génération de réponses contextualisées à partir des documents disponibles.
- Affichage des sources associées aux réponses.
- Import et gestion de documents.
- Gestion des utilisateurs et des rôles.
- Historique des conversations.
- Outil de vérification déterministe de certains seuils réglementaires.

## Architecture technique

| Composant | Technologie |
|---|---|
| Frontend | Next.js 16, React, TypeScript |
| Backend | NestJS 11, Node.js |
| Base de données | PostgreSQL, Prisma |
| Base vectorielle | Qdrant |
| Embeddings | Gemini |
| Génération IA | OpenRouter |

### Fonctionnement RAG

1. Importation des documents.
2. Extraction et découpage du contenu en segments.
3. Génération des embeddings.
4. Indexation dans Qdrant.
5. Recherche des passages pertinents à partir de la question.
6. Génération d'une réponse contextualisée avec références aux sources.

## Installation

### Prérequis

- Node.js 20+
- PostgreSQL
- Docker Desktop
- Clés API des fournisseurs IA configurés

### 1. Démarrer Qdrant

```bash
docker compose up -d qdrant
```

### 2. Configurer le backend

```bash
cd backend
npm install
```

Créer un fichier `.env` à partir de `.env.example`, puis renseigner les variables d'environnement nécessaires.

```bash
npx prisma migrate deploy
npm run build
npm run start:prod
```

### 3. Configurer le frontend

```bash
cd ../nextjs/documind-ai
npm install
```

Créer un fichier `.env.local` à partir de `.env.example`, puis configurer l'URL de l'API.

```bash
npm run dev
```

## Démarrage rapide sous Windows

Après la configuration initiale :

```powershell
powershell -ExecutionPolicy Bypass -File .\start-afi.ps1
```

Le script démarre les services nécessaires et ouvre l'application dans le navigateur.

Ports par défaut :
- Frontend : `3100`
- Backend : `3101`

## Tests

Depuis le dossier `backend` :

```bash
npm test
```

Le projet comprend également un script de test end-to-end.

## Sécurité et confidentialité

- Ne jamais publier les fichiers `.env` ou `.env.local`.
- Utiliser des variables d'environnement pour les clés et les identifiants.
- Ne pas importer de documents confidentiels dans un environnement non autorisé.
- Vérifier les politiques de confidentialité et les autorisations avant d'utiliser des fournisseurs IA externes.

## Avertissement

Ce projet est un prototype à vocation technique et expérimentale. Toute utilisation institutionnelle, diffusion de documents internes ou exploitation avec des données réelles doit faire l'objet des autorisations et validations nécessaires.