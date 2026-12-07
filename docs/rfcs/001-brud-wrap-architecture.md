# RFC 001: The Brud Wrap Compiler Engine

| Field | Value |
|:--|:--|
| **Identifier** | RFC-0001 |
| **Status** | Proposed |
| **Date** | 2026-12-07 |
| **Domain** | Capability synthesis, static analysis, composition projection |
| **Audience** | Kernel and tooling contributors, composition builders, security reviewers |
| **Tracking issue** | [#155](https://github.com/rahatarch/brud/issues/155) |
| **Boundary** | Specification only. No runtime, package, or behavioural change is proposed. |

This document is a systems specification, not an implementation guide. It is
deliberately independent of any programming language, source syntax, framework,
file extension, or runtime. Where a concept below corresponds to a construct
that every language realises differently, the specification names the concept
and constrains its observable properties, never the notation that expresses it.

Terminology and notation are fixed in [Appendix A](#appendix-a-notation-and-definitions).
Two terms are used throughout with exact meaning: a **unit** is one host source
artifact (a file or an equivalent compilable module); a **host codebase** is the
tree of units handed to the compiler.

---

## 1. Abstract and Problem Formulation

### 1.1 Abstract

The Brud Wrap Compiler is a deterministic transformation that reads a host
codebase as an unmutated black box and emits, alongside it, a capability
surface that mirrors the host's structure exactly. The emitted surface is
expressed as composition participants whose declared operations correspond to
the host's explicitly exported interfaces. The compiler never edits host code,
never copies host logic, and never widens an interface the host did not already
export. It produces two kinds of output per compiled unit: a **mirrored adapter**
that owns no behaviour and delegates every operation to the host at runtime, and
a **manifest fragment** that projects the unit's operations into the participant
manifest model the kernel already admits.

The specification's purpose is to make that transformation reviewable. It
defines four architectural invariants, a four-stage pipeline with declared
inputs, outputs, and failure modes, an incremental compilation model with a
soundness argument, a falsifiable benchmark protocol, and a containment
argument for generated code. A conforming implementation is one that satisfies
the invariants and cannot pass the benchmark while violating them.

### 1.2 The discovery latency bottleneck

An agentic system that operates on a repository must first learn what the
repository can do. In current practice that learning is performed by
re-reading files, searching for export statements, and inferring callable
signatures from prose and from incidental structure. Three costs follow, and
they compound.

**Cost 1: repeated discovery.** The capability surface is recomputed per
session and per agent. Nothing about the result persists as a reviewable
artifact, so two sessions over the same commit can reach different conclusions
about the same interface, and neither conclusion is auditable after the fact.

**Cost 2: non-determinism.** Inference from prose is probabilistic. A model
that is asked the same question twice, or two models asked the same question
once, may disagree about arity, parameter order, optionality, or whether a
symbol is public. Non-determinism is tolerable in conversation and
intolerable in a system boundary, because a boundary must fail predictably.

**Cost 3: human prompt engineering.** Because the surface is not derived, it
must be described. The description is authored by a person, maintained by a
person, and silently wrong the moment the code changes. The maintenance burden
grows with repository size, so the largest repositories — where the bottleneck
is most expensive — accumulate the least reliable descriptions.

The bottleneck is structural, not incidental. It scales with repository size in
the range of 50,000 to 500,000 lines of code, which is the range in which
teams actually operate: large enough that exhaustive reading is infeasible,
small enough that the whole tree is present locally.

### 1.3 Existing options and why both fail

Two options exist today, and the specification rejects both by construction.

**Rewrite the application to expose a surface.** This makes the repository
depend on the agent platform. The team now owns code that exists for a reason
unrelated to its product; every refactor must respect an interface it did not
choose; and the dependency is directional — the application is shaped by the
consumer. This violates the principle that a platform adapts to its host, not
the reverse.

**Hand-maintain one monolithic description.** This collapses a structured tree
into a single artifact. It loses the correspondence between capability and
location, so a reader cannot tell which part of the repository a capability
belongs to; it drifts silently because nothing regenerates it; and it cannot
express the difference between an exported interface and an internal helper
except by manual omission, which is exactly the judgement most likely to be
wrong.

The gap is therefore specific: there is no formal statement of a transformation
that (a) leaves the host untouched, (b) preserves the host's topology, (c)
derives its surface from evidence rather than prose, and (d) can be shown to
have those properties.

### 1.4 Mission

> Synthesise a deterministic, reviewable capability surface for an unmodified
> host codebase, in sub-second time for a 50,000-line tree, without human
> prompt engineering and without a single edit to host code.

Sub-second is a design constraint rather than a performance aspiration. A
transformation that takes minutes cannot run on every save, cannot sit inside an
agent loop, and therefore cannot be trusted to be current. The latency bound is
what makes currency achievable, and currency is what makes the surface
trustworthy.

### 1.5 Scope and non-goals

**In scope.** Static derivation of exported operations; classification of those
operations into behavioural archetypes; emission of mirrored adapters and
manifest fragments; incremental recompilation keyed by content; benchmark and
containment requirements.

**Out of scope.** Runtime execution of host code during compilation; semantic
type checking of host code; behavioural testing of host operations; discovery of
interfaces that the host does not export; modification of host code; design of
the kernel primitives the output targets (those are fixed elsewhere and are
consumed, not changed, by this specification). See
[`UNIVERSAL_EXPOSED_API_MODEL.md`](../architecture/UNIVERSAL_EXPOSED_API_MODEL.md)
for the exposed API model and
[`compositions-and-config.md`](../../docs-next/03-concepts/compositions-and-config.md)
for the composition unit of boot.

---

## 2. Architectural Invariants

An invariant below is binding. Each is stated as an obligation, given a
predicate that detects its violation, and paired with the consequence of
violation. An implementation that satisfies three of the four is not a partial
implementation of this specification; it is non-conforming.

### 2.1 Invariant 1 — Zero-Rewrite and Runtime Delegation

**Obligation.** The host codebase is an unmutated black box. For every unit `u`
in the host tree, the content digest of `u` before compilation equals its
content digest after compilation. The compiler writes only outside the host
tree. Every emitted adapter delegates; it does not restate.

**Formal statement.** Let `H` be the host tree, `digest(u)` the hash of a unit's
canonical content, and `H'` the tree after a compile run. Then

```
∀ u ∈ H : digest_H(u) = digest_H'(u)
```

and for every emitted adapter `a` with supplier unit `u`, the invocation target
of each of `a`'s operations resolves at runtime to the live binding in `u`, not
to a copy.

**Delegation predicate.** An adapter is delegating when its body consists only
of interface binding: identifier resolution, argument forwarding, and result
forwarding. Any statement in the adapter that is not one of those three is a
violation. Delegation is therefore decidable by inspection, which is the point:
a reviewer does not have to compare semantics, only statement classes.

**Violation if.** Any host unit's digest changes; any adapter contains a
statement derived from a host unit body; any operation's effect is reproduced
rather than invoked.

**Why it is first.** Every other guarantee is cheap if the compiler may rewrite
the host. A transform that edits its input can make anything true. Zero-rewrite
is what forces the compiler to prove its claims against a fixed object, and it
is what lets a team adopt the surface without granting write access to their
source tree.

### 2.2 Invariant 2 — Mirrored Structural Topology

**Obligation.** Generated capability structure mirrors the host's directory
layout one-to-one. For every compiled unit there is exactly one adapter, at the
corresponding path. Monolithic artifacts are prohibited: no artifact may carry
the operations of more than one unit.

**Formal statement.** Let `dir(p)` be the directory components of a relative
path and `stem(p)` its final component without extension. Define the mirror map

```
μ(p) = dir(p) / stem(p) · ε(fmt(p))
```

where `ε` selects the adapter extension for the unit's native format family.
A synthesis `Φ : U → A` from compiled units to artifacts is **topology
preserving** iff it is injective and

```
∀ p ∈ U : dir(Φ(p)) = dir(p) ∧ stem(Φ(p)) = stem(p)
```

Injectivity is the anti-monolith condition: `Φ` is a function, so no unit has
two adapters, and the preimage of any artifact is a single unit. Aggregation of
several units into one artifact makes `Φ` many-to-one and is therefore
detected as a violation of injectivity, not as a stylistic preference.

**Violation if.** An artifact's directory differs from its unit's directory; an
artifact carries operations whose suppliers are two or more distinct units; two
artifacts claim one unit; an artifact is emitted at the tree root for a unit
that lives in a subdirectory.

**Consequences of violation.** A mirrored surface is navigable: a reader who
knows where a capability lives in the host knows where it lives in the surface,
and vice versa. A monolithic surface destroys that correspondence and forces
the reader back into search, which is the bottleneck this specification exists
to remove. Mirroring is also what makes incremental pruning safe: an artifact's
identity is its unit's path, so deletion is unambiguous.

### 2.3 Invariant 3 — Native Format Fidelity

**Obligation.** A generated adapter preserves the host unit's native format and
type-system conventions. An adapter for a unit written in a given format family
is emitted in the same family. Declared types are carried through unchanged;
undeclared types stay undeclared. The compiler does not invent a type, widen an
annotation to a permissive one, or erase an annotation to simplify emission.

**Formal statement.** Let `fam : Units → 𝔽` map a unit to its format family, and
let `τ` be the type projection that reads declared type information from an
abstract syntax representation. Fidelity requires

```
fam(Φ(p)) = fam(p)
```

and, for every operation `o`, that the emitted type projection is the identity
on declared types and the empty projection on undeclared ones:

```
τ(emitted(o)) = τ(host(o))
```

with the additional constraint that no type appears in the emitted projection
that has no counterpart in `τ(host(o))`. The projection is total where the host
declares, empty where the host is silent, and never augmenting.

**Violation if.** An adapter is emitted in a format family other than its
unit's; an emitted parameter carries a type the host did not declare; a host
declaration is dropped so the surface looks simpler; a nullable or optional
declaration is flattened.

**Why fidelity rather than neutrality.** A compiler that emits everything in one
uniform format family would be easier to write and would break the correspondence
between surface and host twice: once in the format a reviewer expects to see,
and once in the type information the host actually committed to. Fidelity keeps
the emitted artifact legible to whoever maintains the unit.

### 2.4 Invariant 4 — Bounded Execution Surface

**Obligation.** Only explicitly exported interfaces become operations. Internal
helpers and private procedures are excluded, and their exclusion is a
consequence of the derivation rule rather than a filter applied afterwards.

**Formal statement.** Let `X(u)` be the set of symbols `u` exports, and `I(u)` the
set of symbols `u` marks as internal by declaration or documentation annotation.
The operation set of a unit is

```
O(u) = X(u) \ I(u)
```

and the manifest projection of `u` must satisfy `π(u) = O(u)` exactly. Because
membership in `O(u)` requires membership in `X(u)`, any symbol with
`exported(s) = false` is excluded from `π(u)` by the definition of set
difference. The exclusion is a theorem, not a heuristic:

```
exported(s) = false  ⇒  s ∉ X(u)  ⇒  s ∉ O(u)  ⇒  s ∉ π(u)
```

and symmetrically, `s ∈ I(u) ⇒ s ∉ O(u) ⇒ s ∉ π(u)`. The surface is bounded
above by the export set and below by the internal set; nothing else can enter it.

**The `open` escape hatch is prohibited.** The manifest model permits a kind to
declare its operations as open, meaning the owner defines operation names at
runtime. A compiler emitting `open` would produce an unbounded surface with no
static upper bound and would defeat this invariant. A conforming compiler always
emits an exhaustive operation map, so the kernel's existing refusal of unlisted
operations becomes a second, independent enforcement of the bound: even if the
compiler erred, the kernel refuses a name it was not told about.

**Violation if.** A non-exported symbol appears in a manifest fragment; a
symbol annotated internal appears; a kind is emitted with an open operation set;
the manifest operation set is a strict superset of `O(u)`.

**Assessment of the four invariants.** They are not independent, and the
dependencies are deliberate. Invariant 1 makes the host a fixed object against
which 2, 3, and 4 are measured. Invariant 2 makes 4 local: because an artifact
maps to one unit, the bounded surface is checkable per artifact. Invariant 3
makes 4 legible: the emitted types are the host's types, so a leaked internal
symbol is visible as a name the host never declared public. A design that
"satisfies" 2 and 4 but rewrites host code satisfies nothing, because the
object being measured has moved.

---

## 3. The Four-Stage Transformation Pipeline

The pipeline is a composition of four pure functions. Purity is required, not
incidental: Section 4's cache soundness argument depends on the output being a
function of the input and nothing else. No stage executes host code, resolves
network resources, reads ambient environment state, or consults a clock.

```
        ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
  H ───▶│ Stage 1  │──▶│ Stage 2  │──▶│ Stage 3  │──▶│ Stage 4  │───▶ A, M
        │ Topology │   │ Signature│   │ Archetype│   │ Synthesis│
        └──────────┘   └──────────┘   └──────────┘   └──────────┘
             T              S              K              (A, M)
```

`H` is the host tree, `T` the abstract representation set, `S` the signature
set, `K` the classified operation set, `A` the artifact set, and `M` the root
composition manifest.

### 3.1 Stage 1 — Static Topology and Interface Ingestion

**Input.** The host tree `H`.

**Output.** For each unit, a deterministic abstract syntax representation and the
unit's export set `X(u)`.

**Obligation.** Parsing is a total, pure function of unit content:

```
parse(N(u1)) = parse(N(u2))  whenever  N(u1) = N(u2)
```

where `N` is the canonical normal form defined in Section 4.2. The stage
records, for every unit, the unit's relative path and its format family. It does
not evaluate the unit, does not load its dependencies, and does not require the
unit to be runnable.

**Determinism.** Two runs over identical content produce identical
representations. Representation identity is structural, not incidental:
comments significant to Stage 2 are preserved, and any normalization applied by
`N` is applied identically to both runs.

**Failure mode.** A unit that cannot be parsed is **omitted and recorded**. It is
never partially ingested, because a partial representation would produce a
partial signature, and a partial signature produces a phantom parameter in
Stage 2. Omission is local: one unparseable unit does not abort the run, and a
run with any recorded omission cannot report a 100% extraction success rate
(Section 5.3.1). Silent omission — dropping a unit without recording it — is a
violation, because it makes an incomplete surface indistinguishable from a
complete one.

**Cost.** Linear in the total size of the tree, `O(Σ|u|)`, with per-unit work
bounded by that unit's parse.

### 3.2 Stage 2 — Semantic Signature Extraction

**Input.** The Stage 1 representations and export sets.

**Output.** For each operation, a signature

```
σ(o) = ( name, (p₁ … pₙ), arity, optionality, defaults, shape, documentation )
```

where each `pᵢ` is a declared parameter binding, `shape` records structured
bindings (destructuring, variadic, defaults), and `documentation` records the
declarative constraints attached to the symbol, including internal markers.

**Obligation: soundness.** Every parameter in the emitted signature corresponds
to a declared binding in the representation. There are no phantom parameters:

```
∀ o ∈ O(u), ∀ p ∈ params(σ(o)) : p ∈ bindings(ast(o))
```

**Obligation: completeness.** Every declared binding of an operation appears in
its signature. No parameter is silently dropped:

```
∀ o ∈ O(u), ∀ b ∈ bindings(ast(o)) : b ∈ params(σ(o))
```

**Obligation: documentation monotonicity.** Documentation attached to a symbol
may only constrain the surface. It may mark a symbol internal (removing it), it
may supply a description, and it may supply an input constraint. It may never
add an operation, widen a type, or grant an authority. Restated as a lattice
property, the documented signature is always a subset of the undocumented one:
`σ_doc(o) ⊆ σ(o)` on the operation set, and the type projection is unchanged by
documentation. This clause exists because documentation is untrusted text that
flows into a security-relevant surface; the monotonicity requirement means the
worst a hostile comment can do is hide a capability, never add one.

**Structured bindings.** A binding whose shape is a record or a sequence is
carried as a shape, never flattened into an invented list of scalar parameters.
Flattening would violate completeness and would produce a signature the host
does not accept.

**Failure mode.** An operation whose signature cannot be extracted soundly is
**omitted and recorded**. It is never emitted with a partial parameter list,
because a partial list is a phantom parameter waiting to happen: the caller
supplies arguments the host will not receive, or omits one the host requires.
The failure is recorded against the unit and the operation name.

### 3.3 Stage 3 — Operational Archetype Classification

**Input.** The signature set `S`.

**Output.** A total classification `κ : O → 𝔄` where

```
𝔄 = { PFS, SWC, SLS }
```

**The three archetypes.**

| Archetype | Name | Defining property |
|:--|:--|:--|
| `PFS` | Pure Functional Service | Result is determined by the declared parameter vector alone; the operation holds no lifetime state and requires no transport pairing. |
| `SWC` | Stateful Web/HTTP Controller Adapter | The operation is shaped as a transport exchange: a request-side handle and a response-side handle are bound in the leading positions, with an optional continuation in the trailing position. The operation produces its effect through the response handle rather than through a return value. |
| `SLS` | Stateful Lifecycle SDK | The operation observes or mutates state whose lifetime exceeds one call, or participates in an acquisition/release ordering that the caller must respect. |

**Obligation: totality and single-label.** Every operation receives exactly one
archetype. There is no unclassified residue and no multi-label result.

**Obligation: determinism.** `κ` is a pure function of the signature. The same
signature classifies identically across runs, machines, and corpus members.

**Decision procedure.** Classification is an ordered decision over structural
features, with the first matching rule selecting the label:

1. **Transport pairing.** If the leading bindings form a request/response pair
   and arity is consistent with an exchange (the pair, plus optionally one
   continuation), classify `SWC`.
2. **Lifetime coupling.** If the signature carries a state or lifetime handle,
   or the operation belongs to a declared acquisition/release pairing,
   classify `SLS`.
3. **Default.** Otherwise classify `PFS`.

The order is normative. It resolves the only ambiguity that arises in practice,
an exchange that also carries a lifetime handle, in favour of the exchange:
the transport pairing is the more specific structural signature, and the
handler's effect is mediated by the response handle in either reading.

**Structural cues take precedence over names.** Parameter names are a weak,
format-dependent signal; structural shape is the primary evidence. An
implementation may consult names as an additional feature, but only where
structure is ambiguous, and the choice must be recorded as the classification
witness. Classification is therefore never derived from a name alone.

**Obligation: witness.** Every classification emits a witness naming the rule
that fired. A misclassification is then auditable: a reviewer reads the witness
and sees which structural feature was decisive, rather than re-deriving the
decision. A classification without a witness is a violation.

**Why classify at all.** The archetype determines the adapter's delegation
shape and the operation's default authority. A pure operation forwards a value
and needs no lifetime handling; an exchange forwards handles and must never
retain them past the call; a lifecycle operation must express acquisition and
release as separate operations so the caller can control ordering. Emitting one
delegation shape for all three would either retain handles (a leak) or drop
lifetime semantics (a correctness defect).

### 3.4 Stage 4 — Artifact Synthesis and Manifest Projection

**Input.** The classified operation set `K`, with signatures and witnesses.

**Output.** The artifact set `A` and the root composition manifest fragment set
`M`.

**Obligation: injection.** Synthesis is injective on units (Invariant 2) and
emits exactly one artifact per compiled unit.

**Obligation: projection exactness.** The manifest projection satisfies
`π(u) = O(u)` for every unit, with each operation carrying its name, its
declared input constraint, and an explicit permission (Section 6.3). The
manifest is a projection of the operation set, not a second source of truth: it
can be recomputed from the fragments at any time.

**Obligation: idempotence.** Re-running synthesis over unchanged input produces
byte-identical artifacts and a byte-identical manifest. Emission order is
canonical (lexicographic by unit path), so output determinism does not depend
on traversal order or concurrency.

**Obligation: merge refusal.** When two units claim the same operation identity
within one composition, the compiler refuses the merge and names both suppliers.
It does not resolve the conflict by precedence, recency, or silence. A silent
resolution would make the surface depend on traversal order, which contradicts
determinism.

**Delegation shape per archetype.** `PFS` adapters forward arguments and return
values. `SWC` adapters forward the request and response handles and must not
retain either after the call returns. `SLS` adapters expose acquisition and
release as declared operations and route each operation to the host's live
instance; the adapter holds no state of its own.

**Failure mode.** A unit whose classification is unresolved, or whose emission
would violate an invariant, is **not emitted** and is recorded as a gap. The
manifest is written atomically: a failed run leaves the previous manifest
intact, so a consumer never observes a partially updated surface.

---

## 4. Incremental Compilation and Content-Addressed Caching

Compilation is dominated by Stages 1 through 3, which are linear in the size of
the tree. For the transformation to hold its latency bound on a tree of 500,000
lines, a run that changes one unit must cost one unit, not the tree.

### 4.1 Cache model

The cache is a total function from a unit key to a synthesis result:

```
C : Key ⇀ (Artifact, ManifestFragment)
Key = SHA-256( c(u) ‖ K )
```

where

- `c(u) = SHA-256(N(u))` is the content address of the unit, and
- `K` is the compiler fingerprint, `K = SHA-256(spec-version ‖ archetype-table-digest ‖ projection-template-digest ‖ configuration-digest)`.

Keying on content alone would be unsound: a change to the archetype table or
the projection template changes the output for identical input. Folding the
compiler fingerprint into the key makes every semantic change to the compiler
invalidate the cache that depended on it, which is the only correct behaviour.

### 4.2 Canonical normal form

`N` maps a unit's bytes to a canonical encoding. It must preserve every
property that Stages 1 through 3 read:

- all declared identifiers, parameter bindings, and type declarations;
- all documentation content, including internal markers;
- all structural nesting and binding shapes.

It may normalize properties that carry no meaning for compilation, such as line
ending convention and trailing whitespace outside significant regions. The
definition of "significant" is part of the compiler fingerprint: changing it
changes `K` and invalidates the cache. `N` must be injective on the equivalence
class it defines, so that `N(u1) = N(u2)` implies the two units are
interchangeable for every stage.

### 4.3 Invalidation rules

| Event | Condition | Action | Cost |
|:--|:--|:--|:--|
| **Hit** | `Key(u) ∈ dom C` | Reuse artifact and fragment; bypass Stages 1–4 for `u` | O(1) |
| **Modification** | `c(u)` changed | Recompile `u` alone; replace its artifact and fragment | O(size of `u`) |
| **Deletion** | `u` absent from the tree | Prune artifact and fragment; remove the operation identities | O(1) + manifest projection |
| **Rename** | Path changed, content unchanged | Treat as deletion plus creation | O(size of `u`) |
| **Compiler change** | `K` changed | Invalidate the whole cache | O(tree) |

A cache hit bypasses compilation entirely; the cached artifact and fragment are
already the output the pipeline would produce. A modification triggers
re-emission of exactly one unit and its manifest fragment. A deletion triggers
automated pruning of the artifact and of the manifest entries whose only
supplier was that unit. Rename is deliberately modelled as two events rather
than one, because a rename that preserved an artifact path would violate
Invariant 2's path correspondence.

### 4.4 Soundness of a cache hit

**Claim.** If `Key(u₁) = Key(u₂)` and both hit the same cache entry, the cached
output equals the output the full pipeline would produce for `u₂`.

**Argument.** The pipeline is a composition of pure functions, and by Stages 1–4
its output depends only on (i) the canonical content `N(u)`, and (ii) the
compiler fingerprint `K`. `Key` is a collision-resistant hash of exactly those
two inputs. Equal keys therefore imply equal pipeline inputs, and equal inputs
to a pure function imply equal outputs. The argument's two premises are
obligations on the implementation: the pipeline must be pure (Section 3), and
`K` must cover every input that affects output (Section 4.1). A pipeline that
reads ambient state, or a fingerprint that omits a template, breaks the
argument while leaving the code superficially correct. Both are therefore
conformance requirements rather than implementation notes.

The argument is a claim about equality, not integrity. A cache entry is trusted
only to the extent that the cache store itself is trustworthy; the specification
does not claim the store is tamper-proof, and Section 6.5 places the cache
outside the trust boundary of the emitted surface.

### 4.5 Convergence and self-healing

The manifest is a projection of the fragment set (Section 3.4), so it can be
recomputed from fragments without recompiling any unit. This gives three
properties.

**Convergence.** Running the compiler twice over an unchanged tree produces no
diff on the second run. The second run is a fixpoint, and a non-empty diff is a
determinism defect.

**Self-healing.** An artifact or a manifest entry that was corrupted or lost
outside a compile run is restored by the next run, even with a warm cache,
because the fragment set is authoritative for the manifest and the unit key is
authoritative for the artifact.

**Orphan freedom.** An artifact with no supplier unit is a stale artifact and is
pruned. The check is by supplier path, not by timestamp, so it does not depend
on clock agreement.

### 4.6 Atomicity and concurrency

Unit compilation is independent, because each unit's output depends only on that
unit. Units may therefore be compiled concurrently, and the only shared write is
the manifest. That write is atomic and total: the new manifest is constructed in
full and then installed, so a reader observes either the previous manifest or
the next one, never a mixture. Output ordering is canonical regardless of
completion order, so concurrency cannot introduce nondeterminism into the
artifact set.

### 4.7 Complexity

Let `n` be the number of units and `m` the changed set. Cold compilation is
`O(Σ|u|)`; warm compilation is

```
O( Σ_{u ∈ m} |u| + |M| )
```

where the second term is the manifest projection, which is linear in the number
of operations rather than in the size of the tree. A warm run is therefore
independent of tree size, which is the property the latency bound in Section 5
relies on.

---

## 5. The 200-Codebase Wild-World Benchmark Specification

A benchmark is useful only if it can fail. This section defines a corpus,
metrics, thresholds, and a failure rule that together make a conformance claim
falsifiable. It is normative: an implementation that passes its own tests and
fails this benchmark is not conforming.

### 5.1 Corpus construction

**Size and provenance.** The corpus is exactly 200 production open-source
repositories drawn from the wild. Each repository is a real, publicly available
project with a permissive licence and no history of generated-source pollution.

**Size band.** Each repository contains between 50,000 and 500,000 lines within
the compiled set. This is the band in which the discovery bottleneck is
expensive (Section 1.2). Repositories outside the band are excluded, not
rescaled.

**Diversity constraints.** The corpus is stratified so that no single format
family, build system, or architectural style dominates:

- no format family contributes more than 30% of the corpus;
- no single repository contributes more than 1% of the total measured lines;
- the corpus contains pure-library, service, controller-heavy, and
  lifecycle-heavy projects in proportions that make each archetype
  non-negligible (each archetype present in at least 10% of repositories);
- repositories are drawn from multiple independent organisations, so no
  organisation's conventions can stand in for general correctness.

**Exclusions.** Vendored dependencies, generated sources, and test-only trees are
excluded from the compiled set, and the exclusion rule is recorded per
repository so the corpus is reproducible. Exclusion is applied uniformly and
before measurement; a repository's compiled set is fixed for every run.

**Immutability.** Each corpus member is pinned by commit digest. The corpus is
versioned as a set of digests, so a benchmark result names the exact objects it
measured.

### 5.2 Reference conditions

- **Hardware.** A single reference machine class, recorded with the result.
  Latency is reported for that class and is not extrapolated.
- **Warm-up.** Each repository is compiled once to populate the cache, then
  measured over repeated cold-cache and warm-cache runs as declared.
- **Isolation.** Measurement runs do not share a cache between repositories, so
  a hit in one cannot mask a cost in another.
- **Statistics.** Report the median, the 95th percentile, and the maximum.
  Report the sample count. A single maximum value without a distribution is not
  a measurement.

### 5.3 Primary metrics

#### 5.3.1 Syntactic Extraction Success Rate (SESR)

```
SESR = (units parsed successfully) / (units in the compiled set)
```

**Target: 100%.** Success means the unit was parsed and reached a recorded
disposition. Recorded omission counts as failure for this metric; silent
omission is a separate, disqualifying defect. A result is reported with both
numbers — attempts and successes — so a partial parse cannot be hidden behind a
rounded percentage.

#### 5.3.2 Semantic Signature Fidelity (SSF)

SSF is a conjunction of three exactness conditions. Each is reported separately
because they fail for different reasons and a single blended score would hide
which.

| Condition | Definition | Target |
|:--|:--|:--|
| Phantom parameters | Parameters in an emitted signature with no declared binding, summed over all operations | `0` |
| Leaked internal operations | Emitted operations whose symbol is not exported or is marked internal | `0` |
| Signature fidelity | Operations whose emitted name, arity, optionality, and declared types equal the host's | `100%` |

Phantom parameters are the primary failure mode of signature inference and the
reason Stage 2 has both a soundness and a completeness obligation. A phantom
parameter is worse than a missing operation: it produces a surface that appears
callable and is not, so the failure surfaces at invocation time in the caller
rather than at compile time in the compiler.

#### 5.3.3 Latency Bounds

```
Latency is reported per 50,000 lines of compiled set.
Target: p95 ≤ 500 ms, median ≤ 250 ms.
```

Latency is measured cold (empty cache) and warm (fully populated cache) and
reported separately. The cold figure is the cost of a fresh checkout; the warm
figure is the cost of a save. Both are required, because a system that is fast
only when warm cannot run in the loop the specification is designed for.

**Line counting.** Lines are non-blank, non-comment physical lines in the
compiled set. The counting rule is recorded with the result, so latency numbers
across reports are comparable.

### 5.4 Failure rule

A benchmark run **fails** if any of the following holds:

1. `SESR < 100%`;
2. any phantom parameter or leaked internal operation is observed;
3. signature fidelity is below 100%;
4. `p95` latency exceeds 500 ms per 50,000 lines;
5. any repository is silently omitted, or any recorded omission is missing a
   reason;
6. the result set does not name the corpus digests, the compiler fingerprint,
   and the hardware class.

A run that cannot fail is not a test. The thresholds above are the conditions
under which this specification's central claims — totality of extraction,
exactness of signatures, and sub-second synthesis — are falsified.

### 5.5 Reported artifacts

Each run produces a report containing the corpus digest set, the compiler
fingerprint, the reference conditions, the three metrics with distributions, and
a per-repository breakdown. The per-repository breakdown is required so that a
failure can be attributed to a format family rather than to the compiler as a
whole. A report that contains only aggregate scores cannot support the
diagnosis the benchmark exists to enable.

### 5.6 Threats to validity

- **Corpus bias.** A corpus chosen from familiar projects overestimates
  performance. The stratification rule in Section 5.1 limits but does not
  eliminate this, and the corpus is versioned so the bias is at least constant
  and inspectable.
- **Cache masking.** A warm measurement can hide a cold cost. The two are
  reported separately precisely so neither is presented as the whole.
- **Archetype imbalance.** A corpus dominated by one archetype rewards a
  classifier tuned to it. The 10% floor per archetype is the mitigation.
- **Timing variance.** Latency on shared hardware is noisy. Reporting p95 and
  maximum rather than a single mean makes the noise visible instead of averaging
  it away.

---

## 6. Security, Isolation, and Failure Containment

Generated code is code, and it runs inside a composition. The security question
is therefore narrow and answerable: can a generated surface acquire authority it
was not given, and can it reach a capability the kernel would have refused a
hand-written participant? Both answers must be no, and both must be no **by
construction**, not by review.

### 6.1 Authority model

A generated adapter is a participant. It is not a privileged artifact, it is not
trusted because a compiler produced it, and it receives no authority that a
hand-written participant would not receive. Three consequences follow.

**No ambient authority.** The adapter executes in the same isolation as any
participant of its layer. It cannot read the host filesystem, spawn processes,
open sockets, or read environment state except through an exposed API for which
it holds a grant. It does not run in the compiler's authority, and the
compiler's read access to the host tree does not transfer to the runtime.

**No implicit capability request.** The generated manifest requests only
capabilities the host explicitly declares it needs. The default request set is
empty. Where a declaration is absent, the compiler requests nothing and records
the omission; a compiled surface that requests a capability the host never
declared is a violation, because the request would become a grant decision the
host never made.

**Layer membership is unchanged.** A generated participant belongs to the same
three-layer model as any other: hardcore, composed, or loaded, decided by the
composition's builder and sealed by content hash. The compiler confers no
official status. Official status is a per-composition declaration sealed by the
builder, and no artifact produced by a compiler can claim it. See
[`ARCHITECTURE_RULES.md`](../../ARCHITECTURE_RULES.md) for the binding rule and
[`SECURITY_ARCHITECTURE.md`](../architecture/SECURITY_ARCHITECTURE.md) for the
companion boundary decisions.

### 6.2 No ambient state channel

Delegation must not become a side channel. Invariant 1 requires that an adapter
invoke the host's live binding; it does not permit the adapter to carry state on
the host's behalf, and it does not permit a hidden context path into the host.

**Obligation.** The invocation of a host operation supplies exactly the
operation's declared parameter vector, in declared order, and nothing else. The
adapter does not attach an ambient handle, does not capture a module-private
binding for public use, and does not retain a request or response handle after
the call returns.

```
invoke(o, args) = host(o)(args)   ∧   |args| = arity(o)   ∧   args ≅ params(σ(o))
```

This is the containment version of Invariant 4. A bounded surface is not merely
a surface that lists fewer names; it is a surface whose operations cannot reach
state beyond their declared parameters. A hidden handle would let a `PFS`
operation observe state it did not declare, which is how a pure surface becomes
an ambient-authority leak.

### 6.3 Kernel permission gates

Every operation carries an explicit permission in its manifest projection, and
the projection is default-deny.

**Obligation: explicit permission.** No operation is emitted without a
permission. The kernel model already requires an operation-level permission, or
a kind-level fallback, and refuses a manifest where both are absent. The
compiler emits at least one of the two for every operation, so the kernel's
admission check is satisfied by an explicit decision rather than by a default
the compiler assumed.

**Obligation: default-deny.** Where the host declares no permission, the emitted
permission denies every caller and the omission is recorded. A permissive
default would invert the platform's default of the narrowest scope. The
manifest model's default scope is the kernel-narrowest, and a compiler that
substituted a wider default would be widening on the host's behalf.

**Obligation: no widening.** The compiler may not emit a scope or permission
wider than the host declares. Widening is a security-sensitive decision that
the composition's builder makes and records; a compiler that widened would let
a source comment change reachability, violating documentation monotonicity
(Section 3.2).

**Bounded surface as a second gate.** Because the compiler always emits an
exhaustive operation map and never `open` (Invariant 4), the kernel refuses any
operation name the manifest did not list. Two independent mechanisms therefore
bound the surface: the compiler's derivation and the kernel's admission. Neither
is trusted alone.

### 6.4 Isolation and the cage

Generated code does not choose its isolation. The composition decides whether a
participant runs caged, and the compiler's output does not change that decision.
A generated participant that the composition has not declared official runs only
inside the isolation primitive, like any other. The specification adds one
requirement: the adapter must be produced in a form the isolation boundary can
accept, which means it must not depend on the compiler's presence, on build-time
state, or on a private channel to the compiler process.

See [`WASM_HOST_INTERFACE.md`](../architecture/WASM_HOST_INTERFACE.md) for the
isolation contract and [`microkernel-architecture-spec.md`](../architecture/microkernel-architecture-spec.md)
for the routing model.

### 6.5 Threat model and containment

| Threat | Vector | Containment |
|:--|:--|:--|
| **Ambient host authority** | Adapter imports a host-internal module or reads the filesystem directly | Zero ambient authority (6.1); only exposed APIs with grants are reachable; direct imports are refused by the platform boundary |
| **Privilege widening via documentation** | A hostile comment declares a wider permission or a broader type | Documentation monotonicity (3.2); permission default-deny (6.3); comments cannot add operations or widen types |
| **Hidden state channel** | Adapter retains a request handle or captures module state | Exact-arity delegation (6.2); no retained handles; archetype-specific delegation shape (3.4) |
| **Surface inflation** | Internal helper leaked as an operation; `open` kind emitted | Invariant 4 as a set-difference theorem; `open` prohibited; kernel refuses unlisted names |
| **Path escape** | A crafted unit path escapes the host root or collides with another artifact | Mirror map normalizes and confines paths; collisions refuse the merge rather than overwrite |
| **Partial artifact** | A parse failure produces a half-emitted adapter with phantom parameters | Fail-closed omission (3.1, 3.2); atomic manifest write (4.6) |
| **Stale surface** | A deleted unit leaves a callable artifact | Automated pruning on deletion (4.3); orphan check by supplier path (4.5) |
| **Cache poisoning** | A tampered cache entry is trusted as pipeline output | The cache is outside the surface's trust boundary (6.5); composition seals and content hashes are the trust root (6.1) |
| **Cross-composition confusion** | Artifacts from one composition are read into another | Composition identity is part of the compiler fingerprint and the manifest's composition scope |

**Trust root.** Generated artifacts are trusted exactly as far as their content
hash is trusted, no further and no less than any other participant. The
compiler is not a trust root. A compiler compromise cannot widen a pre-sealed
composition's reach, because the seal pins contents and the boot verifies them.

### 6.6 Failure containment

The default failure behaviour of the compiler is to **omit and record**, never
to emit a partial or escalated surface. Three behaviours are prohibited because
each converts a compile-time defect into a runtime vulnerability:

1. **Emitting an operation with an incomplete signature.** It produces a phantom
   parameter, which is a correctness failure at the boundary.
2. **Falling back to a permissive default.** It converts an unreadable
   declaration into a grant.
3. **Silently dropping a unit or an operation.** It makes an incomplete surface
   indistinguishable from a complete one, so a caller cannot tell that a
   capability is missing rather than absent.

Each prohibition is a security rule, not a quality preference: the first two
widen authority, and the third defeats the benchmark that would otherwise detect
the widening's cause.

---

## Appendix A: Notation and Definitions

| Symbol | Meaning |
|:--|:--|
| `H` | The host codebase: the tree of units handed to the compiler. |
| `u`, `p` | A unit; its relative path. |
| `N(u)` | Canonical normal form of a unit (Section 4.2). |
| `c(u)` | Content address: `SHA-256(N(u))`. |
| `K` | Compiler fingerprint: hash of spec version, archetype table, templates, configuration. |
| `X(u)` | Exported symbol set of a unit. |
| `I(u)` | Internal symbol set of a unit, by declaration or documentation marker. |
| `O(u)` | Operation set: `X(u) \ I(u)`. |
| `σ(o)` | Signature of operation `o`: name, parameters, arity, optionality, shapes, documentation. |
| `κ(o)` | Archetype of `o`, in `{PFS, SWC, SLS}`. |
| `Φ` | Synthesis map from compiled units to artifacts. |
| `μ` | Mirror map on paths (Section 2.2). |
| `π(u)` | Manifest projection of a unit's operation set. |
| `fam(u)` | Format family of a unit. |
| `τ(o)` | Type projection of an operation. |
| `SESR` | Syntactic Extraction Success Rate. |
| `SSF` | Semantic Signature Fidelity. |
| **Unit** | One host source artifact, or an equivalent compilable module. |
| **Operation** | One callable interface the host exports and the compiler surfaces. |
| **Mirrored adapter** | A generated artifact that delegates every operation to its supplier unit and owns no behaviour. |
| **Manifest fragment** | The projection of one unit's operations into the participant manifest model. |

---

## Appendix B: Conformance Checklist

An implementation conforms when every row below is demonstrated, with the
evidence named.

| # | Requirement | Section | Evidence |
|:--|:--|:--|:--|
| 1 | Host digests unchanged across a compile run | 2.1 | Digest comparison of the host tree before and after |
| 2 | One adapter per unit, at the mirrored path | 2.2 | Path and injectivity audit over the artifact set |
| 3 | No artifact carries two suppliers | 2.2 | Preimage size check |
| 4 | Adapter format family equals host format family | 2.3 | Format audit per artifact |
| 5 | Declared types preserved; none invented; none dropped | 2.3 | Type projection comparison |
| 6 | Manifest operation set equals `X(u) \ I(u)` exactly | 2.4 | Set comparison per unit |
| 7 | No kind emitted with an open operation set | 2.4 | Manifest scan |
| 8 | Parsing is pure and deterministic | 3.1 | Reproducibility run over identical content |
| 9 | No phantom parameters; no dropped bindings | 3.2 | Signature soundness and completeness audit |
| 10 | Documentation can only shrink the surface | 3.2 | Monotonicity check with and without documentation |
| 11 | Every operation has exactly one archetype and a witness | 3.3 | Classification audit |
| 12 | Re-emission is byte-identical on unchanged input | 3.4 | Idempotence diff |
| 13 | Conflicting operation identities refuse the merge | 3.4 | Conflict injection |
| 14 | Cache hit equals full-pipeline output | 4.4 | Differential run, warm versus cold |
| 15 | Modification re-emits one unit; deletion prunes | 4.3 | Change-set trace |
| 16 | Corpus of 200 members meets the stratification rule | 5.1 | Corpus digest manifest |
| 17 | `SESR = 100%`; `SSF` exactness conditions hold | 5.3 | Benchmark report |
| 18 | `p95 ≤ 500 ms` per 50,000 lines | 5.3.3 | Benchmark report with distribution |
| 19 | Default-deny permission for undeclared authority | 6.3 | Manifest scan |
| 20 | Exact-arity delegation; no retained handles | 6.2 | Adapter inspection |
| 21 | Failures omit and record; manifest write is atomic | 6.6, 4.6 | Fault-injection run |

---

## Appendix C: Open Questions

These are recorded so they are answered deliberately rather than by an
implementation's convenience. Each is a decision this specification declines to
fix now.

1. **Archetype extensibility.** The three archetypes are the initial set. Adding
   a fourth is a change to `K` (Section 4.1) and therefore a cache-invalidating
   decision. Whether the archetype table should be versioned independently of
   the specification is open.
2. **Cross-composition mirroring.** This specification mirrors one host tree
   into one composition. The behaviour when a host tree is a member of several
   compositions, and the mirror must not collide, is not decided here.
3. **Disposition of unparseable units.** Omission and recording is required. The
   question of whether a run with recorded omissions may still publish a surface
   — as opposed to refusing the whole run — is left to the composition's
   builder, subject to the benchmark's failure rule.
4. **Latency under concurrency.** The bound is specified for a single reference
   machine class. Whether it must hold under concurrent runs sharing a machine is
   not decided.

---

## Related Records

- [`ARCHITECTURE_RULES.md`](../../ARCHITECTURE_RULES.md) — binding invariants,
  including the kernel-independence rule this specification is written against.
- [`UNIVERSAL_EXPOSED_API_MODEL.md`](../architecture/UNIVERSAL_EXPOSED_API_MODEL.md)
  — the exposed API, scope, and call-chain origin model the output targets.
- [`microkernel-architecture-spec.md`](../architecture/microkernel-architecture-spec.md)
  — the routing and service model.
- [`SECURITY_ARCHITECTURE.md`](../architecture/SECURITY_ARCHITECTURE.md) —
  boundary decisions for the daemon and client surfaces.
- [`WASM_HOST_INTERFACE.md`](../architecture/WASM_HOST_INTERFACE.md) — the
  isolation contract for generated participants.
- [`compositions-and-config.md`](../../docs-next/03-concepts/compositions-and-config.md)
  — the composition unit, layers, and seal.
- [`ENGINE_ARCHITECTURE_STANDARD.md`](../architecture/ENGINE_ARCHITECTURE_STANDARD.md)
  — the zero-leakage and adapter-boundary standard.
- [`packages/kernel/src/contracts/manifest.ts`](../../packages/kernel/src/contracts/manifest.ts)
  — the participant manifest model, including `kinds[].operations` and
  permissions.
- [`CONTRIBUTING.md`](../../CONTRIBUTING.md) — contribution, commit, and pull
  request standards.
