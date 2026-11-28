-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "agentRunId" INTEGER,
ADD COLUMN     "assistant" TEXT,
ADD COLUMN     "intent" TEXT,
ADD COLUMN     "language" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "direction" TEXT;

-- CreateTable
CREATE TABLE "Marche" (
    "id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "objet" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "secteurTic" BOOLEAN NOT NULL DEFAULT false,
    "procedure" TEXT NOT NULL DEFAULT 'APPEL_OFFRES',
    "status" TEXT NOT NULL DEFAULT 'PROGRAMME',
    "direction" TEXT,
    "annee" INTEGER,
    "montantEstime" DOUBLE PRECISION,
    "montantContrat" DOUBLE PRECISION,
    "titulaire" TEXT,
    "datePrevueLancement" TIMESTAMP(3),
    "dateLancement" TIMESTAMP(3),
    "dateOuverture" TIMESTAMP(3),
    "dateNotification" TIMESTAMP(3),
    "delaiExecution" INTEGER,
    "delaiUnite" TEXT,
    "delaiSource" TEXT,
    "penaliteTauxJournalier" DOUBLE PRECISION,
    "penaliteBase" TEXT,
    "penalitePlafond" DOUBLE PRECISION,
    "penaliteSource" TEXT,
    "avancementPhysique" DOUBLE PRECISION,
    "avancementPrevu" DOUBLE PRECISION,
    "confidential" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Marche_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarcheAccess" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "marcheId" INTEGER NOT NULL,

    CONSTRAINT "MarcheAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrdreService" (
    "id" SERIAL NOT NULL,
    "marcheId" INTEGER NOT NULL,
    "numero" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "jours" INTEGER,
    "objet" TEXT,
    "pieceRef" TEXT,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrdreService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Avenant" (
    "id" SERIAL NOT NULL,
    "marcheId" INTEGER NOT NULL,
    "numero" TEXT NOT NULL,
    "objet" TEXT NOT NULL,
    "montantDelta" DOUBLE PRECISION,
    "joursDelta" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'PROJET',
    "dateSignature" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Avenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Decompte" (
    "id" SERIAL NOT NULL,
    "marcheId" INTEGER NOT NULL,
    "numero" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'PROVISOIRE',
    "montant" DOUBLE PRECISION NOT NULL,
    "dateDepot" TIMESTAMP(3),
    "dateConstatation" TIMESTAMP(3),
    "dateMandatement" TIMESTAMP(3),
    "datePaiement" TIMESTAMP(3),
    "montantPaye" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'DEPOSE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Decompte_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Garantie" (
    "id" SERIAL NOT NULL,
    "marcheId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "montant" DOUBLE PRECISION,
    "banque" TEXT,
    "dateEmission" TIMESTAMP(3),
    "dateEcheance" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Garantie_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reception" (
    "id" SERIAL NOT NULL,
    "marcheId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "reserves" TEXT,
    "pvRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reception_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicHoliday" (
    "id" SERIAL NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "PublicHoliday_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleValidation" (
    "id" SERIAL NOT NULL,
    "ruleCode" TEXT NOT NULL,
    "ruleVersion" TEXT NOT NULL,
    "validatedById" INTEGER,
    "comment" TEXT,
    "validatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RuleValidation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "basis" JSONB,
    "marcheId" INTEGER,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ValidationRequest" (
    "id" SERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "draft" TEXT NOT NULL,
    "payload" JSONB,
    "marcheId" INTEGER,
    "requestedById" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedById" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ValidationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentRun" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "question" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "assistant" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "agents" JSONB NOT NULL,
    "trace" JSONB NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "action" TEXT NOT NULL,
    "resource" TEXT,
    "resourceId" TEXT,
    "outcome" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WatchSource" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastCheckedAt" TIMESTAMP(3),
    "lastHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WatchSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WatchSnapshot" (
    "id" SERIAL NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL,
    "httpStatus" INTEGER,
    "hash" TEXT,
    "changed" BOOLEAN NOT NULL DEFAULT false,
    "links" JSONB,
    "newLinks" JSONB,
    "error" TEXT,

    CONSTRAINT "WatchSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Marche_reference_key" ON "Marche"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "MarcheAccess_userId_marcheId_key" ON "MarcheAccess"("userId", "marcheId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicHoliday_date_key" ON "PublicHoliday"("date");

-- CreateIndex
CREATE UNIQUE INDEX "RuleValidation_ruleCode_ruleVersion_key" ON "RuleValidation"("ruleCode", "ruleVersion");

-- CreateIndex
CREATE UNIQUE INDEX "Alert_key_key" ON "Alert"("key");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WatchSource_url_key" ON "WatchSource"("url");

-- AddForeignKey
ALTER TABLE "MarcheAccess" ADD CONSTRAINT "MarcheAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarcheAccess" ADD CONSTRAINT "MarcheAccess_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdreService" ADD CONSTRAINT "OrdreService_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Avenant" ADD CONSTRAINT "Avenant_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Decompte" ADD CONSTRAINT "Decompte_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Garantie" ADD CONSTRAINT "Garantie_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reception" ADD CONSTRAINT "Reception_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_marcheId_fkey" FOREIGN KEY ("marcheId") REFERENCES "Marche"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchSnapshot" ADD CONSTRAINT "WatchSnapshot_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "WatchSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

