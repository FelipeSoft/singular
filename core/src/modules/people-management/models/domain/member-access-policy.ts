import type { MemberAffiliationType } from './member-affiliation-type';
import { PeopleManagementDomainError } from './people-management-domain-error';

/** Perfis do ator (mesmos valores de `UserRole`, ADR-018). */
export type ActorRole = MemberAffiliationType;

const MANAGERS: readonly ActorRole[] = ['ADMINISTRATIVE_STAFF', 'COORDINATOR'];

/**
 * RBAC do People Management (spec 03 §People Management). Gestão de cadastro é da secretaria e da
 * coordenação; a secretaria não gerencia o cadastro de coordenadores, como nas contas (ADR-014).
 */
export const MemberAccessPolicy = {
  isManager(role: ActorRole): boolean {
    return MANAGERS.includes(role);
  },

  /** Cadastrar, vincular conta, inativar, reativar e editar cadastro de terceiros. */
  assertCanManage(actorRole: ActorRole, targetAffiliation: MemberAffiliationType | null, details: string): void {
    if (!MANAGERS.includes(actorRole)) throw PeopleManagementDomainError.forbidden(details);
    if (actorRole === 'ADMINISTRATIVE_STAFF' && targetAffiliation === 'COORDINATOR') {
      throw PeopleManagementDomainError.forbidden(details);
    }
  },
};
