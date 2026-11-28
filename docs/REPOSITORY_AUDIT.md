# Repository audit — AFI Assistant Marchés Publics

Audit date: 28 November 2026. Scope: every file in the project folder, the previous Git history, remotes and branches.
This report lists file paths and categories only. It contains no secret values and no confidential AFI content.

## 1. Summary

- The current source code, configuration templates, Prisma schema and migrations contain no hardcoded secrets.
- The **previous Git history** (inherited from the earlier "DocuMind AI" repository) contains real credentials in
  six commits of `backend/.env.example` (OpenRouter API key, Gemini API key, PostgreSQL password).
  That history was **not** published. This repository starts from a new, clean history built only from the audited files below.
  The original history was preserved as a backup outside the project folder.
- Local secret files (`.env`, `backend/.env`, `backend/.env.local`, `nextjs/documind-ai/.env.local`) are excluded by `.gitignore`.
- Internal or institutional AFI documents are excluded (see section 3).

## 2. Category A — published

| Path | Content |
|---|---|
| `backend/src/**` | NestJS API: auth, chat (RAG), documents, embeddings, vector store, tools |
| `backend/src/**/*.spec.ts`, `backend/test/**` | Unit and e2e tests |
| `backend/prisma/schema.prisma`, `backend/prisma/migrations/**` | Database schema and the five migrations |
| `backend/scripts/create-user.ts` | Creates a user; the password is read from an environment variable |
| `backend/scripts/e2e-smoke.mjs` | End-to-end smoke test; test accounts are read from environment variables |
| `backend/cleanup.sql` | One-line duplicate-document cleanup query |
| `backend/.env.example`, `nextjs/documind-ai/.env.example` | Templates with placeholders only |
| `backend/package*.json`, `nest-cli.json`, `tsconfig*.json`, `eslint.config.mjs`, `.prettierrc` | Backend build configuration |
| `nextjs/documind-ai/src/**` | Next.js frontend |
| `nextjs/documind-ai/public/*.svg` | Default Next.js icons |
| `nextjs/documind-ai/*.json`, `*.config.*`, `AGENTS.md`, `CLAUDE.md` | Frontend configuration |
| `docker-compose.yml` | Qdrant (and optional PostgreSQL); the database password comes from the environment |
| `start-afi.ps1` | Windows launcher; no credentials, no user-specific paths |
| `README.md`, `PROJECT_STATUS.md`, `backend/README.md`, `nextjs/documind-ai/README.md`, `docs/REPOSITORY_AUDIT.md` | Documentation |

## 3. Category B — never published (excluded by `.gitignore`)

| Path | Reason |
|---|---|
| `.env`, `backend/.env`, `backend/.env.local`, `nextjs/documind-ai/.env.local` | Real API keys, database credentials, session secret, local test accounts |
| `backend/uploads/` | Documents uploaded into the local instance |
| `backend/generated/`, `backend/dist/`, `nextjs/documind-ai/.next/`, `next-env.d.ts` | Generated build output |
| `node_modules/` (root, backend, frontend) | Dependencies |
| `frontend_tree.txt`, `backend/backend_structure.txt`, `nextjs/documind-ai/frontend_structure.txt` | Directory dumps containing local machine paths |
| `nextjs/documind-ai/.vscode/` | Local editor settings |
| Office lock files (`~$*`) | Temporary files |

## 4. Category C — reviewed

Published after the owner's approval on 28 November 2026 ("push everything except the secret keys"):

| Path | Content |
|---|---|
| `nextjs/documind-ai/public/brand/*.png`, `nextjs/documind-ai/src/app/icon.png` | AFI logo used by the application |
| `LOGO AFI.pdf`, `Charte Graphique AFI.pdf` | Branding source files |
| `knowledge-base/` | Public décrets 2014-1039 and 2018-416 (RAG corpus) |
| `screenshots/` | Screenshots of the earlier prototype |
| `docs/LIVRAISON_MVP.md`, `AFI_identite_prompt.md` | MVP delivery report and branding brief (checked: no secrets) |

Still excluded, pending explicit confirmation because they are internal procurement documents:

| Path | Reason |
|---|---|
| `use cas 2/` (cahier des charges `.doc`, tender tracking `.xlsx` files) | Internal AFI procurement documents with real tender data |

## 5. Git history and remotes

- Old remote: a previous "DocuMind AI" repository. Its 7 commits are not pushed to this repository.
- Commits containing real credentials in `backend/.env.example`: 6 of 7 (all except the initial commit).
- Action taken: new history initialised from the audited working tree; old `.git` backed up outside the project.
- **Required follow-up: rotate the exposed credentials.** Removing them from history does not revoke them.
  Revoke and regenerate the OpenRouter key and the Gemini key, and change the PostgreSQL password,
  then update the local `.env` files only.

## 6. Branding decision

The AFI logo files are included (owner approval, 28 November 2026).

## 7. Integrity checks run before publication

| Check | Result |
|---|---|
| Backend build (`npm run build`) | Passed |
| Backend tests (`npm test`) | 5 suites, 32 tests passed |
| Prisma schema (`prisma validate`) | Valid; 5 migrations present |
| Frontend lint (`npm run lint`) | Passed |
| Frontend production build (`npm run build`) | Passed |
| Backend lint (strict type rules) | 47 errors, 10 warnings (pre-existing `no-unsafe-*` typing rules); not blocking, not changed |
| `git diff --check` | Clean, except a blank line at the end of migration `20261128120000_afi_mvp`, left unchanged so its Prisma checksum stays valid |

Fix applied: `backend/package.json` `start:prod` pointed to `dist/main`, but the build outputs `dist/src/main.js`; corrected.
