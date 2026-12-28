import { HttpStatus } from '@nestjs/common';
import type { Permission } from '@bunora/shared';
import { BusinessRuleError, Forbidden } from '../http/errors';

/**
 * Who is making the request and what they may do. Built once per request by
 * AuthGuard from the session; services receive it explicitly so tenant and
 * branch scoping can never be forgotten.
 */
export class AuthContext {
  constructor(
    readonly sessionId: string,
    readonly userId: string,
    readonly fullName: string,
    readonly email: string,
    private readonly _businessId: string | null,
    readonly timezone: string,
    readonly isPlatformAdmin: boolean,
    readonly permissions: ReadonlySet<Permission>,
    readonly allBranches: boolean,
    /** Branches the user may act in. For all-branch users: every branch of the business. */
    readonly branchIds: readonly string[],
    readonly mustChangePassword: boolean,
    readonly ip?: string,
    readonly userAgent?: string,
  ) {}

  /** The tenant. Throws for platform administrators, who own no business data. */
  get businessId(): string {
    if (!this._businessId) throw new Forbidden('This action requires a business account.', 'NO_BUSINESS');
    return this._businessId;
  }

  get hasBusiness(): boolean {
    return this._businessId !== null;
  }

  can(permission: Permission): boolean {
    return this.permissions.has(permission);
  }

  canAny(...permissions: Permission[]): boolean {
    return permissions.some((p) => this.permissions.has(p));
  }

  assert(permission: Permission): void {
    if (!this.can(permission)) throw new Forbidden();
  }

  canAccessBranch(branchId: string): boolean {
    // Always checked against the business’s own branch ids, so a foreign id is refused even for owners.
    return this.branchIds.includes(branchId);
  }

  assertBranch(branchId: string): void {
    if (!this.canAccessBranch(branchId)) {
      throw new BusinessRuleError('BRANCH_FORBIDDEN', 'You do not have access to this branch.', HttpStatus.FORBIDDEN);
    }
  }

  /**
   * Branch filter for queries. Returns the requested branch (after checking access),
   * or every accessible branch. `null` means "no restriction" (all-branch users, no filter).
   */
  branchScope(requested?: string | null): string[] | null {
    if (requested) {
      this.assertBranch(requested);
      return [requested];
    }
    return this.allBranches ? null : [...this.branchIds];
  }
}
