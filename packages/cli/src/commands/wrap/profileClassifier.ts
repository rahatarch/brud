import type {
  AdapterProfile,
  NormalizedInterfaceRepresentation,
  OperationSignature,
  ProfileConfig,
  ProfileEvidence,
  WrapDiagnostic,
} from './types.js';

/** A chosen profile with the evidence and a human-readable witness for it. */
export interface ProfileSelection {
  readonly profile: AdapterProfile;
  readonly evidence: ProfileEvidence;
  readonly witness: string;
}

/** The first, second and third parameter names of an operation, lower-cased and trimmed. */
interface LeadingBindings {
  readonly first: string;
  readonly second: string;
  readonly third: string;
  readonly count: number;
}

const REQUEST_NAME = /^(req|request)$/u;
const RESPONSE_NAME = /^(res|response|reply)$/u;
const EXPRESS_REQUEST = /^req$/u;
const EXPRESS_RESPONSE = /^res$/u;
const EXPRESS_CONTINUATION = /^next$/u;
const FASTIFY_REQUEST = /^request$/u;
const FASTIFY_REPLY = /^reply$/u;

function leadingBindings(operation: OperationSignature): LeadingBindings {
  const names = operation.bindings.map((binding) => binding.identifier.trim().toLowerCase());

  return {
    first: names[0] ?? '',
    second: names[1] ?? '',
    third: names[2] ?? '',
    count: names.length,
  };
}

function isExpressContract(bindings: LeadingBindings): boolean {
  if (!EXPRESS_REQUEST.test(bindings.first) || !EXPRESS_RESPONSE.test(bindings.second)) {
    return false;
  }

  if (bindings.count === 2) {
    return true;
  }

  return bindings.count === 3 && EXPRESS_CONTINUATION.test(bindings.third);
}

function isFastifyContract(bindings: LeadingBindings): boolean {
  return bindings.count === 2 && FASTIFY_REQUEST.test(bindings.first) && FASTIFY_REPLY.test(bindings.second);
}

/**
 * True when the operation has a request/response pair that is close to a web
 * contract but does not match a supported shape, such as a third parameter that
 * is not `next` or a `(req, response)` mix.
 */
function isAmbiguousWebShape(bindings: LeadingBindings): boolean {
  if (bindings.count < 2 || bindings.count > 3) {
    return false;
  }

  if (!REQUEST_NAME.test(bindings.first) || !RESPONSE_NAME.test(bindings.second)) {
    return false;
  }

  return !isExpressContract(bindings) && !isFastifyContract(bindings);
}

/** Chooses the profile for one operation from configuration first, then structure, then the default. */
export function classifyOperation(operation: OperationSignature, config: ProfileConfig = {}): ProfileSelection {
  const assigned = config.operations?.[operation.name];

  if (assigned !== undefined) {
    return {
      profile: assigned.profile,
      evidence: 'configured',
      witness: `"${operation.name}" is assigned profile "${assigned.profile}" by configuration`,
    };
  }

  if (config.setupHooks?.includes(operation.name) === true) {
    return {
      profile: 'L',
      evidence: 'setup-hook',
      witness: `"${operation.name}" is declared as a setup hook`,
    };
  }

  const bindings = leadingBindings(operation);

  if (isExpressContract(bindings)) {
    const shape = bindings.count === 3 ? `(${bindings.first}, ${bindings.second}, ${bindings.third})` : `(${bindings.first}, ${bindings.second})`;

    return {
      profile: 'W',
      evidence: 'express-contract',
      witness: `"${operation.name}" binds an Express request/response pair ${shape}`,
    };
  }

  if (isFastifyContract(bindings)) {
    return {
      profile: 'W',
      evidence: 'fastify-contract',
      witness: `"${operation.name}" binds a Fastify request/reply pair (${bindings.first}, ${bindings.second})`,
    };
  }

  return {
    profile: 'D',
    evidence: 'default',
    witness: `"${operation.name}" has no web or lifecycle evidence and delegates directly`,
  };
}

/** True when a structurally ambiguous web shape should be reported rather than silently classified. */
export function ambiguousWebDiagnostic(operation: OperationSignature, unitPath: string): WrapDiagnostic | undefined {
  const bindings = leadingBindings(operation);

  if (!isAmbiguousWebShape(bindings)) {
    return undefined;
  }

  return {
    code: 'WRAP_AMBIGUOUS_WEB_CONTRACT',
    message: `"${operation.name}" has a request/response pair that does not match a supported web contract; classified direct`,
    paths: [unitPath],
  };
}

/** Attaches a profile, its evidence and its witness to every operation in the unit. */
export function applyProfiles(nir: NormalizedInterfaceRepresentation, config: ProfileConfig = {}): NormalizedInterfaceRepresentation {
  const diagnostics: WrapDiagnostic[] = [];
  const operations = nir.operations.map((operation) => {
    const selection = classifyOperation(operation, config);

    if (selection.evidence === 'default') {
      const ambiguous = ambiguousWebDiagnostic(operation, nir.path);

      if (ambiguous !== undefined) {
        diagnostics.push(ambiguous);
      }
    }

    return {
      ...operation,
      profile: selection.profile,
      profileEvidence: selection.evidence,
      profileWitness: selection.witness,
    };
  });

  return {
    ...nir,
    operations,
    diagnostics: diagnostics.length === 0 ? nir.diagnostics : [...nir.diagnostics, ...diagnostics],
  };
}
