/**
 * End-to-end smoke test against a running AFI backend (real Postgres, Qdrant,
 * Gemini embeddings and LLM). Reads test accounts from .env.local:
 *   AFI_TEST_ADMIN_EMAIL / AFI_TEST_ADMIN_PASSWORD / AFI_TEST_AGENT_EMAIL / AFI_TEST_AGENT_PASSWORD
 *
 *   node scripts/e2e-smoke.mjs [apiUrl] [--ingest]
 *
 * --ingest uploads the PDFs in ../knowledge-base (skipped if already present).
 */
import { readFileSync, existsSync } from 'fs';

for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const API = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:3001';
const INGEST = process.argv.includes('--ingest');
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures++;
}

async function call(path, { token, method = 'GET', body, form } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function login(email, password) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  return r.json?.token;
}

const DOCS = [
  {
    file: '../knowledge-base/Decret_2014-1039_JORT_n22_2014.pdf',
    meta: {
      title: 'Décret n° 2014-1039 du 13 mars 2014 portant réglementation des marchés publics',
      sourceType: 'REGLEMENTAIRE',
      legalStatus: 'MODIFIE',
      reference: 'JORT n° 22 du 18 mars 2014',
      issuer: 'Présidence du Gouvernement',
      publishedAt: '2014-03-18',
      version: 'Texte initial publié au JORT (non consolidé)',
      sourceUrl: 'https://lois.tn/doc/16035',
    },
  },
  {
    file: '../knowledge-base/Decret_2018-416_modifiant_2014-1039.pdf',
    meta: {
      title: 'Décret gouvernemental n° 2018-416 du 11 mai 2018 modifiant le décret n° 2014-1039',
      sourceType: 'REGLEMENTAIRE',
      legalStatus: 'EN_VIGUEUR',
      reference: 'JORT n° 38 du 11 mai 2018',
      issuer: 'Présidence du Gouvernement',
      publishedAt: '2018-05-11',
      version: 'Texte publié au JORT',
      sourceUrl: 'https://lois.tn/doc/37308',
    },
  },
];

const health = await call('/health');
check('health: database and Qdrant reachable', health.json?.status === 'ok', JSON.stringify(health.json));

const admin = await login(process.env.AFI_TEST_ADMIN_EMAIL, process.env.AFI_TEST_ADMIN_PASSWORD);
const agent = await login(process.env.AFI_TEST_AGENT_EMAIL, process.env.AFI_TEST_AGENT_PASSWORD);
check('login admin', !!admin);
check('login agent', !!agent);
check('wrong password rejected (401)', (await call('/auth/login', { method: 'POST', body: { email: process.env.AFI_TEST_AGENT_EMAIL, password: 'wrong-password' } })).status === 401);
check('no token rejected (401)', (await call('/documents')).status === 401);
check('tampered token rejected (401)', (await call('/documents', { token: agent.slice(0, -2) + 'xx' })).status === 401);

const blob = new Blob([readFileSync(DOCS[1].file)], { type: 'application/pdf' });
const agentForm = new FormData();
agentForm.append('file', blob, 'x.pdf');
check('agent cannot upload (403)', (await call('/documents/upload', { token: agent, method: 'POST', form: agentForm })).status === 403);
check('agent cannot read audit (403)', (await call('/chat/audit', { token: agent })).status === 403);

const badForm = new FormData();
badForm.append('file', new Blob(['hello'], { type: 'application/zip' }), 'archive.zip');
const bad = await call('/documents/upload', { token: admin, method: 'POST', form: badForm });
check('unsupported format rejected (400)', bad.status === 400, bad.json?.message);

if (INGEST) {
  const existing = (await call('/documents', { token: admin })).json.map((d) => d.name);
  for (const doc of DOCS) {
    const name = doc.file.split('/').pop();
    if (existing.includes(name)) {
      console.log(`skip  ${name} already ingested`);
      continue;
    }
    const form = new FormData();
    form.append('file', new Blob([readFileSync(doc.file)], { type: 'application/pdf' }), name);
    for (const [k, v] of Object.entries(doc.meta)) form.append(k, v);
    const t0 = Date.now();
    const r = await call('/documents/upload', { token: admin, method: 'POST', form });
    check(`ingest ${name}`, r.status === 201 && r.json.document?.status === 'Ready', `${r.json.chunksCreated ?? r.json.message} chunks, ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  const dup = new FormData();
  dup.append('file', new Blob([readFileSync(DOCS[1].file)], { type: 'application/pdf' }), 'copie.pdf');
  check('duplicate content rejected (409)', (await call('/documents/upload', { token: admin, method: 'POST', form: dup })).status === 409);
}

const stats = (await call('/documents/stats', { token: agent })).json;
check('Qdrant points = chunks in Postgres', stats.vectorStore.points === stats.chunks, `${stats.vectorStore.points} points / ${stats.chunks} chunks`);

const search = (await call(`/documents/search?query=${encodeURIComponent('seuils procédure simplifiée travaux')}`, { token: agent })).json;
check('retrieval: Art. 50 in top 3 for thresholds query', search.results.slice(0, 3).some((r) => r.article === 'Art. 50'), search.results.slice(0, 3).map((r) => `${r.article} ${r.score.toFixed(3)}`).join(', '));

const questions = [
  { q: 'Quels sont les seuils de la procédure simplifiée pour des marchés de travaux ?', expectArticle: 'Art. 50', expectText: /200[ .]?000/ },
  { q: 'Dans quel délai le règlement définitif doit-il être soumis à la commission de contrôle des marchés ?', expectArticle: 'Art. 104', expectText: /90|quatre-vingt-dix/ },
  { q: 'ما هي حالات اللجوء إلى الإجراءات المبسطة في الصفقات العمومية؟', expectArabic: true },
  { q: 'Quelle est la recette du couscous au poisson ?', expectNoAnswer: true },
];

let chatId;
for (const item of questions) {
  const t0 = Date.now();
  const r = await call('/chat', { token: agent, method: 'POST', body: { message: item.q, chatId } });
  chatId = r.json.chatId ?? chatId;
  const secs = Math.round((Date.now() - t0) / 1000);
  if (r.status !== 201) {
    check(`chat: ${item.q}`, false, `${r.status} ${JSON.stringify(r.json)}`);
    continue;
  }
  console.log(`\n----- Q: ${item.q}\n${r.json.answer}\n  sources: ${r.json.sources.map((s) => `${s.key} ${s.article ?? '-'} (${s.score})`).join(', ') || 'none'}  [${secs}s]\n`);
  if (item.expectArticle) {
    check(`chat cites ${item.expectArticle}`, r.json.sources.some((s) => s.article === item.expectArticle) && r.json.answer.includes(item.expectArticle.replace('Art. ', '')));
    check('chat answer contains expected fact', item.expectText.test(r.json.answer));
  }
  if (item.expectArabic) check('Arabic question answered in Arabic', /[؀-ۿ]{10}/.test(r.json.answer));
  if (item.expectNoAnswer) {
    const declined = r.json.noSource || /ne figure pas|pas dans la base|pas disponible|hors/i.test(r.json.answer);
    check('off-topic question not answered from general knowledge', declined, r.json.noSource ? 'no source retrieved' : 'LLM declined');
  }
}

const history = (await call(`/chat/history/${chatId}`, { token: agent })).json;
check('conversation history saved with sources', history.length === questions.length && Array.isArray(history[0].sources) && history[0].sources.length > 0);
check('another user cannot read this chat (403)', (await call(`/chat/history/${chatId}`, { token: admin })).status === 403);

const flag = await call(`/chat/conversations/${history[0].id}/flag`, { token: agent, method: 'POST', body: { feedback: 'Test de signalement (e2e)' } });
check('flag an answer', flag.status === 201 && flag.json.flagged === true);
const audit = (await call('/chat/audit?flagged=true', { token: admin })).json;
check('flag visible in admin audit journal', audit.some((t) => t.id === history[0].id));

const art50 = await call('/tools/procedure-simplifiee', { token: agent, method: 'POST', body: { nature: 'TRAVAUX', montantTTC: 500000 } });
check('Art. 50 tool: 500 000 DT travaux = ELIGIBLE', art50.json.result === 'ELIGIBLE');

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures ? 1 : 0);
