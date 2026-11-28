/**
 * Fictitious demonstration contracts for Majed (isDemo = true, references
 * prefixed "DEMO-"). They are NOT AFI data: they only let the execution and
 * Direction Générale assistants be shown and tested without real data.
 *
 *   npm run demo:seed          create / refresh the demo contracts
 *   npm run demo:seed -- --remove   delete them (only rows with isDemo = true)
 */
import '../src/load-env';
import { PrismaClient } from '@prisma/client';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

const DEMO = [
  {
    reference: 'DEMO-AO-01/2026',
    objet:
      'DÉMO — Travaux d’aménagement d’une zone industrielle fictive (lot unique)',
    nature: 'TRAVAUX',
    procedure: 'APPEL_OFFRES',
    status: 'EN_EXECUTION',
    direction: 'DEMO',
    annee: 2026,
    montantEstime: 2_400_000,
    montantContrat: 2_250_000,
    titulaire: 'Entreprise fictive A',
    datePrevueLancement: d('2026-01-15'),
    dateLancement: d('2026-02-20'),
    dateNotification: d('2026-04-01'),
    delaiExecution: 180,
    delaiUnite: 'CALENDAIRES',
    delaiSource: 'DÉMO — CCAP fictif, article 8',
    penaliteTauxJournalier: 0.001,
    penaliteBase: 'MONTANT_CONTRAT',
    penaliteSource: 'DÉMO — CCAP fictif, article 12 (1/1000 par jour)',
    avancementPhysique: 55,
    avancementPrevu: 80,
    ordres: [
      {
        numero: 'OS-1',
        type: 'DEMARRAGE',
        date: d('2026-04-15'),
        validated: true,
      },
      { numero: 'OS-2', type: 'ARRET', date: d('2026-06-01'), validated: true },
      {
        numero: 'OS-3',
        type: 'REPRISE',
        date: d('2026-06-21'),
        validated: true,
      },
    ],
    garanties: [
      {
        type: 'DEFINITIVE',
        montant: 67_500,
        dateEcheance: d('2026-12-20'),
        status: 'ACTIVE',
      },
    ],
    decomptes: [
      {
        numero: 'DP-1',
        type: 'PROVISOIRE',
        montant: 450_000,
        dateDepot: d('2026-07-05'),
        dateConstatation: d('2026-07-10'),
        dateMandatement: d('2026-08-01'),
        datePaiement: d('2026-08-10'),
        montantPaye: 450_000,
        status: 'PAYE',
      },
      {
        numero: 'DP-2',
        type: 'PROVISOIRE',
        montant: 380_000,
        dateDepot: d('2026-09-28'),
        dateConstatation: d('2026-10-02'),
        status: 'CONSTATE',
      },
    ],
  },
  {
    reference: 'DEMO-AO-02/2026',
    objet: 'DÉMO — Mission de suivi et de contrôle des travaux (fictive)',
    nature: 'ETUDES',
    procedure: 'APPEL_OFFRES',
    status: 'EN_EXECUTION',
    direction: 'DEMO',
    annee: 2026,
    montantContrat: 180_000,
    titulaire: 'Bureau d’études fictif B',
    dateNotification: d('2026-05-10'),
    delaiExecution: 365,
    delaiUnite: 'CALENDAIRES',
    delaiSource: 'DÉMO — contrat fictif',
    avancementPhysique: 40,
    avancementPrevu: 45,
    ordres: [
      {
        numero: 'OS-1',
        type: 'DEMARRAGE',
        date: d('2026-05-20'),
        validated: true,
      },
    ],
    garanties: [],
    decomptes: [],
  },
  {
    reference: 'DEMO-CS-03/2026',
    objet:
      'DÉMO — Acquisition de matériel informatique (procédure simplifiée fictive)',
    nature: 'FOURNITURES',
    secteurTic: true,
    procedure: 'PROCEDURE_SIMPLIFIEE',
    status: 'EN_EXECUTION',
    direction: 'DEMO',
    annee: 2026,
    montantContrat: 150_000,
    titulaire: 'Fournisseur fictif C',
    dateNotification: d('2026-06-01'),
    delaiExecution: 60,
    // Unit deliberately missing: Majed must ask for it instead of guessing.
    ordres: [
      {
        numero: 'OS-1',
        type: 'DEMARRAGE',
        date: d('2026-06-10'),
        validated: false,
      },
    ],
    garanties: [
      {
        type: 'DEFINITIVE',
        montant: 4_500,
        dateEcheance: d('2026-10-01'),
        status: 'ACTIVE',
      },
    ],
    decomptes: [],
  },
  {
    reference: 'DEMO-AO-04/2026',
    objet: 'DÉMO — Travaux de réseau d’assainissement (programmé, fictif)',
    nature: 'TRAVAUX',
    procedure: 'APPEL_OFFRES',
    status: 'PROGRAMME',
    direction: 'DEMO',
    annee: 2026,
    montantEstime: 900_000,
    datePrevueLancement: d('2026-09-01'),
    ordres: [],
    garanties: [],
    decomptes: [],
  },
];

async function main() {
  const prisma = new PrismaClient();
  if (process.argv.includes('--remove')) {
    const r = await prisma.marche.deleteMany({ where: { isDemo: true } });
    console.log(`${r.count} demo contracts removed.`);
    await prisma.$disconnect();
    return;
  }
  for (const { ordres, garanties, decomptes, ...m } of DEMO) {
    await prisma.marche.deleteMany({
      where: { reference: m.reference, isDemo: true },
    });
    const exists = await prisma.marche.findUnique({
      where: { reference: m.reference },
    });
    if (exists) {
      console.log(
        `Skipped ${m.reference}: a non-demo contract uses this reference.`,
      );
      continue;
    }
    await prisma.marche.create({
      data: {
        ...m,
        isDemo: true,
        ordres: { create: ordres },
        garanties: { create: garanties },
        decomptes: { create: decomptes },
      },
    });
    console.log(`Demo contract ${m.reference} created.`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
