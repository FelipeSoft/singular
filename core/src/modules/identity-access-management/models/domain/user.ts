import type { CreateUserInput } from './create-user-input';
import { isValidEmail, normalizeEmail } from './email';
import { IamDomainError, type ValidationViolation } from './iam-domain-error';
import { hashPassword, verifyPasswordHash } from './password-hasher';
import { checkPasswordPolicy, type PasswordPolicyViolation } from './password-policy';
import { resolveUserDeps, type UserDeps } from './user-deps';
import type { UserProps } from './user-props';
import { isUserRole, type UserRole } from './user-role';
import { UserStatus } from './user-status';

const MSG_INVALID_EMAIL = 'Invalid email format';
const MSG_COMPLEXITY = 'Password does not meet complexity requirements';
const MSG_NEW_PASSWORD_SHORT = 'New password must be at least 8 characters long';

function passwordMessage(violation: PasswordPolicyViolation, field: string): string {
  if (violation === 'TOO_SHORT' && field === 'newPassword') return MSG_NEW_PASSWORD_SHORT;
  if (violation === 'TOO_SHORT') return 'Password must be at least 8 characters long';
  if (violation === 'TOO_LONG') return 'Password must be at most 128 characters long';
  return MSG_COMPLEXITY;
}

function copyProps(props: UserProps): UserProps {
  return {
    ...props,
    createdAt: new Date(props.createdAt.getTime()),
    updatedAt: new Date(props.updatedAt.getTime()),
  };
}

/** Agregado raiz `User` (spec §4.5.1). */
export class User {
  private props: UserProps;

  private constructor(
    props: UserProps,
    private readonly deps: UserDeps,
  ) {
    this.props = copyProps(props);
  }

  /** Cria usuário `ACTIVE` com UUIDv7. Async porque o hash Argon2id é assíncrono (A1). */
  static async create(input: CreateUserInput, deps: Partial<UserDeps> = {}): Promise<User> {
    const resolved = resolveUserDeps(deps);
    const violations: ValidationViolation[] = [];

    const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
    if (!isValidEmail(email)) violations.push({ field: 'email', message: MSG_INVALID_EMAIL });

    const plain = input.plainPassword;
    if (typeof plain !== 'string') {
      violations.push({ field: 'plainPassword', message: MSG_COMPLEXITY });
    } else {
      const violation = checkPasswordPolicy(plain);
      if (violation) {
        violations.push({ field: 'plainPassword', message: passwordMessage(violation, 'plainPassword') });
      }
    }

    if (!isUserRole(input.role)) violations.push({ field: 'role', message: 'Invalid role' });

    if (violations.length > 0) throw IamDomainError.validation(violations);

    const passwordHash = await hashPassword(input.plainPassword);
    const now = resolved.now();
    return new User(
      {
        userId: resolved.generateId(),
        email,
        passwordHash,
        role: input.role,
        status: UserStatus.ACTIVE,
        createdAt: now,
        updatedAt: new Date(now.getTime()),
      },
      resolved,
    );
  }

  /** Reidrata o agregado a partir do banco. Não revalida nem recalcula o hash. */
  static with(props: UserProps, deps: Partial<UserDeps> = {}): User {
    return new User(props, resolveUserDeps(deps));
  }

  /**
   * Atualiza e-mail e/ou senha. Todas as validações e o hash acontecem antes de qualquer
   * mutação, então uma falha nunca deixa o agregado parcialmente alterado.
   */
  async updateAuthenticationPair(email: string | null, newPassword: string | null): Promise<void> {
    if (this.props.status !== UserStatus.ACTIVE) throw IamDomainError.userInactive(this.props.userId);

    const emailProvided = typeof email === 'string' && email.trim().length > 0;
    const passwordProvided = typeof newPassword === 'string' && newPassword.length > 0;
    if (!emailProvided && !passwordProvided) {
      throw IamDomainError.validation([
        { field: 'body', message: 'At least one of email or newPassword must be provided' },
      ]);
    }

    const violations: ValidationViolation[] = [];

    let nextEmail: string | null = null;
    if (emailProvided) {
      const normalized = normalizeEmail(email);
      if (isValidEmail(normalized)) nextEmail = normalized;
      else violations.push({ field: 'email', message: MSG_INVALID_EMAIL });
    }

    if (passwordProvided) {
      const violation = checkPasswordPolicy(newPassword);
      if (violation) {
        violations.push({ field: 'newPassword', message: passwordMessage(violation, 'newPassword') });
      }
    }

    if (violations.length > 0) throw IamDomainError.validation(violations);

    const emailChanged = nextEmail !== null && nextEmail !== this.props.email;
    if (!emailChanged && !passwordProvided) return; // no-op: nada muda, nem updatedAt

    const nextHash = passwordProvided ? await hashPassword(newPassword) : null;

    if (emailChanged && nextEmail !== null) this.props.email = nextEmail;
    if (nextHash !== null) this.props.passwordHash = nextHash;
    this.props.updatedAt = this.deps.now();
  }

  async verifyPassword(plainPassword: string): Promise<boolean> {
    return verifyPasswordHash(this.props.passwordHash, plainPassword);
  }

  /** `ACTIVE → INACTIVE`. A regra de auto-inativação depende do ator e fica no service. */
  inactivate(): void {
    this.transitionTo(UserStatus.INACTIVE);
  }

  /** `INACTIVE → ACTIVE`. */
  activate(): void {
    this.transitionTo(UserStatus.ACTIVE);
  }

  toSnapshot(): UserProps {
    return copyProps(this.props);
  }

  get userId(): string {
    return this.props.userId;
  }

  get email(): string {
    return this.props.email;
  }

  get role(): UserRole {
    return this.props.role;
  }

  get status(): UserStatus {
    return this.props.status;
  }

  get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }

  get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }

  private transitionTo(target: UserStatus): void {
    if (this.props.status === target) {
      throw IamDomainError.invalidStatusTransition(this.props.status, target);
    }
    this.props.status = target;
    this.props.updatedAt = this.deps.now();
  }
}
