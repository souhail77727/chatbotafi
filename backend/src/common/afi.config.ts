import { ConfigService } from '@nestjs/config';

/** Public AFI identity used by the assistant. Override any value in .env. */
export function afiIdentity(config: ConfigService) {
  return {
    assistantName:
      config.get<string>('AFI_ASSISTANT_NAME') ||
      'Assistant Marchés Publics AFI',
    organisation:
      'Agence Foncière Industrielle (AFI) — الوكالة العقارية الصناعية',
    escalationContact:
      config.get<string>('AFI_ESCALATION_CONTACT') ||
      'le service des marchés de l’AFI ou l’administrateur juridique désigné',
  };
}
