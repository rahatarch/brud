# RFC-0001: The Brud Wrap Compiler Engine

| Field | Value |
|:--|:--|
| **Identifier** | RFC-0001 |
| **Status** | Proposed |
| **Date** | 2026-12-07 |
| **Domain** | Interface exposure synthesis, static analysis, composition projection |
| **Audience** | Kernel and tooling contributors, composition builders, security reviewers |
| **Tracking issue** | [#157](https://github.com/rahatarch/brud/issues/157) |
| **Supersedes** | The initial proposal tracked as issue #155 and pull request #156 |
| **Boundary** | Specification only. No runtime, package, or behavioural change is proposed. |

This is a systems architecture specification. It defines models, boundary
contracts, state machines, invariants, and guarantees. It does not define an
implementation, and it is deliberately free of language syntax, framework
internals, file extensions, and library APIs. Where a construct has a different
surface form in every language, this document names the construct and constrains
its observable properties, never the notation that expresses it.

The one place a concrete language family appears is the declared scope of the
frontend (Section 1.6). That is a statement about which input family this
revision covers, not a dependency on that family's syntax.

Notation and definitions are fixed in [Appendix A](#appendix-a-notation-and-definitions).
The forward contract for future frontends is [Appendix B](#appendix-b-the-normalized-interface-representation).

---

## 1. Abstract and Core Philosophy

### 1.1 Abstract

The Brud Wrap Compiler is a deterministic transformation that reads a host
codebase as an unmutated black box and synthesises, beside it, a capability
surface that mirrors the host's structure exactly. Each compiled source unit
yields two outputs: a **mirrored unit adapter** that owns no behaviour and
delegates every operation to its supplier module inside the same participant at
runtime, and a **manifest fragment**
that projects the unit's exported operations into the participant manifest model
the kernel already admits. A fourth stage reconciles the fragment set into the
aggregate composition manifest.

The compiler performs no semantic analysis of host behaviour. It does not
execute the host, does not evaluate whether an operation is meaningful, and does
not infer what an operation intends. It derives, from static evidence, which
interfaces exist, what each accepts, and where each lives — and it exposes
exactly that.

### 1.2 The guiding invariant

Every section of this document follows from one statement:

> **Brud Wrap is an interface exposure compiler, not an application behavior
> interpreter. It automates interface exposure, not application semantics.**

The statement is a scope restriction with teeth. It fixes what evidence the
compiler may use (static declarations of interfaces) and what conclusions it may
draw (what is exposed, what it accepts, where it lives). It forbids the class of
design in which the compiler guesses behaviour: inferring that a function is a
request handler from its name, deciding that a module is stateful because its
file name contains a suggestive word, or synthesising an input schema by
imagining what a caller would probably pass.

The prohibition exists because behavioural inference cannot be made sound.
Interface exposure can be: exports are declared, parameter bindings are
declared, paths are declared, and a type resolved within its own unit is
declared. Behaviour is not declared anywhere. A compiler that infers interface
from behaviour is guessing about a fact it cannot see; a compiler that derives
interface from declarations is reading a fact that is written down. Section 3
institutionalises this distinction by making every heuristic an explicit
diagnostic rather than a silent decision.

### 1.3 The discovery bottleneck

An autonomous agent placed in an unfamiliar repository must first answer a
mundane question before it can do anything useful: what can this codebase do?
Current practice answers it by reading files, searching for export statements,
and reconstructing callable signatures from prose and incidental structure. In
repositories of 50,000 to 500,000 lines this consumes a substantial fixed cost
per session — commonly five to fifteen minutes — and the cost is paid again on
every session, by every agent, against every commit.

Four properties make the cost a structural defect rather than an inefficiency.

**It does not persist.** The result of discovery is a conclusion held in a
conversation, not an artifact on disk. It cannot be reviewed, diffed, cached,
tested, or audited. Two sessions over the same commit may reach different
conclusions and neither is checkable after the fact.

**It is not deterministic.** Inference from prose is probabilistic. The same
question asked twice, or two models asked it once, may disagree about arity,
parameter order, optionality, or whether a symbol is public. Non-determinism is
acceptable in dialogue and unacceptable at a system boundary, because a boundary
must fail predictably to be defended.

**It is not bounded.** There is no rule that says discovery is complete. An
agent stops when it believes it has read enough, which is a judgement, not a
proof. A capability that exists and was not found is indistinguishable from a
capability that does not exist.

**It must be corrected by hand.** Because the result is not derived, it must be
described. A person writes the description, a person maintains it, and it is
silently wrong from the first interface change onward. The maintenance burden
grows with the repository, so the largest repositories — where the bottleneck
costs most — accumulate the least reliable descriptions.

The bottleneck is therefore not "reading is slow". It is that the discovery
result has none of the properties a boundary requires: persistence,
determinism, boundedness, and derivability.

### 1.4 Why the two obvious alternatives fail

**Rewrite the application to expose a surface.** This makes the host depend on
the consumer. The team then owns code that exists for a reason unrelated to its
product, every refactor must respect an interface it did not choose, and the
dependency runs in the wrong direction: the platform's convenience shapes the
application's design. It also puts an irreversible edit between the host and its
own history, which is the worst place to put one.

**Hand-maintain a single monolithic description.** This collapses a structured
tree into one artifact and loses four things at once: the correspondence between
a capability and its location, so a reader cannot tell which part of the
repository a capability belongs to; the ability to review a change as a diff
localised to one area; the ability to regenerate after a code change, so the
description drifts silently; and the distinction between an exported interface
and an internal helper, which can then be preserved only by manual omission —
precisely the judgement most likely to be wrong and least likely to be noticed
when it is.

Both alternatives fail for the same underlying reason. Each converts a
derivation problem into a maintenance problem, and maintenance does not scale
with the thing being maintained.

### 1.5 Mission

> Synthesise a deterministic, reviewable, and complete capability surface for an
> unmodified host codebase in sub-second time per 50,000 lines, without human
> prompt engineering and without a single edit to host code.

Sub-second is a design constraint, not an aspiration. A transform that takes
minutes cannot run on save, cannot sit inside an agent loop, and therefore
cannot be kept current. Currency is what makes the surface trustworthy, and
latency is what makes currency affordable. Sections 4 and 5 exist to make this
bound measurable rather than rhetorical.

### 1.6 Scope boundary of this revision

**RFC-0001 defines the TypeScript/JavaScript (Node.js) compiler frontend and its
adapter synthesis model.** The TypeScript/JavaScript family is named here
because it is the input family this revision specifies, not because any
architectural claim in this document depends on its syntax.

Polyglot frontends are out of scope for this revision. They are specified in
later documents and must target the **Normalized Interface Representation**
(NIR) defined in [Appendix B](#appendix-b-the-normalized-interface-representation),
which is the boundary contract between a frontend and the shared back end. A
frontend's only obligation is to produce a conforming NIR from its input family.
Everything downstream — profile selection, artefact synthesis, manifest
projection, caching, and generational publication — is defined over the NIR and
is therefore frontend-independent by construction.

This split is deliberate. It lets each frontend be evaluated on one question
(does it faithfully represent its input family?) and lets the shared back end be
evaluated on another (is its synthesis sound?). A single monolith would force
both questions to be answered at once, which is how a language-specific
assumption quietly becomes an architectural assumption.

### 1.7 Non-goals

- **Runtime execution of host code during compilation.** The compiler is static.
  It never imports, evaluates, or requires the host to be runnable.
- **Behavioural verification.** The compiler does not test, mock, or predict host
  behaviour, and makes no claim about it.
- **Semantic type checking.** The compiler preserves declared types; it does not
  prove them correct, resolve a full type graph, or type-check the host.
- **Discovery of unexported interfaces.** A symbol the host does not export is
  out of scope by definition, not by omission (the export-set rule, Sections
  3.1–3.2).
- **Design of the primitives the output targets.** The exposed API model, the
  scope vocabulary, the composition layers, and the isolation contract are
  fixed elsewhere and are consumed by this specification, not changed by it.

---

## 2. Architectural Invariants

An invariant is binding. Each is stated as an obligation, given a predicate that
detects its violation, and paired with the consequence of violation. Four are
primary and four are supporting. An implementation satisfying three of the four
primary invariants is not a partial implementation; it is non-conforming, because
the omitted invariant changes what the others are measuring.

### 2.1 Invariant 1 — Zero-Rewrite and Runtime Delegation

**Obligation.** The host application is an unmutated black box. For every unit
`u` in the host tree, the digest of `u` before compilation equals its digest
after. Every emitted adapter delegates its operations to the live binding of its
supplier module at runtime and duplicates none of the host's business logic.

**Participant boundary.** The mirrored unit adapter and the supplier unit it
wraps are one participant. The adapter is that participant's boundary
definition; the supplier unit is an internal implementation module of the same
participant. Invariant 1's delegation is therefore an intra-participant call from
the boundary to its own implementation, not a call from one participant to
another. `ARCHITECTURE_RULES.md`'s prohibition on direct imports governs calls
between participants; it does not forbid a participant's internal modules from
calling one another. The kernel's access broker enforces **caller invocation
permission** at the participant boundary; it does not mediate the participant's
**internal module execution**. These are separate subjects (Section 6.1).

**Formal statement.** Let `H` be the host tree, `D(u)` the digest of a unit's
canonical content, and `H′` the tree after a compile run. Then

```
∀ u ∈ H : D_H(u) = D_H′(u)
```

and for every adapter `a` with supplier module `u`, every operation of `a`
resolves to the live binding of `u` inside the same participant at invocation
time rather than to a copy:

```
∀ o ∈ ops(a) : target(o) ≡ live(u, name(o))
```

**Delegation predicate.** An adapter is delegating when its body consists only
of interface binding: identifier resolution, argument forwarding, and result
forwarding. Any statement that is not one of those three is a violation.
Delegation is therefore decidable by inspection, which is the point — a reviewer
classifies statements rather than comparing semantics.

**Violation if.** Any host unit's digest changes; any adapter contains a
statement derived from a host unit body; any operation reimplements rather than
invokes; any adapter caches a host result to avoid invoking.

**Why it is primary.** A transform permitted to edit its input can make anything
true, because the object being measured moves. Zero-rewrite fixes the object,
which is what turns the other invariants from claims into tests. It is also what
makes adoption cheap: a team grants read access to their tree, never write.

### 2.2 Invariant 2 — Mirrored Structural Topology

**Obligation.** Generated capability structure mirrors the host directory layout
one-to-one. Every compiled unit yields exactly one adapter at the corresponding
path, and no artifact carries operations from more than one unit. Monolithic
artifacts are prohibited.

**Formal statement.** Let `p` be a unit's normalized relative source path
(Section 4.1), `dir(p)` its directory components, `stem(p)` its final component
without extension, `ext(p)` its final extension, and `fam(p)` its format family.
Let `𝔽` be the set of format families the frontend recognizes, and let
`ε : 𝔽 → Ext` be the extension map: `ε(f)` is the adapter extension for family
`f`. `ε` is injective — two distinct families never share an adapter extension —
and `ε` is total on `𝔽`. Let `join(a, b)` be normalized path concatenation using
`/` separators. Define the mirror map

```
μ(p) = join(dir(p), stem(p) + ε(fam(p)))
```

Artifacts are identified by their path. Synthesis is the map `Φ(p) = μ(p)` on
the parsed unit set `Units_parsed`. It is **topology preserving** iff it is
injective and

```
∀ p ∈ Units_parsed : Φ(p) = μ(p)  ∧  dir(Φ(p)) = dir(p)  ∧  stem(Φ(p)) = stem(p)
```

Injectivity is the anti-monolith condition in formal form. Because `Φ` is a
function, no unit has two adapters; because it is injective, the preimage of any
artifact is a single unit. Aggregating several units into one artifact makes `Φ`
many-to-one, so a monolithic artifact is detected as a violation of injectivity
rather than judged as a matter of taste.

**Collision refusal.** Before emission, the compiler groups `Units_parsed` by
`(dir(p), stem(p))`. If a group contains more than one unit, compilation refuses
with an explicit diagnostic, `WRAP_COLLISION_STEM`, naming every path in the
group. This is deliberately conservative: one stem denotes one mirrored
identity, and allowing two units under one stem would make the one-to-one
correspondence ambiguous even when `ε` would give them different extensions. A
source file and its declaration file, or any other intentionally paired
artifact, are declared as one unit by the frontend; they are not two units. If
the host filesystem is case-insensitive and two distinct unit paths case-fold to
the same normalized path, compilation refuses with `WRAP_COLLISION_CASE` and
names both paths. It never silently merges or overwrites them. On a
case-sensitive filesystem, paths that differ only in case remain distinct units.

**Violation if.** An artifact's directory differs from its unit's; an artifact
carries operations supplied by two or more units; two units share a stem or a
case-folded path without a recorded collision refusal; two artifacts claim one
unit; an artifact is emitted at the tree root for a unit in a subdirectory.

**Consequences.** Mirroring gives navigability: a reader who knows where a
capability lives in the host knows where it lives in the surface, and the reverse
holds. It also gives safe pruning: an artifact's identity is its unit's path, so
deleting a unit identifies exactly one artifact to remove (Section 4.3).
Monolithic output forfeits both, and forces the reader back into search, which
is the bottleneck this specification exists to remove.

### 2.3 Invariant 3 — Native Format Fidelity

**Obligation.** A generated adapter preserves the host unit's native format and
type-system conventions. A TypeScript source unit emits a TypeScript adapter; an
ESM unit emits ESM; a module in a given format family remains in that family.
Declared types are carried through unchanged, undeclared types stay undeclared,
and no type is invented, widened, or erased.

**Formal statement.** Let `fam : Units → 𝔽` be the format family of a unit and
`τ` the type projection reading declared type information from a source unit.
Fidelity requires

```
fam(Φ(p)) = fam(p)
```

and, for every operation `o`, that the emitted projection is the identity on
declared types and empty where the host is silent:

```
τ(emit(o)) = τ(host(o))
```

with the additional constraint that no type appears in `τ(emit(o))` that has no
counterpart in `τ(host(o))`. The projection is total where the host declares a
resolvable type, an explicitly tagged opaque placeholder where the host declares
a type the frontend cannot resolve, and empty where the host declares nothing.
The placeholder is a record that local resolution was impossible, not an invented
type; Section 3.2 defines its schema form.

**Violation if.** An adapter is emitted in a different format family from its
unit; an emitted parameter carries a type the host did not declare; a host
declaration is dropped so the surface looks simpler; a nullable or optional
declaration is flattened into a required one.

**Why fidelity rather than a uniform output format.** A single uniform output
family would be easier to implement and would break the correspondence between
surface and host twice: in the notation a reviewer expects, and in the type
information the host actually committed to. Fidelity keeps the artifact legible
to whoever maintains the unit, and it makes leaked names visible as names the host
never declared public.

### 2.4 Invariant 4 — Execution Boundary Classification

**Obligation.** A generated adapter is the boundary definition of its supplier
unit's participant. It is emitted as a participant definition, not as a runtime
layer decision. The compiler does not decide whether that participant is
composed or loaded, and does not decide whether it runs caged or uncaged. Those
are boot-time decisions of the composition manifest and the builder's
cryptographic build seal (`createSeal`), governed by `ARCHITECTURE_RULES.md`.
The compiler records the intended service tier (`userland`) and the intended
caller audience (`ai`-facing), but neither is a privilege, a layer, or an
isolation decision.

**The three axes.** The classification names three orthogonal properties, and
conflating them is a defect in its own right. They are stated separately because
a design that treats "official", "core", and "ai" as one ladder will eventually
grant a trust level that was never decided.

| Axis | Vocabulary | Recorded by the compiler | Decided by |
|:--|:--|:--|:--|
| **Composition layer** | hardcore, composed, loaded | none; the compiler emits a participant definition | The composition's builder at seal/boot: `composed` iff the participant is sealed into the build, otherwise `loaded`. |
| **Service tier** | kernel, core, userland | `userland` requested | The composition's configuration; the kernel supplies the participant's `ServiceContext`. The tier is an ordering hint, not a privilege grant. |
| **Caller audience** | ui, ai | `ai`-facing intent | The caller's daemon session. `ai` is a property of the caller, not of the adapter. |

**What each axis does and does not confer.** The *layer* decides who may change
the participant and what happens when it fails: a composed participant is part
of the build, a change needs a rebuild, and a fault refuses the boot. A
generated participant is `composed` only when the builder has sealed it into the
build; otherwise it is `loaded` and runs inside the isolation primitive. The
*tier* is an ordering hint used by the access broker; `userland` holds no kernel
authority, and the tier does not by itself grant or deny a runtime privilege.
The *audience* records which caller class the surface is intended for. An `ai`
caller is an autonomous caller whose grants are declared by the operator, and
being addressed to such a caller confers no authority on the participant itself.
In particular, `ai` is a property of the caller, not a promotion of the
adapter; the adapter's internal execution is bounded by Section 6.1 regardless
of who invokes it. The same adapter may be invoked by a `ui` caller if the
giver's policy admits that caller.

**Formal statement.** For a generated adapter `a` with composition `c`:

```
tierRequested(a) = userland
audience(a)      = ai
layer(a)         = decideLayer(c, seal)       -- not a compiler output
isolation(a)     = decideIsolation(c, a)      -- not a compiler output
```

`decideLayer` and `decideIsolation` are defined by `ARCHITECTURE_RULES.md` and
the composition's seal. The compiler may not emit `official`, `composed`, or
`caged` as a decision; it may only emit a participant definition that the
builder can choose to seal.

**Violation if.** A generated adapter is described or packaged as a caged guest
or as composed by compiler output; a generated adapter is emitted with an
official flag it did not receive from the composition's builder; a design grants
a `userland` participant `kernel` or `core` runtime privileges because it is
"generated"; the compiler claims to decide layer or isolation; the three axes
are collapsed into a single trust level.

**Downstream obligations.** See
[`ARCHITECTURE_RULES.md`](../../ARCHITECTURE_RULES.md) for the binding layer and
official rules, [`compositions-and-config.md`](../../docs-next/03-concepts/compositions-and-config.md)
for the composition and seal, [`UNIVERSAL_EXPOSED_API_MODEL.md`](../architecture/UNIVERSAL_EXPOSED_API_MODEL.md)
for scope and origin, and
[`packages/protocol/src/daemon/methods.ts`](../../packages/protocol/src/daemon/methods.ts)
for the caller-audience contract.

### 2.5 Supporting invariants

The four primary invariants are the guarantees the surface makes. The four
supporting invariants below are the conditions that make those guarantees
testable. They are numbered `I5`–`I8` and are binding at the same level.

**I5 — Determinism.** Compilation is a pure function of the normalized input:
same tree, same compiler fingerprint, same output, byte for byte. No stage reads
a clock, a random source, ambient environment state, or the network. Emission
order is canonical. This is a precondition for Section 4's cache soundness and
for Section 5's reproducibility.

**I6 — Total accounting.** Every unit and every exported symbol reaches a
recorded disposition: emitted, skipped with a reason, or classified ineligible
with a reason. Silent omission is prohibited. An incomplete surface must be
distinguishable from a complete one, or no consumer can tell whether a missing
capability is absent or merely missed. This is the guard that makes the
benchmark meaningful (Section 5.5).

**I7 — Monotonic narrowing.** No informational input may widen authority.
Documentation, annotations, and configuration can narrow the accepted input
domain or hide a capability; they can never add an operation, widen a permission,
or broaden an accepted type beyond what the host already declares (Section 6.3).

**I8 — Bounded static discovery.** Discovery is confined to what is statically
decidable from a source unit and the interface it declares. Any pattern that
requires evaluation to resolve is reported as non-exhaustive rather than guessed
(Section 3.2). The bound is what makes the surface's completeness a claim about
a defined set rather than about the whole of the program.

### 2.6 Dependency and assessment

The invariants are not independent, and the dependencies are the design.

Invariant 1 fixes the host as an object, so 2, 3, and 4 are measured against
something that has not moved. Invariant 2 makes a boundary error local: because
an artifact maps to one unit, a leaked or misclassified operation is attributable
to one place. Invariant 3 makes a leaked name legible: emitted types are the
host's types, so an unexpected name is visible as a name the host never declared.
Invariant 4 classifies the participant and separates its intended tier and
audience from the boot-time layer and isolation decisions, which makes Invariant
1's delegation claim meaningful — a delegate with ambient authority would make
zero-rewrite a correctness property without a security counterpart.

I5 makes 4.4 sound; I6 makes Section 5 falsifiable; I7 guards 6.3; I8 confines
3.2. Remove any supporting invariant and the corresponding guarantee becomes
uncheckable while the code still appears to work — which is the failure mode this
document is written to prevent.

---

## 3. The Four-Stage Transformation Pipeline

The pipeline composes four stages. Each is a pure function over its input. No
stage executes host code, resolves a network resource, reads ambient state, or
consults a clock (I5). Each stage records a disposition for every item it
encounters (I6).

```
      ┌───────────┐   ┌───────────┐   ┌───────────┐   ┌───────────┐
 H ──▶│  Stage 1  │──▶│  Stage 2  │──▶│  Stage 3  │──▶│  Stage 4  │──▶ A, M
      │ Parse &   │ T │ Signature │ S │  Adapter  │ Q │ Synthesis │
      │ Discover  │   │ Extraction│   │  Profiles │   │ & Project │
      └───────────┘   └───────────┘   └───────────┘   └───────────┘
```

`H` is the host tree, `T` the normalized unit set, `S` the signature set, `Q` the
profiled operation set, `A` the artifact set, and `M` the aggregate manifest.
Stages 1 and 2 belong to a frontend; stages 3 and 4 are shared back end. The
boundary between them is the NIR ([Appendix B](#appendix-b-the-normalized-interface-representation)).

### 3.1 Stage 1 — Static Parsing and Export Discovery

**Input.** The host tree `H`.

**Output.** For each unit, a normalized representation and its **export set**
`X(u)`: the symbols the unit statically exports.

**Obligation.** Parsing is a total, pure function of unit content:

```
parse(N(u₁)) = parse(N(u₂))  whenever  N(u₁) = N(u₂)
```

where `N` is the canonical normal form of Section 4.2. The stage records each
unit's relative path and format family. It does not evaluate the unit, load its
dependencies, or require the unit to be runnable.

**Static discovery, and the non-exhaustive report.** Discovery reads only
declarations that are decidable without evaluation (I8). Some export patterns
are inherently dynamic: a re-export of a computed module, an export list produced
at runtime, or a symbol attached to an object under a key that is not a literal.
These cannot be enumerated statically.

Such a pattern is **reported as non-exhaustive**. The unit is still compiled, its
statically determinable exports are still emitted, and the report names the unit,
the pattern, and the reason the discovery is incomplete. A run that has any
non-exhaustive report does not claim exhaustive discovery for that unit, and
Section 5.3.1 accounts for it against the extraction target.

The alternative — guessing the dynamic members — would fabricate operations the
host may not serve and omit operations it does serve, producing a surface that is
wrong in both directions with no signal that it is wrong. Reporting is the only
honest disposition, and it is what lets a consumer decide whether to supply
explicit configuration.

**Failure mode.** A unit that cannot be parsed is **omitted and recorded** with a
reason. It is never partially ingested, because a partial representation yields a
partial signature, and a partial signature yields a phantom parameter in Stage 2.
Omission is local: one unparseable unit does not abort the run, but any recorded
omission prevents a 100% extraction rate (Section 5.3.1). Silent omission is
prohibited (I6).

**Cost.** Linear in the total tree size, `O(Σ|u|)`, with per-unit work bounded by
that unit's parse.

### 3.2 Stage 2 — Source-Unit-Local Signature Extraction

**Input.** Normalized units and their export sets.

**Output.** For each exported symbol, a signature record: name, ordered parameter
bindings with their binding semantics, declared types resolved locally, and
documentation-derived constraints.

**Obligation: source-unit locality.** Every fact in a signature is derived from
the unit that declares the symbol, plus the types that unit itself declares.
Resolution never crosses a unit boundary. This is the rule that makes extraction
sound without a whole-program type graph, and it is the reason the stage can
remain linear and detached.

**Binding semantics, not rigid arity.** The signature preserves the unit's native
argument-binding semantics: which bindings are required, which are optional,
which carry defaults, which are rest parameters or variadic, and how a structured
binding is shaped. Arity alone is not preserved because arity alone is wrong: a
three-parameter function with two defaults admits one argument, and a signature
that recorded `arity = 3` would reject a call the host accepts while accepting
calls the host rejects.

```
σ(o) = ( name, β₁ … βₙ, documentation )
βᵢ   = ( identifier, presence, type? )
       presence ∈ { required, optional, defaulted, rest }
```

A structured binding is carried as a shape, never flattened into invented scalar
parameters. Flattening breaks the correspondence with what the host accepts.

**The source-unit-local schema rule.** A declared type is resolved to a concrete
input schema when the declaration is a locally resolvable primitive or an inline
shape:

- a primitive local type resolves to its corresponding primitive schema;
- an inline structured type resolves to an object schema with its properties;
- **an imported or otherwise unresolved type resolves to an explicitly permissive
  opaque object schema**, recorded as `additionalProperties: true`.

The opaque schema is an honest statement of ignorance, and the distinction is
load-bearing: it accepts any object because the compiler cannot see the shape,
whereas a fabricated restrictive schema would reject valid input and is a
**phantom restriction**. The rule is therefore:

```
unresolved(t)  ⇒  schema(t) = opaque(additionalProperties: true)
```

An opaque schema widens the accepted *input domain*. It does not widen
*authority*, and Section 6.4 addresses why those are different and why the
distinction survives scrutiny. In short: input validation at the adapter is a
usability contract, not the authority boundary; the authority boundary is the
kernel's permission gate and the host's own runtime validation, neither of which
an opaque schema can reach.

**The overload rule.** One runtime exported symbol produces exactly one
operation. Overloads are a compile-time typing device over a single runtime
binding; emitting one operation per overload signature would produce several
operations with one implementation and the wrong arity for all but one of them.

Three dispositions are defined, in precedence order:

1. **Unify.** Compatible overload signatures unify into one operation whose
   accepted bindings are the union the runtime binding actually accepts.
2. **Configure.** An unrepresentable overload set may be given an explicit input
   schema in configuration. The configured schema replaces the derived one, and
   the override is recorded.
3. **Skip.** If neither applies, the symbol is skipped and recorded with a
   reason.

**Never a false unrestricted schema.** Disposition 3 is normative. The forbidden
fourth option is to emit an unrestricted schema so the operation "works" for any
input. That converts an extraction failure into a silent correctness failure: the
operation appears callable and is not. Skipping is visible and counted
(Section 5.3.2); a fabricated schema is invisible and is the exact failure this
rule exists to prevent.

**Obligation: soundness.** Every emitted binding corresponds to a declared
binding. There are no phantom parameters:

```
∀ o, ∀ β ∈ params(σ(o)) : β ∈ bindings(unit(o))
```

**Obligation: completeness.** Every declared binding of an emitted operation
appears in its signature. No binding is dropped:

```
∀ o, ∀ b ∈ bindings(unit(o)) : b ∈ params(σ(o))
```

Soundness and completeness are separate obligations because they fail
differently. A phantom parameter makes the surface appear to accept input the
host cannot use; a dropped binding makes it appear to accept less than the host
requires. Both surface as runtime failures in the caller, which is the worst
place to discover a compile-time defect.

**Failure mode.** An operation whose signature cannot be extracted soundly is
skipped and recorded. It is never emitted with a partial binding list. A skipped
operation reduces coverage and is counted, which is the point: the failure is
visible in the benchmark rather than latent in the surface.

### 3.3 Stage 3 — Operational Adapter Profiles

Stage 3 assigns each operation an **adapter profile**, which determines only the
*shape of delegation* — how arguments and results are forwarded — never the
operation's meaning. The rename from behavioural classification to operational
profile is deliberate: the stage no longer claims to know what an operation does,
only how it is invoked.

```
κ : Operations → { D, W, L }
```

**Profile D — Direct Invocation.** The universal default. Arguments are forwarded
as received and the result is returned as produced. An operation that no other
rule selects is Profile D, and D requires no evidence to select.

**Profile W — Web Context.** Selected **only** through a recognized
framework-specific invocation contract or through explicit configuration. It
applies when the operation's binding shape is a transport exchange: a
request-side handle and a response-side handle are bound in the leading
positions, with an optional continuation in the trailing position, and the effect
is produced through the response handle rather than the return value.

Selection requires a supported adapter implementation for the recognized
contract. If the exchange shape is recognized but no adapter implementation is
available, the operation is not emitted under W; a diagnostic is emitted naming
the contract and the missing adapter. An exchange shape that is **not**
recognized produces a diagnostic and falls through to D.

**Profile L — Lifecycle Guarded.** Selected **only** through explicit
configuration or an explicit setup hook. It applies when invocation requires an
acquired resource whose lifetime exceeds a single call, or when the host declares
an acquisition/release ordering the caller must respect. Selection is never
inferred from naming heuristics. A symbol whose name suggests a lifecycle gains
nothing from its name; absent explicit configuration or a setup hook, it is
Profile D.

```
selected(W, o) ⇒ recognizedContract(o) ∨ configured(o)
selected(L, o) ⇒ configured(o) ∨ setupHook(o)
```

**The prohibition on inference.** Profiles W and L are never selected by name,
by directory, by filename convention, or by the presence of a suggestive
parameter name. Naming is not evidence, and a compiler that treats it as evidence
is behaviourally inferring — the exact activity Section 1.2 forbids. The reason
is not stylistic: a misclassified W adapter can retain a response handle past its
call, and a misclassified L adapter can omit an acquisition step. Both are
defects that a name-based heuristic creates silently.

**Obligation: totality and single profile.** Every operation receives exactly one
profile. There is no unclassified residue and no multi-profile result.

**Obligation: witness.** Every selection emits a witness naming the rule and the
evidence that fired — the recognized contract, the configuration entry, or the
setup hook. A reviewer reads the witness rather than re-deriving the decision,
and a misclassification is attributable to a specific piece of evidence rather
than to a general suspicion.

**Delegation shape per profile.** D forwards arguments and results. W forwards
the request and response handles and **must not retain either after the call
returns**. L exposes acquisition and release as declared operations and routes
each guarded operation to the supplier module's live instance inside the same
participant, holding no business state of its own.
The inner operation is the supplier module's; only the forwarding shape differs.

### 3.4 Stage 4 — Artifact Synthesis and Manifest Projection

**Input.** Profiled operations with signatures and witnesses.

**Output.** The artifact set `A` and the aggregate composition manifest `M`.

**Obligation: injection.** Synthesis is injective on units (Invariant 2) and
emits exactly one adapter per compiled unit.

**Obligation: exact projection.** The manifest projection of a unit is exactly its
operation set:

```
π(u) = O(u)
```

The manifest is a projection, not a second source of truth: it is recomputable
from the fragment set at any time, and a disagreement between manifest and
fragments is a defect in the manifest, never in the fragments.

**Obligation: operand and authority separation in the manifest.** Each operation
carries its name, its input schema, and an explicit permission. The input schema
is the adapter's usability contract (Section 3.2); the permission is the
authority contract (Section 6.3). They are projected into separate fields and
must not be conflated. Documentation-derived descriptions are sanitized and
provenance-tagged before projection (Section 6.3); a description that cannot be
sanitized is dropped and recorded.

**Obligation: idempotence.** Re-running synthesis over unchanged input produces
byte-identical artifacts and a byte-identical manifest. Emission order is
canonical (lexicographic by unit path), so determinism does not depend on
traversal order or on concurrency completion order (I5).

**Obligation: conflict refusal.** When two units claim the same operation
identity within one composition, synthesis refuses the merge and names both
suppliers. It does not resolve the conflict by precedence, recency, traversal
order, or silence. A silent resolution would make the surface depend on order,
contradicting I5, and would let one unit's capability shadow another's without
notice.

**Failure mode.** A unit whose profile is unresolved, or whose emission would
violate an invariant, is not emitted and is recorded as a gap. The aggregate
manifest is written atomically (Section 4.6), so a failed run leaves the previous
generation intact and a consumer never observes a partially updated surface.

### 3.5 Disposition ledger

Every item the pipeline encounters reaches exactly one recorded disposition. The
ledger is the operational form of I6 and the input to Section 5's metrics.

| Item | Dispositions | Recorded with |
|:--|:--|:--|
| Unit | parsed, omitted (unparseable), non-exhaustive (partial discovery) | reason, path, pattern |
| Export | emitted, skipped (unsound signature), skipped (unrepresentable overload) | reason, symbol, unit |
| Operation | profiled `D`/`W`/`L` | witness and evidence |
| Conflict | refused | both supplier paths |
| Aggregate | published, or no-op (unchanged) | generation identifier |

An item with no ledger entry is a defect in the compiler, not an omission from
the surface. The distinction is what makes the benchmark's counts meaningful.

---

## 4. Incremental Compilation and Generational Publication

Compilation is dominated by Stages 1 and 2, which are linear in tree size. To
hold the latency bound on a 500,000-line tree, a run that changes one unit must
cost one unit. This section defines the cache that achieves it and the
publication model that keeps its output observable.

### 4.1 The content-addressed unit key

```
K_unit = Hash( "brud-wrap/unit-key/v1"
               ‖ u32(|P|) ‖ P
               ‖ u32(|C|) ‖ C
               ‖ u32(|K|) ‖ K )
```

where

- `P` is the **normalized relative source path** — the unit's path relative to the
  host root, with directory separators normalized to `/` and Unicode normalized
  to NFC. `P` is case-sensitive: the compiler does not fold case into the key. If
  the host filesystem is case-insensitive and two distinct unit paths case-fold
  to the same normalized path, compilation refuses with `WRAP_COLLISION_CASE`
  (Section 2.2) rather than merging them;
- `C` is the **canonical source content digest** — the digest of `N(u)`
  (Section 4.2);
- `K` is the **compiler and configuration fingerprint**, a digest over the
  specification version, the frontend and parser implementation digest, the NIR
  version, the canonical-normal-form definition, the profile rule table, the
  emission templates, the local type-resolution rules, the documentation
  extraction rules, the effective configuration, and the identifiers of the hash
  algorithms used by `C`, `K_unit`, and the artifact digests;
- `Hash` is a collision-resistant hash; `u32(n)` is a four-byte big-endian
  length prefix, so the concatenation is unambiguous.

Each component is necessary and none is redundant.

**Why `P` is included.** The artifact path derives from `P` (Invariant 2). Two
units with identical content at different paths must not share a cache entry,
because their artifacts belong at different paths. Including `P` also makes a
rename a distinct event rather than a silent reuse, and keeping case out of `P`
prevents a case-insensitive host from silently merging two units.

**Why `C` is included.** Content is the primary input. Keying on `P` alone would
miss a modification; keying on content alone would miss a relocation.

**Why `K` is included.** A change to the frontend, the parser, the profile rules,
an emission template, a type-resolution rule, or the effective configuration
changes the output for identical input. Keying on content alone is therefore
unsound. Because `K` is global, a semantic compiler change invalidates the cache
as a whole; that is conservative, and it is the only correct behaviour without a
per-rule dependency graph. The alternative — a fingerprint that omits an input —
publishes stale output with a warm-cache hit, which is a correctness failure.

### 4.2 Canonical normal form

`N` maps a unit's bytes to a canonical encoding. It must preserve everything the
stages read:

- all declared identifiers, bindings, and type declarations;
- all documentation content, including internal markers;
- all structural nesting and binding shapes.

It may normalize anything the stages do not read, such as line-ending convention
and trailing whitespace outside significant regions. The definition of
"significant" is part of `K`, so a change to it invalidates the cache that
depended on the old definition. `N` must be injective on the equivalence class it
defines: `N(u₁) = N(u₂)` must imply the two units are interchangeable for every
stage.

### 4.3 Invalidation rules

| Event | Condition | Action | Cost |
|:--|:--|:--|:--|
| **Hit** | `K_unit` present in the cache and entry digests verify | Materialize the verified artifact and fragment into the staging generation; bypass Stages 1–4 for that unit | `O(1)` metadata compare + `O(\|artifact\|)` materialization |
| **Modification** | `C` changed | Recompile that unit alone; emit one artifact and one fragment | `O(\|u\|)` |
| **Deletion** | `P` absent from the tree | Prune the artifact; reconcile the aggregate manifest to remove that unit's operations | `O(1)` prune + `O(\|M\|)` reconciliation, after traversal |
| **Rename** | `P` changed, `C` unchanged | Treat as deletion plus modification: prune the old artifact, emit at the new path | `O(\|u\|)` |
| **Compiler or configuration change** | `K` changed | Invalidate every entry for the affected inputs | `O(Σ\|u\|)` |
| **Forced rebuild** | `--force` | Ignore every cache read and recompile every unit; results still repopulate the cache | `O(Σ\|u\|)` |

A **hit bypasses unit compilation only after cache-entry verification**: the
stored artifact and fragment digests must match the bytes being materialized; a
mismatch is a miss and the unit is recompiled. Once verified, Stages 1–4 are
skipped for that unit. A **modification re-emits exactly one unit**. A
**deletion triggers manifest reconciliation and artifact pruning**. A **forced
rebuild invalidates all cached outputs** by ignoring reads, not by deleting
entries first — a failed forced run must not leave the cache empty as well as the
generation unbuilt.

Rename is modelled as two events rather than one because a rename that preserved
an artifact path would violate Invariant 2's path correspondence, and the
injectivity check would then have to special-case it.

**Change detection.** A warm run first enumerates the path set
(`O(directory traversal)`) and reads metadata for each path: size, modification
time with nanosecond precision, inode, and mode. It compares that snapshot with
the previous run's metadata manifest. A path whose metadata differs, or that is
new, deleted, or renamed, is a candidate; its content is normalized and `C` is
recomputed in `O(|u|)`. A candidate whose metadata is unchanged may reuse the
cached `C` only when the cache entry records the same metadata and the same
`K_unit`; the entry's artifact and fragment digests are still verified on
materialization. Metadata is a hint, not a proof: a host that can change content
without changing metadata must run in full-content verification mode, which
recomputes `C` for every unit. That mode removes the metadata assumption; the
default mode trades that assumption for the latency bound in Section 4.8.

### 4.4 Soundness of a cache hit

**Claim.** If `K_unit` for a unit hits a cache entry, the materialized output
equals the output the full pipeline would produce for that unit.

**Argument.** The pipeline is a composition of pure functions (I5), so its output
depends only on (i) the canonical content `N(u)`, (ii) the normalized path `P`,
and (iii) the fingerprint `K`. `K_unit` is a collision-resistant hash of exactly
those three inputs. Equal keys therefore imply equal pipeline inputs, and equal
inputs to a pure function imply equal outputs. Three premises are obligations on
the implementation, not observations: the pipeline must be pure, `K` must cover
every input that affects output, and a cache entry must verify its stored
artifact and fragment digests before materialization. A stage that reads ambient
state, a fingerprint that omits a template, or a materializer that accepts bytes
without checking their digest breaks the argument while leaving the code
superficially correct. All three are conformance requirements for that reason.

**Cache entry and materialization.** A cache entry stores the artifact bytes,
`Hash(artifact)`, the fragment bytes, `Hash(fragment)`, the source metadata
snapshot, and `K_unit`. A hit is accepted only after both stored digests match
the bytes being materialized. A mismatch is a cache miss: the entry is discarded
and the unit is recompiled. The digest detects corruption and truncation; it does
not detect a coherent rewrite by a writer with access to the cache, which is why
Section 6.6 still treats the cache as a performance store rather than a trust
root.

The claim is about **equality**, not **integrity**. The cache is trusted to
return bytes whose stored digest matches; it is not a trust root for the
delivered surface. The digest check makes a corrupted entry a miss. Section 6.6
places the cache outside the trust boundary of the artifacts it accelerates and
relies on the composition seal for provenance.

### 4.5 The generation model

Compilation never writes into the live surface. Every run builds an isolated
**generation** — a self-contained staging area holding a complete artifact set
and a complete aggregate manifest — and publication is a single activation of that
generation.

A generation is self-contained even when most of its units are cache hits: a hit
verifies the entry's stored artifact and fragment digests and then *materializes*
the verified bytes into the staging generation. A generation that referenced
artifacts from an earlier generation would not be isolated, and could not satisfy
the atomicity guarantee below after that earlier generation was disposed.

**State machine.**

```
                    ┌──────────────────────────────┐
                    │            IDLE              │
                    └──────────────┬───────────────┘
                     begin compile │
                                   ▼
                    ┌──────────────────────────────┐
              ┌────▶│          STAGING             │◀───┐ recompile
              │     │  units compiled/materialized │    │ a failed unit
              │     └──────────────┬───────────────┘    │
              │   all units done   │                    │
              │                    ▼                    │
              │     ┌──────────────────────────────┐    │
              │     │         VALIDATED            │────┘
              │     │ invariants + manifest check  │
              │     └──────────────┬───────────────┘
              │         valid      │      invalid
              │                    ▼          └──▶ DISCARDED ──▶ IDLE
              │     ┌──────────────────────────────┐
              │     │         ACTIVATING           │
              │     │   atomic swap of generation  │
              │     └──────────────┬───────────────┘
              │                    ▼
              │     ┌──────────────────────────────┐
              └─────│           ACTIVE             │
                    │  generation N is now current │
                    └──────────────────────────────┘
```

**Transition guards.**

| Transition | Guard |
|:--|:--|
| IDLE → STAGING | A compile request was accepted. |
| STAGING → VALIDATED | Every unit in the tree has a ledger disposition; every artifact satisfies Invariants 1–3; the aggregate manifest reconciles with the fragment set. |
| VALIDATED → ACTIVATING | No invariant violation was detected in validation. |
| VALIDATED → DISCARDED | Validation failed; the reason is recorded. |
| ACTIVATING → ACTIVE | The generation pointer swap completed atomically. |
| ACTIVE → STAGING | A new compile begins; the active generation remains live and readable throughout. |

The machine has no transition from STAGING or VALIDATED directly to ACTIVE. That
absence is the guarantee: a generation that was never validated cannot become
observable, and validation cannot be skipped as an optimization.

### 4.6 Generational publication contract

**Observable atomicity.** Let `G_N` be the active generation, `G_{N+1}` the
generation under construction, and `obs(r, t)` the bytes observed by consumer
`r` at time `t`. Then

```
∀ r, t : obs(r, t) ∈ { G_N, G_{N+1} }
```

and every single observation is internally consistent: it reflects one complete
generation, never a mixture of artifacts from one and a manifest from another,
and never a partially written artifact.

**Why a pointer swap suffices.** Because a generation is self-contained and is
fully materialized and validated before activation, the only shared mutable state
is the generation pointer. Replacing that pointer is a single atomic step, so
there is no intermediate state for a consumer to observe. This is why
"materialize on hit" (Section 4.5) is a requirement rather than an optimization:
a generation that borrowed artifacts would have a non-atomic set of changes to
make live, and the guarantee would fail exactly under cache-heavy builds.

**Validation before activation.** The validation gate checks, at minimum:
Invariant 1 (no host digest changed), Invariant 2 (injectivity and path
correspondence), Invariant 3 (format and type fidelity), Invariant 4 (tier and
audience intent recorded for every emitted participant, with no layer or
isolation claim emitted), and manifest reconciliation. A generation failing any
check is discarded with its reason recorded; the active generation is untouched.

**No activation on partial success.** "Partially compiled" is not a state the
model permits. A run either activates a complete validated generation or discards
its staging area and leaves the previous generation active. Section 5's failure
rule is evaluated on the same counts, so a run cannot be simultaneously
incomplete and reported successful.

**Rollback.** Rollback is discarding the staging generation. Because the active
generation was never modified, rollback requires no restoration and cannot itself
fail partway. This is the strongest form of rollback available: the previous
state was never overwritten, so there is nothing to undo.

**Crash safety.** A crash during STAGING or VALIDATING leaves the active
generation intact and a discarded staging area; the next run reclaims it. A crash
during ACTIVATING is resolved by the atomicity of the pointer swap: the pointer
is either the old generation or the new one. The model requires no
crash-recovery log, because it never writes the live surface incrementally.

### 4.7 Convergence, self-healing, and orphan freedom

**Convergence.** Compiling an unchanged tree twice produces an empty diff on the
second run. A non-empty diff is a determinism defect (I5), not a harmless emit.

**Self-healing.** An artifact or manifest entry corrupted or lost outside a
compile run is restored by the next run, even with a warm cache, because the
fragment set is authoritative for the manifest and the unit key is authoritative
for the artifact. This holds only while the corresponding cache entry is intact:
a corrupted cache entry is detected by its stored digest, discarded, and
recompiled. If both the published artifact and its cache entry are corrupted, a
cold or forced run is required; the warm run records the miss rather than
republishing corrupted bytes.

**Orphan freedom.** An artifact with no supplier unit is stale and is pruned. The
check is by supplier path, not by timestamp, so it does not depend on clock
agreement between the compiler and the filesystem.

### 4.8 Complexity

Let `n` be the number of units in the tree and `m` the changed set. Cold
compilation is

```
Cost_cold = O(Σ_{u∈H}|u| + n + |M|)
```

Warm compilation is

```
Cost_warm = O(directory_traversal + metadata_verification)
            + O(Σ_{u∈m}|u| + |M|)
```

`directory_traversal` is `O(n)` over paths; `metadata_verification` is `O(n)`
metadata reads and comparisons; the changed-unit term is the content
normalization and recompilation of units whose metadata changed or whose cache
entry failed verification; and `|M|` is manifest reconciliation, linear in the
number of operations. A warm run is **not** independent of tree size: path
discovery and metadata verification are `O(n)`, and manifest reconciliation
scales with the operation set. The cache removes the `O(Σ|u|)` parse and
normalization cost for unchanged units; it does not remove the need to discover
paths or verify metadata. That is the honest bound Section 5.3.4 measures.

Publication adds `O(|M|)` for manifest reconciliation and the generation pointer.
Unchanged artifacts are materialized from verified cache entries; that
materialization cost is included in the hit term, not free.

---

## 5. The 200-Codebase Wild-World Benchmark Specification

A benchmark is useful only if it can fail. This section defines a corpus,
metrics, thresholds, and a failure rule that together make a conformance claim
falsifiable. It is normative: an implementation that passes its own tests and
fails this benchmark is not conforming.

### 5.1 Corpus construction

**Size and provenance.** Exactly 200 production open-source repositories, each a
real, publicly available project under a permissive licence, with no history of
generated-source pollution.

**Size band.** Each repository contains between 50,000 and 500,000 lines in the
compiled set. This is the band where the discovery bottleneck is expensive
(Section 1.3). Repositories outside the band are excluded, not rescaled.

**Diversity constraints.**

- no format family contributes more than 30% of the corpus;
- no single repository contributes more than 1% of measured lines;
- each structural class — pure-library, exchange-heavy, and lifecycle-heavy —
  appears in at least 10% of repositories, so no single profile dominates the
  score;
- repositories span multiple independent organisations, so one organisation's
  conventions cannot stand in for general correctness.

**Exclusions.** Vendored dependencies, generated sources, and test-only trees are
excluded from the compiled set. The exclusion rule is recorded per repository, so
the corpus is reproducible, and it is applied before measurement so a repository's
compiled set is fixed for every run.

**Immutability.** Each member is pinned by commit digest. The corpus is versioned
as a set of digests plus the reference-oracle label set (Section 5.2.1), so a
result names the exact objects and labels it measured.

### 5.2 Reference conditions

- **Hardware.** A single reference machine class, recorded with the result.
  Latency is reported for that class and is never extrapolated.
- **Warm-up.** Each repository is compiled once to populate the cache, then
  measured over declared cold-cache and warm-cache runs.
- **Isolation.** Measurement runs do not share a cache between repositories, so a
  hit in one cannot mask a cost in another.
- **Statistics.** Median, 95th percentile, and maximum, with the sample count. A
  maximum without a distribution is not a measurement.

#### 5.2.1 Reference oracle and eligible surface

The benchmark needs a ground truth independent of the compiler under test. The
**reference oracle** is a separate extraction of the corpus, produced by a
different parser and reviewed by humans; it is not the compiler's own output, and
the compiler cannot edit it.

For every unit and every exported symbol in the corpus, the oracle records one
label:

| Label | Meaning |
|:--|:--|
| `statically-determinable` | The interface is decidable from static declarations without executing the host. The unit or export is in the benchmark's denominator. |
| `non-determinable` | The interface is not decidable statically: a computed re-export, a runtime-produced export list, a non-literal key, an unparseable source, or another documented dynamic form. The unit or export is excluded from the denominator and reported separately with its reason. |
| `excluded` | The unit is outside the compiled set by a recorded corpus rule (vendored, generated, test-only, or outside the size band). It is not measured. |

The oracle also records the declared interface of every
`statically-determinable` symbol: name, ordered bindings with presence classes,
and locally declared types. That label record is the comparison target for SSF.

**Procedure.** Two reviewers label each repository independently; disagreements
go to a third reviewer for adjudication. The published label artifact records the
per-symbol labels, the adjudication notes, and the inter-rater disagreement rate.
The label artifact is pinned to the corpus digest set. A compiler result that
disagrees with the oracle is a failure unless the disagreement is resolved by a
published oracle erratum that creates a new corpus version.

### 5.3 Formal metrics

#### 5.3.1 Syntactic Extraction Success Rate (SESR)

```
SESR = (statically-determinable units reaching a complete disposition)
       / (statically-determinable units in the corpus)
```

**Target: 100% on the oracle-defined denominator.** A unit that was parsed and
fully discovered counts as a success. A unit that was omitted or carries a
**non-exhaustive report** (Section 3.1) counts as a failure when the oracle labels
it `statically-determinable`. A unit the oracle labels `non-determinable` is
reported in a separate `NonDeterminableUnits` count with its reason and is not
counted against SESR. Both the attempted and succeeded counts are reported, so a
partial result cannot be hidden behind a rounded percentage.

#### 5.3.2 Operation Extraction Coverage (OEC)

```
OEC = (extracted eligible operations from the oracle's statically-determinable surface)
      / (eligible operations in the oracle's statically-determinable surface)
```

**Target: 100% on the oracle-defined denominator.** An **eligible operation** is
an exported symbol of a parsed unit that is not marked internal, whose name is
valid under the manifest's operation-name rule, and which the reference oracle
labels `statically-determinable`. Overloads of one symbol are one eligible
operation, not several, because Stage 2's overload rule makes one runtime symbol
one operation.

Documented non-computable dynamic patterns — computed re-exports, runtime export
lists, non-literal keys, and the forms recorded as `non-determinable` by the
oracle — are excluded from the denominator and reported in a separate
`NonDeterminableOperations` count with reasons. Every skipped operation from the
statically-determinable surface — an unsound signature, an unrepresentable
overload with no configuration, a rejected name — counts against OEC. The remedy
for an unrepresentable overload is explicit configuration (Section 3.2), not a
change to the denominator. The implementation may not reclassify a
statically-determinable operation as non-determinable to raise its score
(Section 5.5).

#### 5.3.3 Semantic Signature Fidelity (SSF)

SSF is a conjunction of three exactness conditions, reported separately because
they fail for different reasons and a blended score would hide which.

| Condition | Definition | Target |
|:--|:--|:--|
| **Phantom parameters** | Emitted bindings with no declared counterpart, summed over all operations | `0` |
| **Leaked internal operations** | Emitted operations whose symbol is not exported or is marked internal | `0` |
| **Signature exactness** | Operations whose emitted name, presence classes, binding shapes, and declared local types equal the host's | `100%` |

Signature exactness is measured over the oracle's statically-determinable
eligible operations; non-determinable operations are reported separately and do
not enter the percentage.

A phantom parameter is worse than a missing operation: it yields a surface that
appears callable and is not, so the defect surfaces at invocation in the caller
rather than at compile time in the compiler. A leaked internal operation is worse
still, because it is an exposure the host never declared — the precise failure the
export-set rule (Sections 3.1–3.2) exists to prevent.

#### 5.3.4 Latency bounds

```
Latency is reported per 50,000 lines of compiled set.
Target: p95 ≤ 500 ms, median ≤ 250 ms.
```

Measured cold (cache absent) and warm (populated cache), reported separately. Cold
is the cost of a fresh checkout; warm is the cost of a save. Both are required,
because a system that is fast only when warm cannot run in the loop this
specification is designed for. Latency includes directory traversal, metadata
verification, cache-entry verification, compilation of changed units, manifest
reconciliation, and publication. Warm latency is reported for a declared change
set of one unit; the report names that unit's path and line count. Publication
cost is included in both figures: the bound covers a usable generation, not
compilation in isolation.

**Line counting.** Non-blank, non-comment physical lines in the compiled set. The
counting rule is recorded with the result so reports are comparable.

### 5.4 Failure rule

A benchmark run **fails** if any of the following holds:

1. `SESR < 100%` on the oracle-defined denominator;
2. `OEC < 100%` on the oracle-defined denominator;
3. any phantom parameter or leaked internal operation is observed;
4. signature exactness is below 100% over the oracle's statically-determinable
   operations;
5. `p95` latency exceeds 500 ms per 50,000 lines;
6. any statically-determinable unit or operation is silently omitted, any
   recorded disposition lacks a reason (violating I6), or the compiler's
   classification disagrees with the oracle and the disagreement is not resolved
   by a published oracle erratum;
7. the reported result does not name the corpus digests, the oracle label digest,
   the compiler fingerprint, and the hardware class;
8. the report omits the `NonDeterminableUnits` or `NonDeterminableOperations`
   counts and their reasons.

A run that cannot fail is not a test. These are the conditions under which this
specification's central claims — complete extraction, exact signatures, and
sub-second synthesis — are falsified.

### 5.5 The no-escape clause

The denominator defines the claim, so the denominator is fixed by the reference
oracle (Section 5.2.1) and not by the implementation. Three manipulations are
explicitly prohibited:

- **Defining difficulty away.** Eligibility may not be narrowed to exclude the
  cases the compiler finds hard. If the oracle labels an exported, non-internal
  operation `statically-determinable` and the compiler skips it, it counts
  against OEC. The implementation may not reclassify an operation as
  `non-determinable` to raise its score. An implementation that redefines
  "eligible" to raise its score is not measuring this specification.
- **Editing the oracle.** The compiler cannot alter the reference-oracle labels,
  add a `non-determinable` label for an operation the oracle marks determinable,
  or select a corpus revision after seeing the result. An oracle correction is a
  published erratum with its own digest.
- **Counting permissiveness as success.** An opaque schema for an unresolved type
  is correct (Section 3.2) and is not penalized here, because it is an honest
  statement about a declared type the compiler cannot resolve. It becomes a
  failure under a different metric only if the host declares the type locally and
  the compiler fails to resolve it, which is an extraction defect and counts
  against SSF.

The three prohibitions exist because they are the ways a benchmark of this shape
is usually gamed, and a benchmark that can be gamed silently converts a
correctness claim into a marketing claim.

### 5.6 Reported artifacts

Each run produces a report containing the corpus digest set, the oracle label
digest, the compiler fingerprint, the reference conditions, all four metrics with
distributions, the `NonDeterminableUnits` and `NonDeterminableOperations` counts
with reasons, the oracle/compiler classification confusion matrix, and a
per-repository breakdown. The breakdown is required so a failure is attributable
to a format family, a structural class, or a specific pattern rather than to "the
compiler" as a whole. An aggregate-only report cannot support the diagnosis the
benchmark exists to enable.

### 5.7 Threats to validity

- **Corpus bias.** Familiar projects overestimate performance. The stratification
  rule limits but does not eliminate this; pinning the corpus at least makes the
  bias constant and inspectable.
- **Oracle error.** A wrong `statically-determinable` label changes a denominator.
  Independent double-labelling, adjudication, the published disagreement rate, and
  the erratum process bound this risk; they do not remove it.
- **Overfitting.** A public corpus can be special-cased. The label set and the
  per-repository report make per-repository behaviour visible; a held-out split is
  the stronger mitigation and is reported separately when used.
- **Cache masking.** A warm measurement can hide a cold cost, so the two are
  reported separately and neither is presented as the whole.
- **Profile imbalance.** A corpus dominated by one structural class rewards a
  selector tuned to it; the 10% floor is the mitigation.
- **Timing variance.** Shared hardware is noisy; reporting p95 and maximum
  rather than a mean makes the noise visible instead of averaging it away.

---

## 6. Security, Isolation, and Boundary Governance

Generated code is code, and it runs inside a composition. The security question is
narrow and answerable: can a generated surface acquire authority its supplier
module did not already hold, and can it reach a capability the kernel would have
refused a hand-written participant? The compiler adds no authority; the
composition's decision to include the supplier module is the trust decision. The
second answer must be no **by construction**, because review does not scale to
generated volume.

### 6.1 Two subjects, kept separate

The single most important boundary in this specification is the separation of two
subjects that are routinely conflated:

| Subject | Question it answers | Held by | Granted by |
|:--|:--|:--|:--|
| **Caller invocation permission** | May this caller invoke this operation? | The caller | The giver's policy, enforced by the kernel access broker |
| **Participant-internal execution** | May the generated participant execute its own supplier module? | The generated participant | Its own implementation; not a grant from the composition or the caller |

These are different subjects, different questions, and different mechanisms. A
caller holding permission to invoke an operation does **not** thereby authorize
the generated participant to execute beyond the operation's forwarding shape.
Symmetrically, the participant's ability to execute its supplier module does
**not** grant its caller any permission to invoke it.

**Obligation.** The two subjects are represented separately and are never merged
into one token, one flag, or one check:

```
permitted(caller, o)              ⇏  internalExecution(participant, u) unbounded
internalExecution(participant, u) ⇏  permitted(caller, o)
```

**Why this matters concretely.** If invocation permission implied unlimited
internal execution, a caller permitted to invoke one forwarded operation could
reach supplier internals the giver never opened. If internal execution implied
invocation permission, the participant's ability to call its own module would let
any caller that reached the boundary invoke operations the operator never
granted. Each direction is an escalation, and each is closed by keeping the two
checks independent.

**Consequence for the design.** The generated adapter and its supplier module are
one participant (Section 2.1). The adapter is the participant's boundary with a
declared, bounded forwarding shape — the parameters of one operation, in declared
order, and nothing else. Its call into the supplier module is an internal module
call, not a participant-to-participant call and not a kernel-routed exposed API.
It has no authority beyond what the supplier module already holds (Section 6.5),
and it cannot borrow the caller's authority. Its internal execution is bounded by
the operation's signature (Section 3.2) exactly as the caller's permission is
bounded by the giver's policy.

This is the generated-code instance of the platform's request-not-grant rule: a
manifest declares what a participant *wants*, the giver decides what it *gets*,
and the kernel routes and enforces the answer. Caller permission is decided by
the giver; internal module execution is not a second grant. See
[`Q02_REQUEST_NOT_GRANT.md`](../architecture/Q02_REQUEST_NOT_GRANT.md).

### 6.2 The authority lattice

Authorities compose monotonically. Nothing in this specification may move a
surface upward, and every operation in it may only be narrowed by informational
input.

```
        authority
           ▲
           │  widened only by the operator / composition builder
           │
   ┌───────────────┐
   │ operator grant│   declared in configuration, sealed by the builder
   ├───────────────┤
   │ host contract │   what the host declares: exports, types, permissions
   ├───────────────┤
   │ compiler      │   MAY narrow only: skip, hide, mark ineligible
   │ output        │
   ├───────────────┤
   │ documentation │   MAY narrow only: hide a capability, tighten an input domain
   └───────────────┘
```

Read from the bottom up, each layer may only narrow what the layer above it
allows. The compiler sits below the host contract because it may drop what the
host declares and may never add to it. Documentation sits below the compiler
because it may hide an operation and may never introduce one.

### 6.3 Documentation monotonicity

**Obligation.** Documentation-derived annotations can only narrow the accepted
input domain or hide a capability. They can never escalate authority.

Three effects are permitted, and no others:

```
hide(o)        : removes o from the emitted surface
tighten(o, s)  : narrows accepted input of o to a subset of what the host accepts
describe(o, s) : supplies sanitized, provenance-tagged data; carries no authority
                 and no instruction
```

Formally, if `A_doc` is the surface with documentation applied and `A` the surface
without it, then

```
ops(A_doc) ⊆ ops(A)
accepts(A_doc, o) ⊆ accepts(A, o)  for every o ∈ ops(A_doc)
permission(A_doc, o) ⊑ permission(A, o)
```

where `⊑` is the narrowing order on permissions: the annotated permission is never
wider than the un-annotated one. The first inclusion means documentation can only
remove operations. The second means it can only reject more input, never less. The
third means it can only reduce authority.

**Documentation as untrusted content.** Documentation is data, never an
instruction. Before `s` is projected into a manifest description or an MCP tool
description, `sanitize_doc(s)` normalizes Unicode, removes control, bidirectional,
and zero-width characters, bounds the length, and wraps the result in a
provenance envelope:

```
describe(o, s) = { source: "host-documentation", path: unit(o), text: sanitize_doc(s) }
```

The consuming surface must present the envelope as untrusted content and must not
execute, interpret, or follow any instruction inside it. A description that
cannot be sanitized is dropped and recorded. Prompt injection is therefore a
separate threat from privilege widening (Section 6.8): it changes the caller's
behaviour, not the operation's authority, and it is contained by treating
documentation as data with provenance.

**Why monotonicity rather than trust.** Documentation is untrusted text that flows
into a security-relevant surface. Without monotonicity, a hostile or careless
comment could widen a permission or broaden an accepted type, and the widening
would be invisible in review because it looks like a description. With
monotonicity, the worst a hostile comment can do is hide a capability — a
denial-of-capability, which is visible because the capability is missing, rather
than a privilege escalation, which is not.

**Interaction with opaque schemas.** An unresolved imported type produces an
opaque schema (Section 3.2), which accepts any object. This is not an escalation
under this rule, for two reasons. First, it is a statement about the *host's*
declaration, not an annotation adding authority: the compiler is reporting that it
cannot resolve a declared type, and the alternative — a fabricated restrictive
schema — would *reject valid input* the host accepts, which is a phantom
restriction and a correctness defect. Second, an opaque schema widens the accepted
*data*, never the *authority*: it cannot add an operation, widen a permission, or
reach a binding the host did not export. Section 6.4 states the general principle.

### 6.4 Input-domain opacity versus authority

The distinction above is general and worth stating once, because it is the first
place a review of this specification should probe.

**An opaque input schema is a usability statement, not an authority statement.**
It says: "this adapter will pass this argument through without rejecting it." It
says nothing about what the host will do with it, whether the caller may invoke
the operation, or which bindings the adapter may reach. Those are decided by the
permission (Section 6.5), the giver's policy (Section 6.1), and the host's own
runtime validation — none of which the adapter's schema can influence.

The principle:

```
input validation is not the authority boundary.
```

An adapter that accepts a wide argument set and a permission that denies the call
results in a denial. An adapter that accepts a narrow argument set and a
permission that grants the call results in the host receiving a narrow argument.
In neither ordering does schema width affect authority. This is why an opaque
schema is safe and a fabricated restrictive schema is not: the opaque one is
merely uninformative, while the restrictive one creates false rejections that push
callers toward bypassing the surface.

### 6.5 No added authority, and exact delegation

**No authority added by the surface.** The generated participant executes with
the authority of its supplier module and its composition layer; the compiler adds
no authority. It cannot read the filesystem, spawn processes, open sockets, or
read environment state except through (a) what the supplier module already does,
or (b) an exposed API for which the participant holds a grant. It does not run in
the compiler's authority, and the compiler's read access to the host tree does
not transfer to the runtime. The composition's decision to include the supplier
module is the trust decision.

**No implicit capability request.** The generated manifest requests only
capabilities the host explicitly declares it needs. The default request set is
empty. Where a declaration is absent, the compiler requests nothing and records
the omission; a compiled surface that requests a capability the host never
declared is a violation, because the request would become a grant decision the
host never made.

**Exact delegation.** Invariant 1 requires that an adapter invoke the supplier
module's live binding inside the same participant. It does not permit the adapter
to carry state for the supplier or to open a hidden context path into it:

```
invoke(o, args) = supplier(o)(args)
                  ∧ |args| = declaredParams(o)
                  ∧ args ≅ params(σ(o))
```

The invocation supplies exactly the operation's declared parameter vector, in
declared order, and nothing else. The adapter does not attach an ambient handle,
does not capture a module-private binding for public use, and does not retain a
request or response handle after the call returns (Section 3.3, Profile W).

This is the containment form of the participant boundary. A bounded surface is
not only a surface that lists few names; it is one whose operations cannot reach
state beyond their declared parameters. A hidden handle would let a
direct-invocation operation observe state it never declared, which is how a clean
surface becomes an ambient authority leak.

### 6.6 Trust root and the cache

Generated artifacts are trusted exactly as far as their content hash is trusted —
no further and no less than any other participant. The compiler is **not** a trust
root. The pin is the trust root: a composed participant is verified by content
hash at boot, so a compiler compromise cannot widen a pre-sealed composition's
reach, because the seal pins contents and the boot verifies them. See
[`Q03_TRUST_ROOT_CONTENT_HASH.md`](../architecture/Q03_TRUST_ROOT_CONTENT_HASH.md).

The unit cache (Section 4) is a performance store, not a trust root. A cache hit
is accepted only after the entry's stored artifact and fragment digests verify
(Section 4.4); a mismatch is a miss. The cache therefore cannot silently inject
bytes into a validated generation. It is still not evidence of what ran: the
composition seal is the trust root for the delivered surface, and a consumer that
needs provenance relies on the seal, not on the cache. The cache is inside the
build's operational boundary because its bytes can become artifacts, but it is
outside the trust root because its contents are verified before materialization
and the final artifacts are covered by the seal.

### 6.7 Isolation and the composition boundary

Generated code does not choose its isolation. The composition decides whether a
participant runs caged, and the compiler's output does not change that decision:
the compiler emits a participant definition, not an official, composed, or caged
decision. A generated participant that the composition has not declared official
runs only inside the isolation primitive, like any other participant — the
reachability rules of the exposed API model apply to it identically.

The specification adds one requirement: the adapter must be produced in a form the
isolation boundary can accept, which means it must not depend on the compiler's
presence, on build-time state, or on a private channel to the compiler process.
An adapter that required its compiler to run would be a composed dependency
smuggled through the isolation boundary.

See [`WASM_HOST_INTERFACE.md`](../architecture/WASM_HOST_INTERFACE.md),
[`microkernel-architecture-spec.md`](../architecture/microkernel-architecture-spec.md),
and [`SECURITY_ARCHITECTURE.md`](../architecture/SECURITY_ARCHITECTURE.md).

### 6.8 Threat model and containment

| Threat | Vector | Containment |
|:--|:--|:--|
| **Ambient host authority** | Adapter imports a module outside its participant or reads the filesystem directly | The supplier module is inside the generated participant; external imports are limited to contract and type packages; exposed APIs require grants; the composition's inclusion decision is the trust decision (6.5) |
| **Authority confusion** | Caller invocation permission treated as internal execution authority, or the reverse | Separate subjects: caller permission is enforced by the kernel access broker; internal module execution is the participant's own implementation (6.1) |
| **Prompt injection via host documentation** | Host JSDoc/comments carry instructions aimed at an AI caller and are forwarded into MCP tool descriptions | Documentation is sanitized (Unicode normalization, control/bidi/zero-width stripping, size bound), provenance-tagged as host documentation, and presented as data-only untrusted content; descriptions are diffed and reviewable; no instruction in documentation is executed (6.3) |
| **Privilege widening via documentation** | A hostile comment declares a wider permission or broader type | Documentation monotonicity (6.3); permissions never widened by annotation |
| **Hidden state channel** | Adapter retains a request/response handle or captures module state | Exact delegation (6.5); Profile W forbids retention (3.3) |
| **Surface inflation** | Internal helper exposed; unrestricted schema fabricated for an unrepresentable overload | I6 and the export-set rule (3.1, 3.2) bound the surface; Invariant 4 classifies the participant without granting reach; the no-false-schema rule (3.2) forbids fabrication; skips are counted (5.3.2) |
| **Phantom restriction** | A fabricated restrictive schema rejects valid host input | Opaque schemas for unresolved types (3.2); restriction only from the host's own declarations |
| **Path escape** | A crafted unit path escapes the host root or collides with another artifact | The mirror map defines normalized paths; stem and case collisions refuse compilation with `WRAP_COLLISION_STEM` or `WRAP_COLLISION_CASE` (2.2); no silent overwrite or merge |
| **Torn publication** | A consumer observes a mixture of two generations | Self-contained generations and atomic pointer swap (4.6) |
| **Partial activation** | An unvalidated or partially compiled generation becomes live | No STAGING/VALIDATED → ACTIVE transition (4.5); validation gate (4.6) |
| **Stale surface** | A deleted unit leaves a callable artifact | Pruning on deletion and orphan check by supplier path (4.3, 4.7) |
| **Cache as evidence** | A tampered cache entry treated as proof of what ran | The cache entry stores `Hash(artifact)` and `Hash(fragment)`; a hit verifies both before materialization (4.4); the cache is a performance store, and the seal is the trust root (6.6) |
| **Boundary laundering** | Generated adapter presented as sandboxed to gain leniency, or as composed to gain trust | The compiler emits a participant definition, not a layer or isolation decision; the builder and seal decide composed/loaded and caged/uncaged (2.4, 6.7) |

### 6.9 Failure containment

The compiler's default failure behaviour is to **omit and record**, never to emit
a partial or escalated surface. Four behaviours are prohibited because each turns
a compile-time defect into a runtime vulnerability or a correctness failure at the
boundary:

1. **Emitting an operation with an incomplete signature.** It produces a phantom
   parameter, which fails in the caller.
2. **Falling back to a permissive permission default.** It converts an unreadable
   declaration into a grant.
3. **Fabricating an unrestricted input schema.** It converts an extraction failure
   into a silent acceptance of input the host cannot use.
4. **Silently dropping a unit or operation.** It makes an incomplete surface
   indistinguishable from a complete one, defeating the benchmark that would
   otherwise detect the cause.

Each prohibition is a security rule. The first three widen or misstate authority
or acceptance; the fourth destroys the signal that would reveal the other three.

---

## Appendix A: Notation and Definitions

| Symbol | Meaning |
|:--|:--|
| `H`, `H′` | The host tree before and after a compile run. |
| `u`, `p` | A source unit; its normalized relative path. |
| `P` | `p`, the normalized relative source path used in the unit key (Section 4.1). |
| `N(u)` | Canonical normal form of a unit (Section 4.2). |
| `D(u)`, `C` | Content digest; canonical content digest used in the unit key. |
| `K` | Compiler and configuration fingerprint (Section 4.1). |
| `K_unit` | Content-addressed unit key: `Hash("brud-wrap/unit-key/v1" ‖ u32(|P|) ‖ P ‖ u32(|C|) ‖ C ‖ u32(|K|) ‖ K)`. |
| `Hash` | Collision-resistant hash function used for unit keys and artifact digests. |
| `X(u)` | Export set of a unit. |
| `I(u)` | Internal symbol set of a unit, by declaration or documentation marker. |
| `O(u)` | Operation set: `X(u) \ I(u)`. |
| `σ(o)` | Signature of an operation: name, ordered bindings with presence, local types. |
| `β` | One parameter binding with its presence class. |
| `κ(o)` | Adapter profile of `o`, in `{D, W, L}`. |
| `Φ` | Synthesis map from parsed units to artifact paths. |
| `μ` | Mirror map on paths (Section 2.2). |
| `dir(p)`, `stem(p)`, `ext(p)` | Directory components, final component without extension, and final extension of `p`. |
| `join(a, b)` | Normalized path concatenation using `/` separators. |
| `ε`, `𝔽`, `Ext` | Extension map; set of format families; set of adapter extensions. `ε : 𝔽 → Ext` is total and injective. |
| `Units_parsed` | Units that parsed successfully; the domain of `Φ`. |
| `WRAP_COLLISION_STEM`, `WRAP_COLLISION_CASE` | Refusal diagnostics for stem and case-fold path collisions (Section 2.2). |
| `π(u)` | Manifest projection of a unit's operation set. |
| `fam(u)` | Format family of a unit. |
| `τ(o)` | Type projection of an operation. |
| `G_N` | Generation `N` of the published surface. |
| `audience(a)` | Intended caller audience of adapter `a`; `ai` is intent, not a grant (Section 2.4). |
| `layer(a)`, `isolation(a)` | Boot-time decisions made by the composition and seal, not compiler output. |
| `⊑` | Narrowing order on permissions. |
| `sanitize_doc(s)` | Unicode normalization and removal of control, bidirectional, and zero-width characters from documentation before projection (Section 6.3). |
| **Reference oracle** | Independent labeled extraction of the corpus used as benchmark ground truth (Section 5.2.1). |
| **Statically-determinable** | Oracle label for a unit or export whose interface is decidable without executing the host; included in the SESR and OEC denominators. |
| **Non-determinable** | Oracle label for a documented dynamic or unparseable form; reported separately with its reason. |
| **Unit** | One host source artifact, or an equivalent compilable module. |
| **Export set** | The symbols a unit statically exports. |
| **Eligible operation** | An exported, non-internal, oracle-labeled `statically-determinable` symbol with a valid operation name (Section 5.3.2). |
| **Mirrored unit adapter** | A generated participant boundary definition that delegates its operations to one supplier module inside the same participant and owns no behaviour. |
| **Manifest fragment** | The projection of one unit's operations into the participant manifest model. |
| **Generation** | A self-contained, validated set of artifacts plus an aggregate manifest, published atomically. |
| **Profile** | The shape of delegation: direct, web context, or lifecycle guarded. |
| **SESR / OEC / SSF** | Syntactic Extraction Success Rate / Operation Extraction Coverage / Semantic Signature Fidelity. |

---

## Appendix B: The Normalized Interface Representation

The NIR is the boundary contract between any frontend and the shared back end. It
is defined here so a future polyglot frontend can be specified against a fixed
target rather than against the TypeScript/JavaScript frontend's internals.

A conforming NIR is a set of unit records. Each record carries exactly the
following, and no backend may depend on anything else:

| Field | Content | Constraint |
|:--|:--|:--|
| `path` | Normalized relative unit path | Necessary; sufficient together with `formatFamily` to derive the mirrored artifact path (Section 2.2) |
| `formatFamily` | The unit's native format family | Backend emits in this family (Invariant 3) |
| `exports` | Eligible symbols with their signatures | Bindings with presence classes and locally resolved types (Section 3.2); documentation is sanitized and provenance-tagged (Section 6.3) |
| `dispositions` | The ledger entries for the unit | Every skip and omission carries a reason (I6) |
| `annotations` | Documentation-derived constraints | Monotonic narrowing only; documentation is data, not instruction (Section 6.3) |

Three requirements make the NIR usable as a contract.

**Sufficiency.** The NIR must contain everything Stages 3 and 4 need, so the back
end never reaches back into the frontend's input. A field the back end must derive
from source is a hole in the contract.

**Neutrality.** The NIR must contain no construct that only one input family
produces. If a frontend needs a construct the NIR cannot express, the missing
construct belongs in the NIR, not in a frontend-specific channel.

**Fidelity.** A conforming frontend must represent each unit's declared interface
exactly, including the opacity rule for unresolved types and the overload rule.
A frontend that resolves what it cannot see, or emits what it cannot verify,
violates this specification even if its back end is shared and correct.

---

## Appendix C: Conformance Checklist

An implementation conforms when every row is demonstrated, with the evidence
named.

| # | Requirement | Section | Evidence |
|:--|:--|:--|:--|
| 1 | Host digests unchanged across a compile run | 2.1 | Before-and-after digest comparison |
| 2 | Every adapter delegates; no host logic duplicated | 2.1 | Statement-class inspection |
| 3 | One adapter per unit at the mirrored path; stem/case collisions refuse with `WRAP_COLLISION_STEM`/`WRAP_COLLISION_CASE` | 2.2 | Injectivity, collision-refusal, and path audit |
| 4 | No artifact carries two suppliers | 2.2 | Preimage size check |
| 5 | Adapter format family equals unit format family | 2.3 | Format audit per artifact |
| 6 | Declared types preserved; none invented, none dropped | 2.3 | Type projection comparison |
| 7 | Participant records `userland`/`ai` intent; layer and isolation are boot/seal decisions, not compiler output | 2.4 | Manifest and packaging audit |
| 8 | Pipeline is pure and output is byte-identical on unchanged input | 2.5, 3.4 | Reproducibility diff |
| 9 | Every unit and symbol has a recorded disposition | 2.5, 3.5 | Ledger completeness check |
| 10 | Documentation can only hide or tighten | 2.5, 6.3 | Monotonicity check with and without annotations |
| 11 | Dynamic export patterns are reported, not guessed | 2.5, 3.1 | Non-exhaustive report present and counted |
| 12 | Bindings carry presence classes, not bare arity | 3.2 | Signature audit against declarations |
| 13 | Unresolved types yield opaque schemas | 3.2 | Schema audit |
| 14 | One symbol yields one operation; overloads unify, configure, or skip | 3.2 | Overload audit |
| 15 | No unrestricted schema fabricated for an unrepresentable overload | 3.2, 5.5 | Manifest scan |
| 16 | Profiles W and L selected only by contract, configuration, or setup hook | 3.3 | Selection witness audit |
| 17 | Every operation has exactly one profile and a witness | 3.3 | Classification audit |
| 18 | Conflicting operation identities refuse the merge | 3.4 | Conflict injection |
| 19 | Unit key includes path, canonical content, compiler/configuration fingerprint, and frontend implementation digest | 4.1 | Key derivation audit |
| 20 | Cache hit equals full-pipeline output; stored artifact and fragment digests verify before materialization | 4.4 | Differential warm/cold run and corruption injection |
| 21 | Modification re-emits one unit; deletion prunes and reconciles; traversal/metadata costs are measured | 4.3, 4.8 | Change-set trace and complexity trace |
| 22 | `--force` ignores every cache read and recompiles all | 4.3 | Forced-run trace |
| 23 | No path from STAGING or VALIDATED to ACTIVE | 4.5 | State machine audit and injected invalid generation |
| 24 | Observers see only a complete generation | 4.6 | Concurrent-reader fault injection |
| 25 | Corpus of 200 meets the stratification rule and has a pinned oracle label set | 5.1, 5.2.1 | Corpus digest and oracle label manifest |
| 26 | `SESR = 100%` and `OEC = 100%` on oracle-defined denominators; SSF exactness holds | 5.3 | Benchmark report with oracle confusion matrix |
| 27 | `p95 ≤ 500 ms` per 50,000 lines, cold and warm, including traversal, metadata verification, cache validation, and publication | 5.3.4, 4.8 | Benchmark report with distribution |
| 28 | Caller permission and participant-internal execution are separate subjects | 6.1 | Authority-path audit |
| 29 | Empty default request set; no undeclared capability requested | 6.5 | Manifest scan |
| 30 | Exact delegation; no retained handles | 6.5 | Adapter inspection |
| 31 | Failures omit and record; publication is atomic | 6.9, 4.6 | Fault-injection run |
| 32 | Documentation is sanitized and provenance-tagged before manifest/MCP projection | 6.3, 6.8 | Description audit and prompt-injection fixture |

---

## Appendix D: Open Questions

These are recorded so they are answered deliberately rather than by an
implementation's convenience.

1. **Profile table extensibility.** A fourth profile would be a change to `K`
   (Section 4.1) and therefore cache-invalidating. Whether the profile table
   should be versioned independently of this specification is open.
2. **NIR versioning.** The NIR is defined here as version 1. The compatibility
   rule between NIR versions, and whether a frontend may target several, is
   deferred to the first polyglot specification.
3. **Cross-composition mirroring.** This specification mirrors one host tree into
   one composition. The behaviour when one tree is a member of several
   compositions, and mirrors must not collide, is not decided here.
4. **Publication under concurrent compiles.** Atomicity is specified for one
   writer. Whether two concurrent writers must serialize on the generation
   pointer, or whether the second must be refused, is not decided.
5. **Configuration channel for explicit schemas and profiles.** Section 3.2 and
   Section 3.3 both require an explicit configuration surface for overloads and
   for profile selection. Its shape is an implementation task, but its authority
   is bounded here: it may narrow, never widen (Section 6.3).

---

## Related Records

- [`ARCHITECTURE_RULES.md`](../../ARCHITECTURE_RULES.md) — binding platform
  invariants, including the kernel-independence rule this specification is written
  against.
- [`UNIVERSAL_EXPOSED_API_MODEL.md`](../architecture/UNIVERSAL_EXPOSED_API_MODEL.md)
  — the exposed API, scope, and call-chain origin model the output targets.
- [`Q02_REQUEST_NOT_GRANT.md`](../architecture/Q02_REQUEST_NOT_GRANT.md) — the
  request-not-grant rule that Section 6.1 specialises for generated code.
- [`Q03_TRUST_ROOT_CONTENT_HASH.md`](../architecture/Q03_TRUST_ROOT_CONTENT_HASH.md)
  — the content-hash trust root that Section 6.6 relies on.
- [`SECURITY_ARCHITECTURE.md`](../architecture/SECURITY_ARCHITECTURE.md) — the
  daemon and client boundary decisions.
- [`WASM_HOST_INTERFACE.md`](../architecture/WASM_HOST_INTERFACE.md) — the
  isolation contract for non-composed participants.
- [`microkernel-architecture-spec.md`](../architecture/microkernel-architecture-spec.md)
  — the routing and service model.
- [`compositions-and-config.md`](../../docs-next/03-concepts/compositions-and-config.md)
  — the composition unit, its three layers, and the seal.
- [`ENGINE_ARCHITECTURE_STANDARD.md`](../architecture/ENGINE_ARCHITECTURE_STANDARD.md)
  — the zero-leakage and adapter-boundary standard.
- [`packages/kernel/src/contracts/manifest.ts`](../../packages/kernel/src/contracts/manifest.ts)
  — the participant manifest model, including `kinds[].operations` and
  permissions.
- [`packages/protocol/src/daemon/methods.ts`](../../packages/protocol/src/daemon/methods.ts)
  — the `ui`/`ai` caller-audience contract.
- [`CONTRIBUTING.md`](../../CONTRIBUTING.md) — contribution, commit, and pull
  request standards.
