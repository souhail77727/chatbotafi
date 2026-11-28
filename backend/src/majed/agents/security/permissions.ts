import type { Role } from '../../../auth/auth.decorators';
import type { Domain } from '../../contracts/agent.types';

/**
 * Role-based capabilities of Majed (docs/MAJED_MULTI_AGENT_ARCHITECTURE.md §9).
 * Enforced in the backend only; the interface merely hides what is refused.
 */
export type Capability =
  | 'LEGAL_QA'
  | 'RULES_COMPUTE'
  | 'MARCHES_READ'
  | 'MARCHES_READ_ALL'
  | 'MARCHES_WRITE'
  | 'DECOMPTES_WRITE'
  | 'PORTFOLIO'
  | 'ALERTS_READ'
  | 'MONITORING'
  | 'KNOWLEDGE_ADMIN'
  | 'AUDIT_READ'
  | 'RULES_VALIDATE'
  | 'VALIDATION_REQUEST';

export const ROLE_CAPABILITIES: Record<Role, Capability[]> = {
  ADMIN: [
    'LEGAL_QA',
    'RULES_COMPUTE',
    'MARCHES_READ',
    'MARCHES_READ_ALL',
    'MARCHES_WRITE',
    'DECOMPTES_WRITE',
    'PORTFOLIO',
    'ALERTS_READ',
    'MONITORING',
    'KNOWLEDGE_ADMIN',
    'AUDIT_READ',
    'RULES_VALIDATE',
    'VALIDATION_REQUEST',
  ],
  DIRECTION: [
    'LEGAL_QA',
    'RULES_COMPUTE',
    'MARCHES_READ',
    'MARCHES_READ_ALL',
    'PORTFOLIO',
    'ALERTS_READ',
    'VALIDATION_REQUEST',
  ],
  MARCHES: [
    'LEGAL_QA',
    'RULES_COMPUTE',
    'MARCHES_READ',
    'MARCHES_WRITE',
    'ALERTS_READ',
    'VALIDATION_REQUEST',
  ],
  EXECUTION: [
    'LEGAL_QA',
    'RULES_COMPUTE',
    'MARCHES_READ',
    'MARCHES_WRITE',
    'ALERTS_READ',
    'VALIDATION_REQUEST',
  ],
  FINANCE: [
    'LEGAL_QA',
    'RULES_COMPUTE',
    'MARCHES_READ',
    'DECOMPTES_WRITE',
    'ALERTS_READ',
    'VALIDATION_REQUEST',
  ],
  AGENT: ['LEGAL_QA', 'RULES_COMPUTE'],
};

/** Which human roles may decide each type of validation request. */
export const DECISION_ROLES: Record<string, Role[]> = {
  ATTRIBUTION: ['DIRECTION'],
  NOTIFICATION: ['DIRECTION'],
  APPROBATION: ['DIRECTION'],
  SIGNATURE: ['DIRECTION'],
  PAIEMENT: ['FINANCE', 'DIRECTION'],
  DECOMPTE: ['FINANCE', 'DIRECTION'],
  AVENANT: ['DIRECTION'],
  RECEPTION: ['EXECUTION', 'DIRECTION'],
  RESILIATION: ['DIRECTION'],
  MODIFICATION_CONTRAT: ['DIRECTION'],
  ELIMINATION: ['DIRECTION'],
  AUTRE: ['DIRECTION', 'ADMIN'],
};

/** Capability needed by each assistant domain (portfolio = DG only). */
export const DOMAIN_CAPABILITY: Record<Domain, Capability> = {
  PASSATION: 'LEGAL_QA',
  EXECUTION: 'LEGAL_QA',
  DIRECTION: 'PORTFOLIO',
  GENERAL: 'LEGAL_QA',
};

export const ROLES: Role[] = [
  'ADMIN',
  'DIRECTION',
  'MARCHES',
  'EXECUTION',
  'FINANCE',
  'AGENT',
];

export function hasCapability(role: Role, capability: Capability): boolean {
  return (ROLE_CAPABILITIES[role] ?? []).includes(capability);
}

export function canDecide(role: Role, type: string): boolean {
  return (DECISION_ROLES[type] ?? DECISION_ROLES.AUTRE).includes(role);
}
