# AFI Assistant Marchés Publics — MVP delivery report

Date: 28 November 2026. Base: DocuMind-AI (commit 77de900). Nothing has been committed; all
changes are in the working tree.

## 1. Scope decision

The brief described an "HR chatbot", but the AFI cahier des charges in the folder
(`use cas 2/CC_AFI_assistant AI vérifiée.doc`) specifies an internal agent for the **public
procurement life cycle** (décret n° 2014-1039, three assistants: Passation, Suivi de l'exécution,
Direction Générale). No HR document exists in the folder. Jihed confirmed the procurement scope
on 28/11/2026. The MVP covers the cahier's core: use case 1 (sourced legal Q&A), use case 14
(maintaining the legal referential), BF01-BF03, BF04 (article 50), BF17, BF18 and the governance
rules of section XI. Tracking modules that need AFI's procurement data (BF08-BF16, deadlines
engine, DG dashboard, TUNEPS) are out of this MVP (see §8).

## 2. Final architecture

```
Browser ── Next.js 16 front (AFI branding) ── Bearer token ──► NestJS 11 API
                                                               ├─ AuthModule (global guard, roles)
                                                               ├─ DocumentsModule ─► pdf-parse / mammoth
                                                               │      └─ ChunkService (per article)
                                                               │      └─ EmbeddingService ─► Gemini gemini-embedding-001
                                                               │      └─ VectorService ─► Qdrant (afi_documents)
                                                               ├─ ChatModule ─► AiService ─► OpenRouter deepseek/deepseek-chat
                                                               ├─ ToolsModule (article 50, deterministic)
                                                               └─ DatabaseModule ─► PostgreSQL afi_chatbot (Prisma)
```

RAG flow (unchanged order): upload → extraction → chunking → embeddings → Qdrant upsert
(point id = chunk id) → question embedding → similarity search → chunks + document metadata from
Postgres → context + question to the LLM → answer + sources.

## 3. Implemented functionality

**Assistant (all agents)**
- Q&A grounded only in retrieved passages; each passage is labelled `[S1]…` with document,
  article, source type, legal status, validation, reference and version.
- System prompt enforcing: no general knowledge, citation of article and source, source hierarchy
  (regulation / ONMP doctrine / AFI internal rule / contract / recommendation), explicit warning
  for demonstration or unvalidated sources, conflict reporting, exact names of the commissions,
  no decision/signature/payment (BF18), "projet à valider", legal vs internal deadlines, documents
  treated as data (prompt-injection rule), answer in the user's language (FR / AR / Tunisian).
- When nothing relevant is retrieved (score < 0.6), the LLM is not called: a fixed French or
  Arabic "not in the knowledge base" answer is returned.
- Sources shown under each answer: cited sources first, other retrieved passages folded;
  badges per source type, "Validé AFI / Non validé", relevance, official link.
- Conversation history per user (sidebar), reload with sources.
- "Signaler une réponse erronée" with a comment (section XI).
- Article 50 threshold checker (deterministic, four categories, bounds tested, legal basis and
  warnings displayed; the LLM is never used for the calculation).
- Arabic RTL rendering in messages (`dir="auto"`), disclaimer on every screen.

**Administration (role ADMIN = administrateur juridique)**
- Knowledge base upload: PDF, DOCX, TXT, MD (25 MB), with metadata: title, source type, legal
  status, reference, issuer, publication and effective dates, version, assistant scope, URL.
- Duplicate detection (name or SHA-256), validation / un-validation (collection ≠ validation),
  re-indexing, deletion (removes Qdrant points too), clear status Processing / Ready / Failed.
- Audit journal: every question, answer, user, timestamp, sources with scores; flagged-only filter.
- Dashboard: documents, validated documents, indexed passages, Qdrant points, questions,
  unanswered questions, flagged answers.

**Platform**
- Real authentication (scrypt password hashes, HMAC-signed 12-hour tokens), global guard,
  role checks, per-user chat isolation; the demo localStorage login was removed.
- Health endpoint `GET /health` (Postgres + Qdrant).
- Clean French error messages, no stack traces to the user; Qdrant/LLM outages return 503.
- AFI branding: official logo extracted unchanged from `LOGO AFI.pdf` (embedded JPEG, whitespace
  trimmed) top left with clear space, palette as CSS tokens, Arial, logo-colour strip under the
  header, responsive layout (logo kept top left on mobile).

## 4. Files

**Backend — created:** `src/auth/*` (decorators, guard, service, controller, module, password,
spec), `src/tools/*` (article 50 rules, controller, module, spec), `src/common/afi.config.ts`,
`src/documents/document-metadata.ts`, `src/load-env.ts`, `scripts/create-user.ts`,
`scripts/e2e-smoke.mjs`, `prisma/migrations/20261128120000_afi_mvp/`.
**Backend — modified:** `prisma/schema.prisma`, `src/main.ts`, `src/app.*`,
`src/ai/ai.service.ts`, `src/chat/chat.{service,controller}.ts`,
`src/documents/documents.{service,controller}.ts`, `src/documents/chunk/chunk.service.ts`,
`src/embedding/embedding.service.ts`, `src/vector/vector.service.ts`, specs, `.env.example`
(real keys replaced by placeholders), `package.json` (+ mammoth, dotenv). Other `.ts` files only
reformatted by Prettier. Broken scaffold specs ("should be defined" without providers) removed.

**Frontend — created:** `src/components/providers/SessionProvider.tsx`,
`src/components/brand/AfiLogo.tsx`, `src/components/documents/{UploadForm,SourceTypeBadge}.tsx`,
`src/app/(dashboard)/outils/page.tsx`, `src/lib/types.ts`, `src/app/icon.png`,
`public/brand/*`, `.env.example`.
**Frontend — rewritten:** `globals.css` (AFI tokens), `layout.tsx`, login page and form,
`MainLayout`, `Sidebar`, `Navbar`, chat page and components, documents, dashboard and logs pages,
`lib/api.ts`. **Removed:** Persista/DocuMind-only components (Threads background, theme toggle,
upload zone, quick actions, dummy `/api` routes, old favicon).

**Root:** `README.md`, `docker-compose.yml`, `knowledge-base/` (two decree PDFs, git-ignored).

## 5. Environment variables

Backend (`backend/.env`, overridable by `backend/.env.local`): `DATABASE_URL`, `AUTH_SECRET`,
`PORT`, `FRONTEND_URL` (CORS), `GEMINI_API_KEY`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`,
`OPENROUTER_API_KEY`, `LLM_MODEL`, `LLM_BASE_URL`, `QDRANT_URL`, `QDRANT_API_KEY`,
`QDRANT_COLLECTION`, `RAG_TOP_K`, `RAG_SCORE_THRESHOLD`, `AFI_ASSISTANT_NAME`,
`AFI_ESCALATION_CONTACT`. Frontend: `NEXT_PUBLIC_API_URL`. See the two `.env.example` files.

On this laptop, `backend/.env` was left untouched (it still points to the DocuMind database
`documind`); a new `backend/.env.local` points to a new database `afi_chatbot`, collection
`afi_documents`, and holds `AUTH_SECRET` and two local test accounts.

## 6. Database and Qdrant

- `afi_chatbot` created on the local PostgreSQL 18 service; `prisma migrate deploy` applied the 4
  DocuMind migrations plus `20261128120000_afi_mvp`. Note: the original migrations did not match
  the DocuMind schema (it had been synchronised with `db push`); the new migration was generated
  from the migration history so a fresh database now reaches the right schema.
- Qdrant `qdrant/qdrant:v1.18.0` in Docker (`afi-qdrant`, volume `afi_qdrant_storage`), matching
  the JS client 1.18. The collection is created automatically at startup or on first upload.
- The old `documind` database and its Persista documents were not modified.

## 7. Tests performed (28/11/2026)

| Test | Result |
|---|---|
| Backend build (`nest build`) | OK |
| Backend unit tests (Jest) | 32/32 pass: Arabic answer-language rule, article chunking, Art. 50 bounds for the 4 categories, auth tokens/passwords, chat flow (no LLM call without sources, Arabic fallback, sources stored, 503 on retrieval failure without empty chat, chat ownership), prompt rules |
| Frontend `eslint` and `next build` | OK, no warnings |
| E2E `scripts/e2e-smoke.mjs` against the real stack | All checks pass (25 on the first run with ingestion, 23 on later runs); passed 2 consecutive runs after the Arabic-language fix, then the 3rd run hit OpenRouter 402 "insufficient credits" and the app correctly returned its 503 message |
| Ingestion of décret 2014-1039 (JORT PDF) and décret 2018-416 | Ready; 292 chunks in Postgres = 292 points in Qdrant; 192 articles detected |
| Retrieval "seuils procédure simplifiée travaux" | Art. 50 ranked first |
| Q&A FR "seuils travaux" | Correct 200 000–500 000 DT, cites [S1] art. 50 |
| Q&A FR "règlement définitif" | Correct 90 days, cites art. 104 |
| Q&A AR "الإجراءات المبسطة" | Answer in Arabic, cites art. 50/51. One earlier run answered in French after French turns in the same chat: fixed by an explicit language instruction |
| Off-topic question | No passage above threshold, fixed "not in the base" answer, LLM not called |
| Roles and security | 401 without/with tampered token, 401 wrong password, 403 agent upload/audit, 403 other user's chat, 400 unsupported format, 409 duplicate |
| Error handling | Qdrant stopped → chat returns 503 with a French message, `/health` = degraded; restart → data intact |
| Browser (in-app, desktop and 375 px mobile) | Login error message, chat with sources, history reload, document validation, Art. 50 tool, dashboard, audit journal |

## 8. Remaining limitations and missing information

1. **Knowledge base**: only the 2014 JORT text and the 2018-416 amendment are loaded, not a
   consolidated version. Example: the cahier says the commission d'achats sits with a majority of
   members, while the 2014 text of art. 51 says all members must be present; the amending text is
   not in the base. AFI must provide the consolidated décret, CCAG, ONMP guides/FAQ, DG notes and
   the procedure manual (cahier §XIV, annex 3.1), and validate each document.
2. **Version at the date of the facts** (annex 3 temporal test) is not automated: metadata exists
   (dates, status, version) but retrieval does not filter by date yet.
3. **Not built in this MVP** (need AFI data and decisions): deadlines engine (legal / contractual /
   internal, alerts), procurement tracking BF08-BF16, penalties, DG dashboard on contracts, TUNEPS
   connectors, ONMP monitoring, document drafting (BF07), OCR for scanned PDFs, legacy `.doc`.
4. **Confidentiality**: questions and passages go to Google (embeddings) and OpenRouter/DeepSeek
   (generation). AFI has not yet said which AI providers are allowed for confidential data.
5. **Answer quality**: the model sometimes adds a recommendation derived from neighbouring
   articles; it labels it, but answers still need human review. The 0.6 relevance threshold was
   tuned on two documents and should be re-checked when the base grows.
6. **Auth**: local accounts only (no AFI SSO/AD), no password reset UI, tokens in localStorage,
   no rate limiting. User creation by CLI (`npm run user:create`) or `POST /auth/users` (admin).
7. **Branding**: Monotype Koufi Bold is not embedded (licence); Arabic falls back to system fonts.
   No horizontal logo file was provided, so the vertical logo is used at small size.
8. **Secrets**: the old `backend/.env.example` with real keys is in the Git history and on GitHub;
   rotate the OpenRouter and Gemini keys and the Postgres password.
9. **OpenRouter credits**: during testing OpenRouter started returning 402 ("would exceed your available credits"). The chat then shows "service de génération indisponible". Add credits or switch `LLM_MODEL`/key before a demo.
10. Port 3001 on this laptop is used by another app (Dalila); the stack was tested with the API on
   3101 and the front on 3100.
