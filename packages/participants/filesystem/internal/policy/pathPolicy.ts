import type { OperationAccess } from '../validation/contracts/IValidationService.js';
import type { WorkspaceViolationRule } from '../workspace/contracts/errors.js';
import { WorkspaceIgnoreRules, type IgnoreRulesRegistry } from '../validation/model/ignoreRules.js';
import { isA10ProtectedPath, normalizePolicyPath } from '../validation/model/policy.js';

/** Result of evaluating workspace path policy. */
export type PathPolicyDecision =
  | { readonly ok: true }
  | { readonly ok: false; readonly rule: WorkspaceViolationRule; readonly reason: string };

/**
 * Filesystem-owned path policy: the A10 protected-path denylist and the
 * user-owned `.brudignore` rules. Containment geometry stays in the internal
 * workspace authority; this policy can never widen it.
 */
export class PathPolicy {
  constructor(private readonly ignoreRules: IgnoreRulesRegistry) {}

  async evaluate(
    relativePath: string,
    _access: OperationAccess,
    root: string,
  ): Promise<PathPolicyDecision> {
    const candidate = normalizePolicyPath(relativePath);

    if (candidate.length === 0) {
      return { ok: true };
    }

    if (isA10ProtectedPath(candidate)) {
      return {
        ok: false,
        rule: 'PROTECTED_PATH_DENIED',
        reason: `path "${candidate}" is protected by the filesystem policy`,
      };
    }

    const rules = await this.ignoreRules.rulesFor(root);

    if (rules !== WorkspaceIgnoreRules.empty && rules.isIgnored(candidate)) {
      return {
        ok: false,
        rule: 'PATH_IGNORED_BY_USER',
        reason: `path "${candidate}" is ignored by .brudignore`,
      };
    }

    return { ok: true };
  }
}
