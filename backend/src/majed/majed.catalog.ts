/** Machine-readable catalogue of the Majed assistants and agents (GET /majed/assistants). */
export const MAJED_CATALOG = {
  name: 'Majed',
  assistants: [
    {
      id: 'GENERAL',
      name: 'Majed (routage automatique)',
      mission:
        'Point d’entrée unique : comprend la demande, choisit l’assistant et les agents.',
    },
    {
      id: 'PASSATION',
      name: 'Assistant Passation',
      mission:
        'De la programmation à la notification : règles, seuils, délais de procédure, pièces, comparaison arithmétique des offres.',
      intents: [
        'LEGAL_QA',
        'THRESHOLD_CHECK',
        'PROCEDURE_DEADLINE',
        'DOSSIER_CHECKLIST',
        'OFFER_COMPARISON',
      ],
      examples: [
        'Un marché de travaux estimé à 350 000 DT TTC peut-il suivre la procédure simplifiée ?',
        'Ouverture des offres le 15/12/2026 : avant quelle date convoquer la commission ?',
        'Quel est le rôle de la commission d’achats spécifique aux marchés à procédure simplifiée ?',
      ],
    },
    {
      id: 'EXECUTION',
      name: "Assistant Suivi d'exécution",
      mission:
        'Après la notification : OS, délais, retards, pénalités, décomptes, garanties, réceptions, règlement définitif.',
      intents: [
        'EXECUTION_STATUS',
        'PENALTY_CALC',
        'PAYMENT_DEADLINE',
        'FINAL_SETTLEMENT',
        'GUARANTEE_ALERTS',
      ],
      examples: [
        'Calcule les pénalités de retard du marché DEMO-AO-01/2026',
        'Décompte constaté le 02/11/2026 : date limite de mandatement ?',
        'Réception définitive le 10/09/2026 : quand soumettre le règlement définitif ?',
      ],
    },
    {
      id: 'DIRECTION',
      name: 'Assistant Direction Générale',
      mission:
        'Vue consolidée du portefeuille : retards, risques, engagements, paiements, échéances, synthèses.',
      intents: [
        'PORTFOLIO_LATE',
        'PORTFOLIO_RISK',
        'PORTFOLIO_FINANCE',
        'PORTFOLIO_DEADLINES',
        'PORTFOLIO_SUMMARY',
      ],
      examples: [
        'Quels sont les marchés actuellement en retard ?',
        'Quels marchés présentent les risques les plus importants ?',
        'Prépare une synthèse de la situation des marchés pour la Direction Générale',
      ],
    },
  ],
  agents: [
    {
      id: 'LegalRag',
      name: 'Agent juridique',
      tools: ['Qdrant', 'recherche lexicale Postgres', 'LLM (OpenRouter)'],
    },
    {
      id: 'RulesEngine',
      name: 'Moteur de règles',
      tools: ['fonctions déterministes', 'registre versionné', 'jours fériés'],
    },
    {
      id: 'DocumentIntelligence',
      name: 'Agent documentaire',
      tools: [
        'extraction par motifs',
        'comparaison par article',
        'contrôles arithmétiques',
      ],
    },
    { id: 'Analytics', name: 'Agent analytique', tools: ['Prisma (lecture)'] },
    {
      id: 'Monitoring',
      name: 'Agent de veille',
      tools: ['HTTP GET', 'empreinte SHA-256'],
    },
    {
      id: 'Security',
      name: 'Agent de contrôle',
      tools: ['RBAC', 'périmètre par marché', 'journal d’audit'],
    },
  ],
};
