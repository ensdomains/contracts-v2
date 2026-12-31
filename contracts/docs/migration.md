# Phased v1 → v2 Migration

The v1 → v2 migration runs as eight explicit phases, driven by the `bun run migration` operator CLI
from `contracts/`. Phases run **strictly in order**.

## Start here

Rehearse before running anything for real. One command runs every phase against a throwaway
local Anvil fork of the network, impersonating every signer, with smoke checks interleaved — nothing
touches a real chain:

```bash
cd contracts
bun run compile
bun run migration -- fork full --network sepolia --csv-file ./csv-data/ens-registrations-sepolia.csv
```

Then pick your deployment context; it determines which phases apply:

- **Live public network (sepolia/mainnet)** — v1 already exists on-chain; run phases **1–7** (and **8** on mainnet) with real
  signer keys. On mainnet the owner, URP admin, and v1 owner are the DAO/multisig, so owner-gated
  phases run with `--calldata-only` (or deferred) and execute through a Safe. → [Live deployment
  (Sepolia)](#live-deployment-sepolia).
- **Clean testnet (fresh v1)** — no usable v1; deploy a fresh v1 stack first (**phase 0**), then
  phases 1–7, always including `TestnetV1PremigrationRegistrar`. Sepolia only.
  → [`clean-testnet`](#clean-testnet).
- **Fork / Tenderly rehearsal** — dry-run phases 1–8 against a fork of the target network. Local Anvil
  via [`fork full`](#fork-full) as above; a live fork (real v1 state) via a
  [Tenderly virtual testnet](#tenderly-virtual-testnets).

Two things cut across every path:

- **Phase 7 splits by network.** **Sepolia is a reuse network** — the top proxy already fronts the
  intermediate one, so `switch-urp-to-managed` is skipped. **Mainnet and fresh chains are bootstrap**
  — run `switch-urp-to-managed` first. See
  [Phase 7](#phase-7-switch-the-universal-resolver-to-v2).
- **Already migrated once?** Extra steps apply and no phase may be skipped — read
  [Re-deploying onto an already-migrated network](#re-deploying-onto-an-already-migrated-network)
  before you start.

## Phases

Phase numbering matches the console output of the `fork full` orchestrator in
[`script/migrate.ts`](../script/migrate.ts). Every command below also takes the shared
[common options](#common-options) (`--network`, `--rpc-url`, deployment dirs); run any command with
`--help` for its authoritative option list.

| Phase | Action | Command(s) | Applies to | Signer |
| --- | --- | --- | --- | --- |
| 0 | Deploy fresh v1 contracts | part of `clean-testnet` | clean-testnet only | `deployer` |
| 1 | Deploy all v2 contracts, including reverse-registrar adapters and the HCA stack on HCA-enabled networks (registrar and migration deferred) | `phase deploy-v2` | live + clean-testnet | `deployer` / `owner` / `urManager` (+ v1 owner) |
| F1 | *(optional)* Seed the ENSv1 test fixture corpus and check the shaped v1 state | `fixture fund-actors` → `seed-v1` → `verify-v1` | live + clean-testnet | fixture operator + actors (+ v1 owner) |
| 2 | Seed v1 names as reserved on v2 | `premigration run` → `build-index` → `reconcile` | live + clean-testnet | BatchRegistrar owner |
| 3 | Freeze v1 registrations | `phase disable-v1-registrars` (+ `verify-*`) | live + clean-testnet | v1 owner |
| 4 | Keep unmigrated names renewable, and lock down v1 | `authorize-v1-renewer` → `activate-v1-handoff-controllers` → `activate-v1-renewer` (+ `verify-*`) | live + clean-testnet | v1 owner |
| 5 | Final pre-migration sync, and names registered directly | `premigration run` → `register-direct-names` → `build-index` → `reconcile` | live + clean-testnet | BatchRegistrar owner, `deployer` |
| 6 | Enable the v2 controller and open migration | `disable-batch-registrar` → `enable-v2-registrar` → `enable-migration` (+ `verify-*`) | live + clean-testnet | registry root-role admin |
| 7 | Switch Universal Resolver to v2 (cutover) | `phase upgrade-managed-urp` (+ `switch-urp-to-managed` on bootstrap) (+ `verify-urp`) | live + clean-testnet (bootstrap step mainnet/fresh only) | `urManager` (+ top URP owner on bootstrap) |
| 8 | Hand the v2 registries over | `phase hand-over-registry-admin` (+ `verify-roles --stage post-registry-handover`) | where the owner is not the deployer (mainnet) | `deployer` |

### Phase 0: deploy fresh v1 (clean-testnet only)

- **Applies to:** clean-testnet only. Sepolia/mainnet already have v1.
- **Command:** no standalone command; it is the first step of [`clean-testnet`](#clean-testnet).
- **Prerequisites:** none — it is the entry step of `clean-testnet`. Sepolia only.
- **Env / args:** `--network sepolia`, `--rpc-url`, `--deployer <address>`. A funded deployer key is
  required unless the RPC provides state controls (local node or Tenderly virtual testnet, which
  impersonate instead).
- **Expected outcome:** a fresh v1 ENS stack (from `lib/ens-contracts/deploy`) deployed into
  `deployments/v1/<namespace>`, giving a v1 set to migrate from.

### Phase 1: deploy v2 contracts

- **Command:**
  ```bash
  bun run migration -- phase deploy-v2 --network sepolia

  # On live networks, record the v1-owner txs instead of broadcasting, then replay them:
  bun run migration -- phase deploy-v2 --network sepolia \
    --defer-v1-owner-transactions \
    --deferred-v1-owner-transactions-file .dev/phase1-v1owner.jsonl
  bun run migration -- phase execute-owner-txs --network sepolia \
    --role v1Owner --file .dev/phase1-v1owner.jsonl
  ```
  Add `--include-testnet-premigration-registrar` on testnet/clean runs to also deploy
  `TestnetV1PremigrationRegistrar`. Re-run with `--resume` to continue an *interrupted* deploy.
  The deploy keeps at most a few RPC requests in flight at once, and asks a read refused by a rate
  limit or a busy node again after a growing wait, so a throttled RPC slows it down rather than
  stopping it.
- **Prerequisites:** `bun run compile`; a freshly funded deployer (phase 1 sends many transactions).
- **Env / args:** `DEPLOYER_KEY` (also the `owner` fallback and the BatchRegistrar owner);
  `SEPOLIA_V1_OWNER_KEY` / `V1_OWNER_KEY` for the v1-owner writes. On a real chain, `phase deploy-v2`
  (and `redeploy-root` / `redeploy-contracts`) refuses to start without
  `--defer-v1-owner-transactions` when the owner or the v1 owner is not the deployer: it would
  otherwise send their writes part-way through the run, and stop there if a key is missing or the v1
  registrar is not yet the v1 owner's. Rehearsals on a fork or a local node are not checked.
- **Expected outcome:** all v2 contracts deployed with the `ETHRegistrar` and migration controller
  grants **deferred** to [phase 6](#phase-6-enable-the-v2-controller) (`BatchRegistrar` holds
  `REGISTRAR | RENEW` for seeding, and no v1 name can migrate yet); the URP proxy chain points at the v1 `UniversalResolver`
  (see [universalResolver.md](./universalResolver.md)); the v2 reverse-registrar adapters are deployed
  and authorized as controllers on the v1 reverse registrars; on HCA-enabled networks, the shared HCA
  contracts are deployed and the standalone implementation is approved by `StandaloneHCAFactory`;
  artifacts written to `deployments/<network>/` (deploys fresh by default — see
  [Deployment artifacts](#deployment-artifacts)).

The deferred v1-owner transactions point the v1 `.eth` resolver at `ENSV2Resolver` and authorize the
reverse adapters, including `DefaultReverseRegistrarAdapter` when HCA is enabled.

`eth` and `reverse` are registered in the v2 root to the deployer with every role and admin role,
`reverse` pointing at `ENSV1Resolver`. Admin roles on a name cannot be granted after registration, so
only a transfer of the token can pass them on, and the DAO timelock, the mainnet owner, has no ERC-1155
receiver to accept one. The phase 8 handover therefore transfers both tokens, with every role on them,
to the name owner.

HCA deploys as shared infrastructure only — the validator, factory, upgrade set and standalone
implementation. Individual owner-bound HCAs stay counterfactual and are created lazily through the
factory. Sepolia uses the fixed Rhinestone intent executor and production USDC addresses from
[`script/deploy-constants.ts`](../script/deploy-constants.ts), overridable through the `HCA_*`
variables; local, test and clean-testnet deployments use mocks. `--resume --tags hca` refreshes that
stack inside an existing namespace, redeploying only what changed and preparing grants for the
replacement reverse adapters plus revocations of every prior one — replay the deferred owner
transactions afterwards.

Phase 1 also deploys the standalone `UniversalResolverV1`, which no proxy points at
(see [universalResolver.md](./universalResolver.md)). To add it to a namespace deployed before it
existed, run `phase deploy-v2 --resume --tags UniversalResolverV1`: it deploys that one contract and
leaves the rest of the namespace untouched.

### Phase 2: initial pre-migration

- **Command:**
  ```bash
  bun run migration -- premigration run --network sepolia \
    --csv-file <registrations.csv> --work-dir .dev/premig-1

  # Sign-off: build an index from a source other than the CSV's, then reconcile
  bun run migration -- premigration build-index --network sepolia --work-dir .dev/premig-1
  bun run migration -- premigration reconcile --network sepolia \
    --work-dir .dev/premig-1 --csv-file <registrations.csv>
  ```
- **Prerequisites:** phase 1 complete. A current v1 registration CSV (Dune export for sepolia,
  BigQuery for mainnet). See [premigration.md](./premigration.md) for the CSV format, expiry rule,
  checkpointing, and verification.
- **Env / args:** BatchRegistrar owner key (`PREMIGRATION_PRIVATE_KEY`, `BATCH_REGISTRAR_OWNER_KEY`,
  or `DEPLOYER_KEY`); on a fork, `--impersonate-account <address>` sends as that owner and ignores
  the keys in the environment; `--csv-file`, `--work-dir`, `--bonus-period-days` (default 62),
  `--max-gas-price <gwei>` (on mainnet, sends wait while the gas price is above the median mainnet
  price by default, and never pay more than it; see
  [Gas price limit](./premigration.md#gas-price-limit)).
  `build-index` needs `THEGRAPH_API_KEY` for the default subgraph source, or `--source rpc` and an
  RPC URL to read the v1 `BaseRegistrar` directly.
- **Expected outcome:** every active or in-grace v1 `.eth` 2LD seeded as a **reserved** entry on v2,
  with v2 expiry = v1 expiry + bonus period, except names whose v1 registrant is a `Graveyard` (see
  below). `premigration reconcile` confirms it in both directions.
- **Cost:** `bun run premigration:cost` estimates this phase's ETH cost on mainnet at the mean and
  median gas price of the last 14 days. See [premigration.md](./premigration.md#cost-estimate).

> **Why reconcile rather than verify.** `premigration verify` reads its list of names from the CSV, so
> a name the CSV never contained is invisible to it and the check passes. `premigration reconcile`
> starts from an independently-built index of v1 instead, and compares both ways: every claimable v1
> name must be on v2, and every entry on v2 must trace back to a claimable v1 name. It reports
> *missing*, *unexpected*, and *expiry mismatch* counts, and fails on any of them.
>
> The index must come from a **different source than the CSV**. The CSV is a manual Dune export and
> the index is built from the subgraph, so they are independent; the command refuses to run when a
> CSV's recorded source matches the index's, because verifying a CSV against the indexer that
> produced it cannot detect anything missing from that indexer. Use `--report-only` for a dry read.
>
> **Names whose CSV label pre-migration refuses are listed apart.** ENS writes a label it cannot show
> as text — one nobody knows, or one longer than DNS encoding's 255 bytes — as its labelhash in square
> brackets, and ENSIP-15 disallows brackets in a normalized name. The text alone cannot say whether a
> label of that shape is a placeholder or a name registered with the placeholder text itself; mainnet
> holds a handful of the latter, registered by typing the bracketed form. v1 can: such a name is a v1
> name under the hash of its text, and pre-migration reserves it like any other, while a placeholder's
> own hash is never registered, so pre-migration counts it as an invalid label. Pre-migration also
> refuses a label the export does give as text but that is longer than 255 bytes, which no DNS-encoded
> name can carry, and a row whose label an export leaves empty or fills with text that does not hash
> to the row's labelhash, which it reads in bracketed form (see
> [CSV input](./premigration.md#csv-input)). The name behind a placeholder, or behind a label over 255
> bytes, can never be reserved from the CSV, so when `--csv-file` is given reconcile lists each one
> under "not reservable from the CSV" instead of counting it as missing. A name registered with the
> bracketed text is not listed there: unreserved, it counts as missing. Without the CSV the names
> behind placeholders cannot be told apart and count as missing.
>
> **Read the `cross-source:` line first.** Before comparing anything against v2, reconcile prints the
> CSV's label count beside the index's claimable count. Two independent views of the same chain must
> agree on how many names are live, and a disagreement there is a CSV problem rather than a
> pre-migration problem. The line is meaningful even before phase 2 has written anything, so it can be
> read as a standalone probe of a freshly exported CSV. The counts are compared only when the CSV
> records each name's expiry in Unix seconds, as `expiryDate` (the subgraph schema and its exporter)
> or `expires_raw` (a Dune export). Without one the line reports every row the CSV carries, which is
> not a claimable count, and no comparison is made.
>
> **The independence refusal is opt-in.** It compares a source stamp written beside the CSV, so it
> fires only for a CSV that carries one — `fetch-data` writes a stamp, a manual Dune export does not.
> An unstamped CSV is accepted without the check, which is correct for a Dune export and blind to a
> subgraph-derived one that lost its sidecar. Keep the stamp file with the CSV it describes.
>
> **Two index sources, chosen with `--source`.** `subgraph` (the default) pages TheGraph and needs a
> gateway key. `rpc` reads the v1 `BaseRegistrar` directly: `NameRegistered` logs enumerate every
> label ever registered, and `nameExpires` at the pinned block gives each one's expiry with renewals
> folded in. The chain source needs no gateway key, cannot lag or be deprecated, and is the ground
> truth the subgraph itself indexes — worth preferring when the subgraph is unavailable, or when its
> completeness is the thing in question. It is slower, since it walks blocks rather than a cursor.
>
> ```bash
> bun run migration -- premigration build-index --network sepolia --source rpc \
>   --work-dir .dev/premig-1 --rpc-url $SEPOLIA_RPC_URL
> ```
>
> The scan starts at the registrar's deploy block. That is the block its deployment record holds or,
> for a record with no deploy receipt such as the bundled mainnet one, the first block at which the
> registrar has code, found on chain by bisecting code lookups against an archive node. It narrows
> its range whenever a provider refuses the span. A query that fails for any other reason is asked
> again for a narrower range after a wait that grows with each failure in a row, and the build stops
> after 8 failures in a row. An expiry read that leaves a name unread is asked again the same way.
> So a rate-limited or load-balanced endpoint slows the walk rather than failing it. Both phases
> checkpoint, so `--resume` continues an interrupted build at a block boundary. A partial index built
> from one source refuses to resume as the other.
>
> **`build-index` defaults to `--network mainnet`.** Omitting the flag on a testnet run builds a
> mainnet index and reconciles it against a testnet registry, which reports every name as missing
> rather than failing outright. Pass the network explicitly.
>
> **Expect the enumeration total to exceed the index by a wide margin**, since most names ever
> registered have long since been released, and the index in turn to sit a little above the claimable
> count: the build keeps an extra week beyond the grace period so a name near the boundary can never
> be dropped at build time and then wanted at reconcile time. Sepolia at block 11,575,263: 68,849
> labels ever registered, 9,011 unexpired, 9,739 claimable, 9,782 in the index.
>
> **Names a Graveyard holds are not claimable.** A migration hands the Graveyard each migrated
> name's v1 token, and `Graveyard.clear` re-registers an expired name to itself with an expiry at the
> `uint64` ceiling less the grace period, to take it out of circulation. By expiry alone either reads
> as live, but no v1 owner can claim a reservation for it, and `ETHRegistrar` never offers a reserved
> name. So `premigration run` does not reserve or extend a name whose v1 registrant is a Graveyard,
> `premigration verify` skips it, and `premigration reconcile` does not expect it on v2 ("not
> claimable, v1 registrant is a Graveyard"). The rule is the same in all three. The registrant is
> the live `BaseRegistrar` token holder, or else the registry's owner of the name's node once the
> registration is in grace. When that holder is the `NameWrapper`, the registrant is the wrapper
> token's owner, which is how a locked migration hands a name to the Graveyard
> ([premigration.md](./premigration.md#graveyard-held-names)).
>
> The Graveyard set is every `Graveyard` artifact on this chain: the active namespace's and that of
> every superseded namespace, found the way phase 3 finds superseded controllers. A superseded
> Graveyard keeps the names it took, so the active one alone is not enough. A Graveyard recorded
> against another `NameWrapper` belongs to another v1 and is left out. The commands refuse to run
> when the active namespace has no Graveyard artifact. They also refuse any address that is not a
> Graveyard of this v1: it must answer `NAME_WRAPPER()`, accept a simulated `clear([])`, and report
> the same `NameWrapper` as the rest, whose registrar is the `BaseRegistrar` in use.
> `--graveyards <addresses>` replaces the derived set.
>
> Reconcile reads each registrant from the v1 chain head, for both index sources. That covers the
> names live in the index, and every index name seeded on v2 whose index expiry is no longer live:
> such a name may have been reclaimed after the index was built, or handed to a Graveyard and since
> lapsed. Those are judged by the registrant alone, not by their expiry. The index keeps Graveyard-held names,
> since the reverse pass needs them. In the reverse pass, a v2 entry for a
> Graveyard-held name passes when it is `REGISTERED` once migration has opened (a migrated name) or
> has lapsed. It is reported as unexpected when it is `REGISTERED` before migration opens, or when it
> still holds a reservation, because such a reservation locks the name for nobody. With the default
> bonus period, a reservation written before a Graveyard reclaimed the name has always lapsed by the
> time the reclaim is possible. The `cross-source:` counts go by expiry alone, before this exclusion,
> since the CSV cannot show owners.
>
> A reservation past its expiry but inside the v2 grace period counts as reserved, and the summary
> says how many there are. It reads `AVAILABLE` on v2, yet v2 still refuses it to anyone but its v1
> owner. With the default bonus period, every name still in its v1 grace is either `RESERVED` or in
> this window. See [premigration.md](./premigration.md#cli-reference).
>
> During phases 2 and 5 the expected status is strictly `RESERVED`. Migration does not open to users
> until after phase 5, so a `REGISTERED` name in this window is an anomaly rather than a claim, and is
> reported as unexpected. Pass `--expected-status reserved-or-registered` when reconciling after
> migration has opened. That mode accepts what an open registry does: a name first registered on v2
> that v1 never held, and a migrated name its owner has renewed. It still reports a live v1 name
> registered on v2 without ever being reserved, because its v1 owner has lost it.

If you seeded a fixture corpus, run this a second time against its own CSV and work-dir — see
[Reserving the fixture labels on v2](#reserving-the-fixture-labels-on-v2).

### Phase 3: disable v1 registrars

- **Command:**
  ```bash
  bun run migration -- phase disable-v1-registrars --network sepolia \
    --private-key $SEPOLIA_V1_OWNER_KEY
  bun run migration -- phase verify-v1-registrars-disabled --network sepolia
  ```
- **Prerequisites:** phase 2 complete (so no active name is stranded by the freeze). Signed by the v1
  owner. **`premigration reconcile` must have passed** for this deployment on this chain — the
  command refuses to run otherwise. Freezing v1 is the irreversible step: a claimable name that
  pre-migration missed can never be picked up afterwards, and the reconciliation is what proves none
  was. `--skip-preconditions` overrides the gate when you have a reason to, and
  `--max-reconcile-age-blocks` controls how stale a pass may be (default ~1 day) — names keep being
  registered on v1 until the freeze, so an old pass says nothing about now. Starting a reconciliation
  revokes any earlier pass, so one that fails — or stops early on a refused CSV or a count
  disagreement — leaves none standing. A pass also records the registry it examined, and the freeze
  accepts it only for this deployment's `ETHRegistry`. This command takes the key via `--private-key` explicitly — the env fallback applies only
  when it is run through `phase execute-owner-txs --role v1Owner`.
- **Env / args:** v1 owner key via `--private-key` (or `SEPOLIA_V1_OWNER_KEY` / `V1_OWNER_KEY` through
  execute-owner-txs). `--calldata-only` emits calldata for a multisig instead of broadcasting.
- **Expected outcome:** every v1 authorization the active deployment did not itself grant is revoked; new v1
  registrations frozen. The phase audits three v1 surfaces:

  | Surface | Candidates considered | Revoked via |
  | --- | --- | --- |
  | `BaseRegistrar` | the four v1 registration controllers, the handoff contracts (`ETHRenewerV1`, `Graveyard`, `GraveyardRepairer`, `TestnetV1PremigrationRegistrar`) of **every** namespace on this chain, and any address in the registrar's `ControllerAdded` history that no local artifact accounts for | `RegistrarSecurityController.removeRegistrarController` while it still owns the registrar, else `removeController` |
  | `ReverseRegistrar` | this tooling's handoff contracts granted there (`TestnetV1PremigrationRegistrar`, `ReverseRegistrarAdapter`) of **every** namespace on this chain, plus any address in the registrar's `ControllerChanged` history that reports forwarding to it | `setController(addr, false)` |
  | `DefaultReverseRegistrar` | this tooling's handoff contracts granted there (`TestnetV1PremigrationRegistrar`, `DefaultReverseRegistrarAdapter`) of **every** namespace on this chain, plus any address in the registrar's `ControllerChanged` history that reports forwarding to it | `setController(addr, false)` |

  Only the **active** namespace's handoff contracts are left authorized.
  `verify-v1-registrars-disabled` asserts that complete set and fails on anything else.

  Namespaces are matched against both the network and the active `--deployment-network`, so a custom
  namespace and the archives named after it are scanned too. The active namespace's artifacts are read
  directly rather than through that scan.

  v1-side controllers on the reverse registrars (the official registrar controllers, which set reverse
  records during registration) are **not** touched. A discovered address counts as this tooling's own
  only when it answers `REVERSE_REGISTRAR()` / `DEFAULT_REVERSE_REGISTRAR()` with the registrar holding
  the grant; everything else is listed as `v1-owned, outside migration remit` and left enabled.

> **Use an archival RPC.** Each surface's controller history is read from its events across the whole
> chain — one request per surface on an uncapped endpoint, hundreds and several minutes on one that
> caps `eth_getLogs`. An endpoint that refuses even the smallest span, or a fork whose history
> predates its fork block, **fails** both commands rather than auditing partially.

### Phase 4: keep unmigrated names renewable

- **Command:** three v1-owner steps, **in order**, then verify:
  ```bash
  bun run migration -- phase authorize-v1-renewer            --network sepolia
  bun run migration -- phase activate-v1-handoff-controllers --network sepolia
  bun run migration -- phase activate-v1-renewer             --network sepolia
  bun run migration -- phase verify-v1-renewer               --network sepolia
  bun run migration -- phase verify-v1-registrars-disabled   --network sepolia --require-active-grants
  bun run migration -- phase verify-reverse-adapters         --network sepolia
  ```
- **Prerequisites:** phase 2 complete — `ETHRenewerV1` can only renew names already `RESERVED` on v2.
  Runs right after the phase 3 freeze. Order matters within the phase: every controller grant must be
  made **before** `activate-v1-renewer` transfers registrar ownership away from the v1 owner.
- **Env / args:** v1 owner key (`SEPOLIA_V1_OWNER_KEY` / `V1_OWNER_KEY`, read from env).
  `--calldata-only` for a multisig — with a DAO the three writes combine into one Safe/multisend
  transaction. On testnets `TestnetV1PremigrationRegistrar` is re-authorized alongside the
  `Graveyard` (the individual steps are also available as `activate-v1-graveyard` and
  `authorize-testnet-v1-premigration-registrar`).
- **Expected outcome:** `ETHRenewerV1` authorized as a v1 `BaseRegistrar` controller; `Graveyard` (+
  testnet helper) authorized; v1 `BaseRegistrar` ownership transferred to `ETHRenewerV1`. Unmigrated
  names are renewable from here, each renewal extending the v1 registration, the v2 reservation, and —
  for a wrapped name — the `NameWrapper`'s own copy of the expiry, all in one transaction, leaving the
  v2 entry `RESERVED`. This does **not** reopen the phase 3 registration freeze. `verify-v1-renewer`
  confirms both halves of the state a renewal needs.
- **`GraveyardRepairer` (mainnet only).** The `Graveyard` deployed on mainnet never writes a .eth
  node it already owns, since a migration hands it over with the resolver cleared, so a registry owner
  who hands it a node with a resolver set keeps that resolver live. It cannot be upgraded. Once such a
  registration lapses, `GraveyardRepairer.repair` registers the name to itself, clears the resolver and
  hands the node and the token to the `Graveyard`. Deploy it into the active namespace, so phase 3
  keeps its grant:
  ```bash
  bun run deploy-and-verify:contract GraveyardRepairer --network mainnet \
    --deployment-network mainnet --args '["<Graveyard address>"]'
  ```
  It needs the `BaseRegistrar` controller role. With the registrar owned by `ETHRenewerV1`, the DAO
  grants it in one execution: `ETHRenewerV1.transferRegistrarOwnership` to the DAO,
  `addController`, and the ownership transfer back, so renewals keep working.
  `test/fork/GraveyardRepairer.fork.t.sol` runs both against mainnet.

> **The controller grant alone does not make a name renewable.** `ETHRenewerV1.renew` calls
> `syncWrapper`, which calls `addController` on the v1 `BaseRegistrar` so `NameWrapper` can update a
> wrapped name's expiry. `addController` is **owner-gated**, so a renewal reverts until the registrar
> is owned by `ETHRenewerV1`. That is why the ownership transfer belongs to this phase and not a later
> one: authorizing the controller and deferring the handoff leaves renewals broken for the whole of
> phase 5, which can run for days. `verify-v1-renewer` asserts the pair, and
> `test/e2e/renewerV1Smoke.test.ts` checks that the phase-4 end state renews and that the controller
> grant on its own does not.
>
> **The renewal outage therefore spans phase 3 → phase 4 only.** Run the two back-to-back, or combine
> their `--calldata-only` output into a single Safe transaction, and no renewal window is lost.

> **This is where the v1 owner stops being able to manage v1 controllers.** After
> `activate-v1-renewer` the registrar answers only to `ETHRenewerV1`, so every v1 authorization the
> migration needs has to be granted earlier in this phase. It is recoverable rather than final —
> `ETHRenewerV1.transferRegistrarOwnership` is owner-gated, and
> [`phase reclaim-v1-registrar-ownership`](#cli-commands) uses it to hand the registrar back — but
> renewals stop working for as long as the registrar is elsewhere.
>
> These grants are the last writes to touch v1 authorizations, so
> `verify-v1-registrars-disabled --require-active-grants` is run here to assert the final set in both
> directions: only the active deployment's contracts may hold a v1 grant, and every grant it depends
> on must be present. `fork full` runs this assertion automatically. It is the check that catches a
> superseded deployment's controller surviving the freeze — the phase 3 registration smoke test cannot
> see one, because it only exercises the official registrar controller's path.
>
> **Assert both directions, not just one.** By default that audit only looks for grants that should be
> *gone*: it tests whether a controller is enabled before anything else, so a grant the active
> deployment *needs* but does not have reads as "disabled" and passes. A revoked reverse adapter
> silently stops reverse records being written and nothing else reports it. `--require-active-grants`
> adds the missing direction, and `verify-reverse-adapters` checks the adapters specifically —
> including that each one points back at the registrar holding its grant, so an adapter authorized on
> the wrong registrar is caught too.

`fork full` performs a real renewal in this phase, asserting that the v1 registration, the v2
reservation and the `NameWrapper` expiry all move together, rather than only checking that the
renewer is an authorized controller.

### Phase 5: final pre-migration sync

- **Command:**
  ```bash
  bun run migration -- premigration run --network sepolia \
    --csv-file <fresh-post-freeze.csv> --work-dir .dev/premig-2

  # Names the network registers straight to their owners (mainnet: on.eth)
  bun run migration -- phase register-direct-names --network mainnet
  bun run migration -- phase verify-direct-names   --network mainnet

  # Sign-off: rebuild the index at the current head, then reconcile
  bun run migration -- premigration build-index --network sepolia --work-dir .dev/premig-2
  bun run migration -- premigration reconcile --network sepolia \
    --work-dir .dev/premig-2 --csv-file <fresh-post-freeze.csv>
  ```
- **Prerequisites:** phase 3 freeze done. Export a **fresh** post-freeze registration CSV so names
  registered or renewed since phase 2 are caught up.
- **Syncing only the changed names.** A sync over the whole export reads every name, which takes
  hours. When the earlier syncs ran from v1 registrar events, list the names changed since the last
  one instead, up to a finalized block at or after the freeze, and sync that list. See
  [Syncing only changed names](./premigration.md#syncing-only-changed-names).
  ```bash
  bun run migration -- premigration changed-names --network mainnet \
    --from-block <first block not yet synced> --out .dev/premig-2/input.csv --label-csv <exports...>
  bun run migration -- premigration run --network mainnet \
    --csv-file .dev/premig-2/input.csv --work-dir .dev/premig-2
  ```
  Every change to a v1 expiry, whoever makes it, emits a registrar event, so the list holds every name
  that can need a write. The fresh export is still what `premigration reconcile` checks its index
  against.
- **Env / args:** same BatchRegistrar owner key as [phase 2](#phase-2-initial-pre-migration);
  `THEGRAPH_API_KEY` for `build-index`, or `--source rpc` to index from the chain instead.
- **Expected outcome:** names whose v1 expiry grew since phase 2 have their reservation extended —
  picking up `ETHRenewerV1` renewals since phase 4 — and newly eligible names are reserved for the
  first time. Names already carrying the right expiry are left alone rather than resubmitted, so this
  sync sends only what changed. `premigration reconcile` is the gate. Phase 4 authorizes the
  `Graveyard`, so from here it can reclaim expired names; a name it has reclaimed is skipped, not
  extended to its reclaim expiry.
- **Names registered directly.** A few `.eth` names are registered straight to their owner rather
  than reserved: each network lists them in `DIRECT_REGISTRATIONS`
  ([`script/migrations/plumbing.ts`](../script/migrations/plumbing.ts)). Mainnet lists `on.eth`, which
  the DAO holds on v1 but which no export lists, for the ENS DAO name owner Safe: the DAO timelock
  cannot own a v2 name, because it does not accept ERC-1155 tokens. An entry gives the owner and,
  for the resolver and expiry, either a fixed value or the name's value on v1, read when the command
  runs. `register-direct-names`, signed by the deployer, registers each name not yet registered with
  every role and admin role. It grants itself the `.eth` registry role the name's state needs —
  register-reserved for a name pre-migration reserved, the registrar role otherwise — and revokes
  it afterwards, even if the registration fails. A name already registered as listed is left
  alone; one registered any other way stops the command. `verify-direct-names` checks each name,
  that its owner alone holds its roles, and that the deployer kept no registering role. Run it
  after the freeze, so the v1 expiry no longer changes, and before phase 8, which removes the
  deployer's `.eth` registry admin roles. `premigration reconcile` lists these names apart, as
  "registered directly", once each is registered to its owner with the expected expiry; until
  then it counts each as missing, and one held any other way as unexpected.

If you seeded a fixture corpus, re-run against the same `fixture-premigration.csv` as at phase 2 with
a fresh `--work-dir`; the corpus is frozen by then, so the file does not need regenerating.

### Phase 6: enable the v2 controller

- **Command:** three owner-gated steps, **in order**, then verify:
  ```bash
  bun run migration -- phase disable-batch-registrar          --network sepolia
  bun run migration -- phase enable-v2-registrar              --network sepolia
  bun run migration -- phase enable-migration                 --network sepolia
  bun run migration -- phase verify-v2-registrar              --network sepolia
  bun run migration -- phase verify-migration-enabled         --network sepolia
  bun run migration -- phase verify-roles                     --network sepolia
  ```
- **Prerequisites:** phase 5 complete. Every v1-side write already happened in
  [phase 4](#phase-4-keep-unmigrated-names-renewable), so this phase touches only the v2 registry and
  needs only one signer.
- **Env / args:** registry root-role admin key (`OWNER_KEY`, falls back to `DEPLOYER_KEY`), and
  `--calldata-only` for a multisig. On a fork, `--impersonate-account` signs as that account and
  ignores the keys in the environment.
- **Expected outcome:** `BatchRegistrar` roles revoked (pre-migration seeding ends); `ETHRegistrar`
  granted `REGISTRAR | RENEW` on the v2 `ETHRegistry` — live v2 registrations open; both migration
  controllers granted `ROLE_REGISTER_RESERVED` — v1 owners can migrate their names. Migration opens
  here and not at deploy because a migrated name leaves v1, and it only resolves once v2 is live.
  `verify-v2-registrar` and `verify-migration-enabled` confirm the grants.

  > `verify-roles` audits the v2 side the way
  > [phase 4](#phase-4-keep-unmigrated-names-renewable)'s `verify-v1-registrars-disabled` audits the
  > v1 side, and this is the last step to change v2 authority. It reads every role holder live at its
  > current resource rather than replaying `EACRolesChanged`, because the event log cannot reconstruct
  > the matrix: a name expiring bumps the resource id and orphans every grant against the old one with
  > no transaction and no event, and an ERC-1155 operator inherits the owner's roles through a
  > different event entirely. Logs are used only to decide which addresses to ask about. It catches a
  > role nobody granted, a grant that was never made, and admin bits left behind when only the regular
  > roles were revoked — none of which a single `hasRootRoles` spot check can see.

### Phase 7: switch the Universal Resolver to v2

- **Applies to:** live + clean-testnet. The **`switch-urp-to-managed`** step is **bootstrap-only**
  (mainnet and fresh chains); the sepolia reuse path skips it.
- **Command:**
  ```bash
  # Reuse networks (sepolia): the top URP already fronts the intermediate URP, so only the upgrade runs
  bun run migration -- phase upgrade-managed-urp --network sepolia
  bun run migration -- phase verify-urp          --network sepolia

  # Bootstrap networks (mainnet, fresh chains): point the top URP at the intermediate URP first
  bun run migration -- phase switch-urp-to-managed --network mainnet
  bun run migration -- phase upgrade-managed-urp   --network mainnet
  bun run migration -- phase verify-urp            --network mainnet
  ```

  Snapshot resolution **before** the cutover and diff it after, so the switch is verified by
  comparison rather than by a liveness probe:
  ```bash
  # Before switch-urp-to-managed / upgrade-managed-urp
  bun run migration -- phase snapshot-resolution --network mainnet \
    --names vitalik.eth,ens.eth,<a name with no resolver>,<an offchain name> \
    --out-file .dev/resolution-before.json
  # After
  bun run migration -- phase verify-resolution --network mainnet \
    --snapshot-file .dev/resolution-before.json
  ```
- **Prerequisites:** phase 6 complete. Run **last**, so public resolution flips to v2 only once
  everything else is live.
- **Env / args:** intermediate URP admin key (`UR_MANAGER_KEY`, falls back to `DEPLOYER_KEY`) for
  `upgrade-managed-urp`; top URP owner key (`SEPOLIA_TOP_URP_OWNER_KEY` / `TOP_URP_OWNER_KEY`) for the
  bootstrap `switch-urp-to-managed`. `--calldata-only` for a multisig/DAO. On a fork,
  `--impersonate-account` signs as that account and ignores the keys in the environment.
- **Expected outcome:** the resolution cutover — the intermediate URP is upgraded to
  `UniversalResolverV2` and public resolution serves v2. `verify-urp` confirms both proxy
  implementations: by default it expects the top URP to front the deployment's
  `ManagedUniversalResolverProxy` and that proxy to serve its `UniversalResolverV2`, and fails
  otherwise — so a `--calldata-only` switch the Safe never executed does not pass. Pass
  `--expected-top-implementation` / `--expected-managed-implementation` to check any other state. See [universalResolver.md](./universalResolver.md) for the proxy chain and the
  optional post-cutover step.

> **A proxy pointing somewhere new is not a working cutover.** `verify-urp` compares implementation
> addresses; it says nothing about whether names still resolve. Checking that a name resolves to a
> non-zero address is barely stronger — a name that resolves to the *wrong* address, loses its text
> records, or stops answering a coin type it used to support all pass that test.
>
> `snapshot-resolution` records the real answers first — `addr`, each coin type, each text key, and
> contenthash — and `verify-resolution` re-asks exactly those questions afterwards and fails on any
> record that stopped resolving or returns something different, listing every one. A record that
> only *starts* resolving is reported by name but does not fail the check: a name reserved only in the
> new registry is invisible to the old resolver path and answers once the cutover points at it, as
> freshly seeded fixture names do. A `.eth` name whose v1 registration has outlived its v2 term —
> its v1 expiry plus the bonus period (`--bonus-period-days`, default 62) — is also reported rather
> than failed: v1's registry keeps an expired name's record, so the old path still answers for it,
> while v2 answers only for a live registration, grace included. The term is read from the v1
> `BaseRegistrar`, not from v2, so a live name missing from v2 still fails; a name never registered
> on v1, or whose expiry cannot be read, counts as live. Include awkward cases in `--names`: a name
> with no resolver, a wildcard/offchain name, and a DNS TLD mirror.
>
> `fork full` does this automatically around phase 7 and prints any differences. Its sample is the
> run's own smoke names plus names drawn from `--csv-file` that are confirmed to carry records before
> the switch — a record that reverts on both sides counts as unchanged, so a sample of names that
> resolve nothing would pass while proving nothing. Add your own with `--resolution-names
> <comma-separated>`. When no sampled name resolves anything, the run says the cutover was **not
> verified** rather than reporting an unchanged result.

### Phase 8: hand the registries over

- **Applies to:** networks whose owner is not the deployer — mainnet, where the owner is the DAO.
  On sepolia the deployer is the owner, so there is no one to hand to and the command refuses.
- **Command:**
  ```bash
  bun run migration -- phase hand-over-registry-admin --network mainnet
  bun run migration -- phase verify-roles             --network mainnet --stage post-registry-handover
  ```
- **Prerequisites:** phase 6 complete. Phase 6 needs the deployer's `.eth` registry admin roles,
  and the handover removes them for good. It does not depend on phase 7: on mainnet the handover
  comes first and the Security Council's phase 7 upgrade ends the deployment.
- **Env / args:** `DEPLOYER_KEY` signs the handover. `--owner` overrides who takes the root registry
  (default: the owner the namespace was deployed with). `--name-owner` overrides who takes the `eth`
  token (default: the network's configured name owner, on mainnet the ENS DAO name owner, a Safe
  whose only owner is the DAO timelock; else the owner).
- **Expected outcome:**
  - The name owner holds the `eth` and `reverse` tokens, and on each entry every role with its admin
    role, including transferring the token. The tokens were registered with these roles, and a
    transfer moves the sender's roles with it. It also holds `on.eth` the same way (see phase 5).
  - On both the root registry and the `.eth` registry, the owner holds every root role except the
    dangerous ones, each with its admin role: registering names and reserved names, setting the
    registry's parent, renewing, setting the metadata URI, and contract naming. The dangerous root
    roles (`DANGEROUS_ROOT_ROLES` in `script/deploy-constants.ts`: the registries'
    `UNEMANCIPATED_ROLE_BITMAP` plus the upgrade roles) are setting a name's child registry or resolver, unregistering it,
    letting its owner transfer it, and upgrading the registry, each with its admin role. Nobody
    holds any of them, so both registries are emancipated: no root role reaches a registered name,
    and the `.eth` registry allows safe transfers of its names, which it refuses otherwise.
  - With these roles the owner can add top-level names, give a reserved one, such as a DNS
    top-level name, to its operator by registering it to them (a zero expiry keeps the
    reservation's), and authorize or remove registrars, renewers and migration controllers,
    including one that registers names still reserved by pre-migration.
  - On mainnet the root and `.eth` registries keep the safe-transfer rule they were deployed with,
    which needs the sender to be the only holder of every role on the name. The later rule (#483)
    counts only the roles that reach a name, but neither registry can be upgraded or replaced. So
    the owner, through any of its admin roles, can grant a role on a registered name to another
    account and block that name's safe transfers until it revokes the grant. `unsafeTransfer`
    still moves the name. The handover keeps those admin roles anyway: without them nobody could
    ever authorize or remove a registrar, renewer or migration controller again. Only a DAO vote
    can make such a grant, in public and behind the timelock.
  - The owner holds no role on the `eth` or `reverse` entry. The DAO timelock cannot hold either
    token in any case: it does not accept ERC-1155 tokens.
  - The deployer holds no role on either registry or on the `eth` or `reverse` entry, and holds
    neither token.
  - `BatchRegistrar` and `RootBatchRegistrar` have no owner: the deployer renounces both, so no
    account can send through them again, even if a registry later grants them a role.
    `RootBatchRegistrar` already gives up its root registry role once phase 1 has registered the
    DNS top-level names, and `BatchRegistrar` loses its `.eth` registry roles in phase 6.
  - On every root registry a root replacement archived (`<namespace>-root-<date>`), the deployer
    holds no role, root-wide or on the `eth` or `reverse` entry, and that archive's
    `RootBatchRegistrar` has no owner. Such a root's `eth` and `reverse` tokens stay with the
    deployer, since nothing there lets them move, but carry no role.
  - The registrar, renewer and migration controllers keep the regular roles they need.

  The command first transfers the `eth` and `reverse` tokens, while the deployer is still the only
  account with a role on each entry, as a safe transfer requires. It then makes every grant to the owner before the
  deployer drops anything, then strips the deployer from every archived root, and sends only the
  transfer, grants and revocations still missing. It
  then checks the end state from the registries' own role counts, so a holder it did not look for
  is caught too: the owner is the only admin on each registry, nobody holds a dangerous root role,
  and both registries report themselves emancipated. The handover is the deployer's last action.
  `fork full` runs it and audits the roles after it.

## Replacing the root registry under a live deployment

A deployment whose root registry registered `eth` without the transfer-admin role cannot hand the
`eth` token over: admin roles on a name are fixed at registration, and nothing can unregister `eth`.
`phase redeploy-root` replaces the root registry, with the contracts that hold it as an immutable
(`ENSV2Resolver`, `UniversalResolverV2`, `UniversalHelper`, `DNSTLDResolver`, `DNSAliasResolver`,
`PublicResolverV2`, `MigrationHelper`, `RootBatchRegistrar`) and those built on one of them
(`WrapperRegistryImpl`, `LockedMigrationController`). It also replaces the HCA session validator
(`HCAOwnerAndSessionValidator`), whose current build differs from the one deployed, and the HCA
implementation built over it (`StandaloneHCAImplementation`), and the v2 registrar (`ETHRegistrar`)
and the v1 renewer (`ETHRenewerV1`), whose payment recipient (`beneficiary` in `rocketh/config.ts`,
the ENS DAO endowment Safe on mainnet) is fixed at construction. No account uses any of them until the
DAO approves the HCA implementation and authorizes the renewer, and phase 6 authorizes the registrar.
The command revokes every root role a replaced contract still holds, such as the old renewer's renew
role on the `.eth` registry. Everything else is reused, the `.eth` registry and its pre-migration
reservations above all.

```bash
bun run migration -- phase redeploy-root  --network mainnet \
  --defer-v1-owner-transactions --deferred-v1-owner-transactions-file <file>
bun run migration -- phase verify-deployment --network mainnet
bun ./script/verify.ts --network mainnet
bun run migration -- phase set-eth-parent --network mainnet
bun run migration -- phase verify-roles --network mainnet --stage pre-handoff
bun ./script/generateAddressDocs.ts --network mainnet
```

- `redeploy-root` refuses once the DAO proposal has executed (the v1 `BaseRegistrar` is no longer
  owned by `RegistrarSecurityController`), once go-live has begun, when the deployer can no longer
  set the `.eth` registry's parent, and when any contract that should be reused differs from the
  current build, since the deploy would replace it too. It moves the replaced records to a
  `<namespace>-root-<date>` archive beside the namespace, reruns phase 1 into the same namespace,
  and fails unless exactly the contracts it replaces moved. A re-run resumes an interrupted
  redeploy, and does nothing after a completed one.
- The new root registers `eth` and `reverse` and the DNS top-level names again. The phase 1 DAO
  calls are rebuilt with it: `setRegistrarResolver` now names the new `ENSV2Resolver`, and
  `setImplementationApproval` the new HCA implementation. The freeze and hand-off calls that
  authorize the renewer and give it the v1 `BaseRegistrar` name the new `ETHRenewerV1`.
- The `.eth` registry keeps pointing at the old root until `set-eth-parent`. That command sends
  nothing unless every contract exposing `ROOT_REGISTRY()` reports the new root, no replaced
  contract is still recorded, `verify-deployment` passes (so no record points into the archive),
  every replaced contract's source is verified on Etherscan (`ETHERSCAN_API_KEY`;
  `--skip-source-verification` on a fork), and the new root's `eth` entry points at the `.eth`
  registry with the deployer holding its token.
- The deploy rewrites `deployments/<namespace>/addresses.md`, and `verify-roles` rewrites
  `roles.md`. `generateAddressDocs.ts` then rewrites `docs/addresses/<network>.md`, so the published
  addresses name the new contracts.
- The old root registry and the other replaced contracts stay on chain, unused. The deployer keeps
  its roles on the old root until phase 8, which strips them along with those on the live root.

## Replacing changed contracts under a live deployment

When the contracts change after phase 1, `phase redeploy-contracts` replaces the deployed ones whose
build differs, with every contract that holds one of them as a constructor argument, and reuses the
rest. It never replaces the root registry: keep it with `--keep`, or replace it with
`phase redeploy-root`.

```bash
bun run migration -- phase redeploy-contracts --network mainnet \
  --keep ENSV1Resolver \
  --replace DNSAliasResolver,DNSTLDResolver,ENSV2Resolver,LockedMigrationController,MigrationHelper,PublicResolverV2,UniversalHelper,UniversalResolverV1,UniversalResolverV2,WrapperRegistryImpl \
  --defer-v1-owner-transactions --deferred-v1-owner-transactions-file <dao-dir>/phase1-deferred.jsonl
bun run migration -- phase verify-deployment --network mainnet
bun ./script/verify.ts --network mainnet
bun run migration -- phase verify-roles --network mainnet --stage pre-handoff
bun ./script/generateAddressDocs.ts --network mainnet
```

- The command works out the set from the records and the build. A record whose creation code differs
  from the build, with every metadata trailer removed, is replaced, unless `--keep` names it. Then every
  record whose constructor arguments name a replaced address joins, until no more do. It sends nothing
  unless `--replace` names exactly that set, so a build that changes more than expected stops the run.
- It finds each metadata trailer by its pattern, not by the length in the last two bytes. A constructor
  that reads a constant leaves that constant after the trailer, as in the registries, the address sets,
  `WrapperRegistry`, `PermissionedResolver` and `StandardRentPriceOracle`. The deploy tool reads that
  length, so it never sees a code change in such a contract and keeps its record. Only this command's
  check, which moves the record out of the namespace, gets such a contract replaced.
- It compares each record with the build of the record's own source file. The `ContractNamer` proxy was
  built from the deploy tool's bundled `ERC1967Proxy`, not from ours, so it is compared with that.
- A contract deployed behind a proxy has `<name>_Implementation` and `<name>_Proxy` records beside
  it, and they count as replaced with it. `LockedMigrationController` sits behind an `ERC173Proxy`
  owned by the owner, so replacing it, as when `WrapperRegistryImpl` changes, puts a new proxy at a new
  address. `phase verify-roles` fails unless the owner alone can upgrade every such proxy.
- `--keep` names contracts whose build differs but which must stay, and whose deploy scripts reuse the
  record. It must name exactly those that differ, as the build being compared sees them:
  - `ENSV1Resolver`: every pre-migration reservation names it, and nobody can repoint a reservation.
  - `ETHRegistry` and `RootRegistry`, once a build changes `PermissionedRegistry`: neither can be
    upgraded, the `.eth` registry holds every reservation and registration, and the contracts the DAO
    proposal names hold its address. A registry change made after phase 1 never reaches mainnet.
  - `VerifiableFactory`, only when the build differs from it: many contracts hold its address. Its
    creation code embeds the proxy's, whose metadata changes whenever the compiler settings of the
    build do, so a build made elsewhere than the original deploy's can differ from it. The mainnet
    build on the deploy server matches it.
- A record whose code matches the build, but whose embedded metadata trailer differs, has no code
  change. The deploy tool would still replace it, so the command refuses unless `--keep` names it.
- It refuses once the DAO proposal has executed or go-live has begun. It moves the replaced records to a
  `<namespace>-redeploy-<date>` archive beside the namespace, and forgets the once-only scripts of the
  Universal Resolvers it replaces, so they run again. Then it reruns phase 1 into the same namespace and
  fails unless exactly the set moved.
- It then revokes every role, address-set approval and HCA implementation approval a replaced contract
  still holds on the namespace, as the deployer. A v1 controller grant, or anything else the deployer
  cannot revoke, stops the run with what is left, for the v1 owner to revoke.
- A re-run resumes an interrupted redeploy. Any other run first repeats that revocation for the newest
  completed redeploy, since the run that replaced its contracts may have stopped before it finished.
  After a completed redeploy a re-run then finds nothing to replace.
- The phase 1 DAO calls are rebuilt with the new contracts: `setRegistrarResolver` names the new
  `ENSV2Resolver`. Build the proposal from that fresh file, never alongside an older one. The builder
  drops only identical calls, so an older file would leave two `setRegistrarResolver` calls.
- A new `UniversalResolverV2` is what phase 7's `upgrade-managed-urp` must name, so prepare that Safe
  transaction again.
- The replaced contracts stay on chain, unused.

### DNS top-level names and a new DNSTLDResolver

Phase 1 reserves each DNS top-level name on the root registry with the `DNSTLDResolver` of the time. A
reservation has no owner and so no roles, and nobody may set resolvers registry-wide, so a replaced
`DNSTLDResolver` does not reach these names by itself. Each name has to be registered, unregistered and
reserved again with the new resolver and its original expiry, by an account holding the root
`REGISTRAR` and `REGISTER_RESERVED` roles, and atomically, so no name is left unreserved between
transactions. On mainnet this was done once, on 2026-10-18, before phase 7 and while the deployer still
held those roles; the tooling for it has since been removed. A later replacement of `DNSTLDResolver`
needs the same move.

## Re-deploying onto an already-migrated network

"Re-deploying fresh" means deploying a brand-new v2 set onto a network whose v1 a previous deployment
already migrated. The earlier v2 set is archived (see [Deployment artifacts](#deployment-artifacts))
and left orphaned on-chain; every later phase re-seeds and re-wires v1 to the **new** addresses.

The phase order is unchanged, and **no phase may be skipped**. Phase 1 runs with its owner and
v1-owner writes deferred, and two extra steps come before they are replayed:

```bash
bun run migration -- phase deploy-v2 --network sepolia --owner <owner> \
  --defer-v1-owner-transactions \
  --deferred-v1-owner-transactions-file .dev/sepolia-live/phase1-owner.jsonl
bun run migration -- phase reclaim-v1-registrar-ownership --network sepolia \
  --private-key <prior deployment's deployer key>
bun run migration -- phase retire-previous-v2-roles --network sepolia \
  --namespaces sepolia-<date>-r<n>,<older namespaces> --private-key <their registries' admin key>
bun run migration -- phase execute-owner-txs --network sepolia --role v1Owner \
  --file .dev/sepolia-live/phase1-owner.jsonl
bun run migration -- phase execute-owner-txs --network sepolia --role owner \
  --file .dev/sepolia-live/phase1-owner.jsonl --private-key <owner key>
```

- **Reclaim.** The v1 `BaseRegistrar` is still owned by the prior deployment's `ETHRenewerV1`, and
  one deferred phase-1 transaction is an owner-gated `setResolver` the v1 owner must sign, so
  ownership has to come back before the v1-owner replay. Only the prior renewer's owner can sign it,
  which is the prior deployment's deployer: keep each run's deployer key for the next one.
- **Retire.** Each superseded deployment keeps its own registries, and its registrar, renewer and
  migration controllers keep their roles on them. An old migration controller still accepts a v1
  name, and moves it into a registry nothing resolves through any more. `retire-previous-v2-roles`
  revokes every root role those contracts hold on their own registries, and checks that none is
  left. List every superseded namespace that still holds roles. A namespace whose registries were
  administered by another account needs a separate run with that account's key. The command refuses
  the namespace being deployed to, and any namespace that shares its registries. It never reads a
  key from the environment.
- **Order.** The retire step comes after the reclaim. Before the reclaim, the old renewer is the only
  way v1 names renew, and it renews through its own registry.
- **Renewals.** v1 renewals stop at the reclaim and resume at phase 4. On a repeat deploy that is
  hours, not seconds: phases 1 to 3 and the first pre-migration run in between (4 h 37 min on
  2026-10-01).
- **What retire cannot reach.** A locked name's subnames can still be migrated into the old
  deployment's `WrapperRegistry` contracts, which hold no root roles to revoke.

[`fork full`](#fork-full) detects an already-migrated chain, reclaims the registrar and retires the
superseded deployment recorded in `deployments/<network>/` automatically.

| Phase | What changes on a repeat deploy |
| --- | --- |
| 1 | Archives the existing `deployments/<network>/` namespace and deploys a brand-new v2 set with new addresses; on Sepolia the mock USDC carries over unless its build has changed, in which case phase 1 deploys a new one (see [Deployment artifacts](#deployment-artifacts)). Ad-hoc records in `deployments/<network>-adhoc/` move to `<archive>-adhoc/` with the archive. Locked names whose resolver is one of the NameWrapper-aware v1 public resolvers listed in `script/deploy-constants.ts` are re-pointed at the v2 `PublicResolver` when they migrate. On Sepolia that list holds three resolvers. `--resume` is for continuing an *interrupted* deploy into the same namespace, **not** for a fresh redeploy. Needs the deferral, reclaim and retire steps above. |
| 2 | The new v2 registry is empty, so this seeds from scratch exactly like a first run — reservations from the prior deployment lived on the now-archived registry. Names the prior deployment's `Graveyard` reclaimed or received are left unreserved: the Graveyard set includes the archived namespace's. Use a fresh `--work-dir` so no stale `preMigration-checkpoint.json` is picked up. |
| 3 | **Must be run — not a no-op.** The v1 registration controllers stay frozen from the prior deployment, but *its* handoff contracts are still authorized. `TestnetV1PremigrationRegistrar` among them is a permissionless free registrar: leaving it enabled silently reopens `.eth` registration on v1, and the names it mints reserve into the **archived** v2 registry (they are also invisible to the Dune CSV export, so a later pre-migration will not pick them up). Follow with `verify-v1-registrars-disabled`. |
| 4 | Re-points v1 at the new set: authorizes the **newly-deployed** `ETHRenewerV1` and `Graveyard` (new addresses), then transfers v1 `BaseRegistrar` ownership to the new `ETHRenewerV1` (the ownership reclaimed above). The prior deployment's `Graveyard`/`ETHRenewerV1`/`TestnetV1PremigrationRegistrar` are removed by phase 3 in the same run, so run the phases in order rather than skipping ahead. |
| 5 | Same as phase 2 — re-seeds the new registry against a fresh post-freeze CSV and a fresh `--work-dir`. |
| 6 | `enable-v2-registrar` grants the new `ETHRegistrar` its roles on the new registry, and `enable-migration` grants the new migration controllers theirs. |
| 7 | On a reuse network (sepolia) the top **and** intermediate URPs are adopted by address and never redeployed — phase 1 deploys a fresh `UniversalResolverV2` implementation and `upgrade-managed-urp` re-points the reused intermediate URP at it, orphaning the prior implementation. Bootstrap networks deploy a fresh intermediate URP instead. |

## Live deployment (Sepolia)

End-to-end runbook for a fresh Sepolia deployment against the canonical (live) v1. **Rehearse first**
— [`fork full`](#fork-full), ideally against a [Tenderly live fork](#tenderly-virtual-testnets),
exercises this exact sequence.

### Signer keys

The top URP owner key is **not** needed — the top URP already fronts the intermediate URP, so the
cutover never touches it.

| Key | Role |
| --- | --- |
| `DEPLOYER_KEY` | Deployer EOA and `BatchRegistrar` owner; also the `owner` (registry root-role admin) unless `--owner` names another account. Must be freshly funded — phase 1 sends many transactions. |
| Owner key | Only with `--owner`: signs the deferred owner writes (`execute-owner-txs --role owner`), phase 6 and phase 8. |
| Prior deployer key | Repeat deploys only: signs the reclaim, and the retire step for the namespaces it administered. Older namespaces may need the key of the account that administered them. |
| `SEPOLIA_V1_OWNER_KEY` | v1 owner (`0x0f32b753afc8abad9ca6fe589f707755f4df2353`); signs the deferred phase-1 v1-owner txs, phase 3, and every phase-4 step. Phase 6 needs no v1-owner signature. |
| `UR_MANAGER_KEY` | Intermediate `ManagedUniversalResolverProxy` admin (`0x6d80F2172CFdEc5730fE683860C33d26fC42e6F1`, admin `0xffFffFFfFF52D316B7Bd028358089bc8066b8f80`); signs the phase-7 cutover. |

### Setup

```bash
cd contracts
bun run compile                                      # forge + hardhat → generated/artifacts

export SEPOLIA_RPC_URL=<reliable paid sepolia RPC>   # phase 1 sends many txs
export DEPLOYER_KEY=0x<fresh funded EOA>             # also owner (without --owner) / BatchRegistrar owner
export SEPOLIA_V1_OWNER_KEY=0x<key for 0x0f32…2353>
# HCA address variables are optional; Sepolia production defaults live in script/deploy-constants.ts.

mkdir -p .dev/sepolia-live
```

Also export a **current** Sepolia registration CSV for the pre-migration phases (Dune export — see
[premigration.md](./premigration.md)); the repo's `csv-data/ens-registrations-sepolia.csv` is a small
sample, not a real export.

> **Before phase 1.** The `ens-contracts` submodule must pin a DNSSEC oracle that knows the current
> root key, or DNS names fail to resolve. Use an archive RPC: phase 3 and its check read controller
> history from block 0, and `verify-roles` and the reconcile read back to phase 1. Unset stray `HCA_*`
> variables unless they are meant to override the Sepolia defaults. The Base Sepolia funding
> validator is not part of phase 1 and is redeployed by hand when the HCA signing domain changes.
>
> **Keys.** The CLI fills every variable that is unset or empty from `contracts/.env`, so unsetting
> one in the shell changes nothing: pass `--private-key` on every signing step instead. Without it,
> `execute-owner-txs --role owner` takes the first environment key that matches, phase 2 prefers a
> leftover `PREMIGRATION_PRIVATE_KEY` or `BATCH_REGISTRAR_OWNER_KEY` over `DEPLOYER_KEY`, and phase 7
> falls back to `DEPLOYER_KEY` when `UR_MANAGER_KEY` is unset.
>
> **Deployer and `.env` hygiene.** `DEPLOYER_KEY` should be a freshly funded EOA. If it happens to be
> the same address as the v1 owner, `phase deploy-v2` wires that address with the v1-owner key so it
> keeps a local signer. Keep `.env` values free of inline `#` comments — quote a value if it must
> contain a literal `#`.

### Run the phases

Run [phases 1–7](#phases) in order, each with its own `--work-dir`. Four things are particular to
this path:

- **Phase 1** defers the v1 owner's writes, and the owner's when `--owner` is given, with
  `--defer-v1-owner-transactions --deferred-v1-owner-transactions-file .dev/sepolia-live/phase1-v1owner.jsonl`,
  and replays them with `phase execute-owner-txs --role v1Owner` (and `--role owner --private-key <owner key>`).
- **Between phases 1 and 3**, optionally
  [seed the ENSv1 test fixture corpus](#ensv1-test-fixture-corpus) and pass its label CSV to phases 2
  and 5 alongside the real export.
- **Phases 3 and 4** run back-to-back, because the v1 owner is an EOA here — so on a first migration
  the renewal gap is seconds rather than however long a multisig takes. On a repeat deploy renewals
  already stopped at the reclaim.
- **Phase 7** skips `switch-urp-to-managed`: sepolia is a reuse network.
- **DNS top-level names** can be synced through `TemporaryDNSRegistrar` by anyone. Each sync gives
  the registrar's token owner every role on that name, and `verify-roles` expects those grants. To
  re-point a name that is already registered, the token owner may approve the registrar on the root
  registry (`setApprovalForAll`), as mainnet does; new names need no approval.

This runbook assumes a first migration. On a repeat deploy the order is unchanged but extra steps
apply — see
[Re-deploying onto an already-migrated network](#re-deploying-onto-an-already-migrated-network).

> **Mainnet differs.** The owner, top URP admin, and v1 owner are all the DAO timelock, so their
> writes reach the chain through one DAO proposal. Mainnet is also a **bootstrap** URP network, so
> phase 7 additionally runs `switch-urp-to-managed` first. See
> [Live deployment (mainnet)](#live-deployment-mainnet).

### After

The new `deployments/sepolia/` namespace (and any dated archive) is committed automatically —
`.gitignore` tracks real namespaces and ignores only the `-fork` / `-clean-` runtime sets (see
[deployments/README.md](../deployments/README.md)). Pre-migration (phases 2 and 5) is the heavy,
stateful part: it is checkpointed (`premigration resume`) and has its own flags — read
[premigration.md](./premigration.md) and confirm the CSV export before the live run.

> **Check the calldata before the Safe signs it.** `--calldata-only` output travels by hand into a
> Safe, where a wrong target or a transposed argument is invisible — one `0x…` looks like another, and
> once the threshold signs it executes. `phase verify-owner-tx --file <prepared.jsonl> --to <target>
> --data <calldata>` re-derives the comparison and fails unless the transaction matches one the tool
> produced, reporting the closest near-miss when it does not.

### Verify source code

Once live, submit the deployed contracts for source verification on Etherscan and Sourcify. This reads
the artifacts under `deployments/<network>/` — no recompile or redeploy is required:

```bash
cd contracts
export ETHERSCAN_API_KEY=<etherscan v2 api key>   # one key covers all chains; not needed for Sourcify
bun run verify:sepolia                            # → verify:mainnet for the mainnet set
```

A `clean-testnet` namespace also carries the ENSv1 stack it deployed under `deployments/v1/<namespace>`;
both sets are verified, and `--skip-v1` limits the run to v2. Pass the namespace as the network — the
chain is read from the artifacts, not from a network config:

```bash
bun run verify -- --network sepolia-clean-<timestamp>
```

Re-running is safe: contracts already verified on a backend are skipped. A contract behind a proxy
has three records: the proxy, the implementation, and a combined one that pairs the proxy's address
with the implementation's code. Sourcify skips the combined record, because that code is not what runs
at the address; the other two records verify the address and the implementation. `--etherscan-only`,
`--sourcify-only` and `--sourcify-server <url>` narrow or redirect the run, and `--contract <name>`
verifies only that record (repeat it to name more; a name no set holds stops the run). Any other flag
passes through to `rocketh-verify`. A failure is reported by name and exits non-zero only after the rest of
the set has been attempted, so one failure does not hide the others.

Etherscan answers only a few calls per second per API key, and its "already verified" lookups count
against the same budget, so requests are spaced 500 ms apart by default. Pass `--min-interval <ms>`
to change that. A submission Etherscan refuses (a rate limit, say) counts as a failure, so re-run
the command to retry the contracts it names.

## Live deployment (mainnet)

The DAO timelock owns every v1 contract and the top URP, and it is the v2 `owner`. It acts only
through an executed proposal, so every write it must make is prepared as calldata, merged into one
proposal, and proved on a fork before the vote. The deployer key (`DEPLOYER_KEY`) signs everything
else: phase 1, both pre-migration passes and phase 6. The managed URP is administered by the ENS DAO
Security Council Safe (`securityCouncil` in `rocketh/config.ts`), so the phase 7 upgrade is a Safe
transaction: prepare it with `phase upgrade-managed-urp --calldata-only`.

The phases run in this order:

1. **Phase 1** with `--defer-v1-owner-transactions --deferred-v1-owner-transactions-file
   <dir>/phase1-deferred.jsonl`. Every write addressed to the DAO is saved there instead of sent.
2. **Phase 2**, followed by `premigration reconcile --report-only`. v1 keeps registering names until
   the DAO executes the freeze, so every name registered after the export reads as missing; the
   report is for review, and any other discrepancy needs a look before the proposal goes up.
3. **Prepare the proposal.** Each owner-gated phase prints its calls with `--calldata-only`, and
   `--calldata-out <file>` also records them in the JSONL format the other owner-transaction
   commands read. Run phase 3, then phase 4 (grants before the registrar transfer), then the
   bootstrap URP switch:

   ```bash
   bun run migration -- phase disable-v1-registrars          --network mainnet --calldata-only --calldata-out <dir>/freeze.jsonl --skip-preconditions
   bun run migration -- phase activate-v1-handoff-controllers --network mainnet --calldata-only --calldata-out <dir>/handoff.jsonl
   bun run migration -- phase activate-v1-renewer            --network mainnet --calldata-only --calldata-out <dir>/handoff.jsonl
   bun run migration -- phase switch-urp-to-managed          --network mainnet --calldata-only --calldata-out <dir>/urp.jsonl
   bun run migration -- phase build-dao-proposal --network mainnet --out-dir <dir>/proposal \
     --file <dir>/phase1-deferred.jsonl <dir>/freeze.jsonl <dir>/handoff.jsonl <dir>/urp.jsonl
   ```

   `build-dao-proposal` keeps the files' order, drops repeated calls (a resumed phase 1 saves its
   writes again, and `activate-v1-renewer` re-prints the renewer grant), and decodes every call
   against the deployment artifact at its target. It refuses to write a proposal when any target is
   unknown or any calldata does not decode. It writes `calls.jsonl` (the ordered calls),
   `proposal.json` (the Governor `targets`, `values` and `calldatas`) and `proposal.md` (each call
   decoded, for review).

   The freeze skips its reconcile gate (`--skip-preconditions`): the gate bounds how stale a passing
   reconcile may be, but here the freeze executes when the DAO does, days after any reconcile run
   now. The post-freeze reconcile in phase 5 is the gate instead, and phase 6 must not run until it
   passes.

   Freezing v1 and handing the registrar to `ETHRenewerV1` land in the same execution, so renewals
   never stop. The URP switch changes no answer: the managed URP still serves the v1 resolver, and
   resolution moves to v2 only at the phase 7 upgrade.
4. **Prove it on a fork.** Fork mainnet with Anvil, snapshot resolution, and play the proposal as the
   timelock:

   ```bash
   bun run migration -- phase execute-owner-txs --network mainnet --rpc-url http://127.0.0.1:<port> \
     --file <dir>/proposal/calls.jsonl --impersonate-account 0xFe89cc7aBB2C4183683ab71653C4cdc9B02D44b7
   ```

   `--impersonate-account` refuses any RPC that is neither local nor a Tenderly virtual testnet.
   Then run, against the fork,
   `verify-v1-registrars-disabled --require-active-grants`, `verify-v1-renewer`,
   `verify-reverse-adapters`, `verify-urp` (expecting the top URP to front the managed URP and the
   managed URP to serve the top URP's previous implementation) and `verify-resolution`.
5. **Vote and execute.** Check each call entered into the proposal with `phase verify-owner-tx
   --file <dir>/proposal/calls.jsonl --to <target> --data <calldata>`. Between the proposal's
   execution and phase 6, no `.eth` name can be registered: v1 is frozen and v2 is not yet open.
6. **After execution**, run the same checks against mainnet, then phase 5 with a CSV exported after
   the freeze and `register-direct-names` for `on.eth` — its `premigration reconcile` must pass,
   since v1 no longer changes — then phase 6.
7. **Phase 8**, `hand-over-registry-admin`, signed by the deployer: the `eth` token goes to the ENS
   DAO name owner Safe, and every root role but the dangerous ones on both registries to the DAO.
   The handover also renounces every batch registrar and strips the deployer from the archived root.
8. **Phase 7** last: `upgrade-managed-urp`, executed by the Security Council Safe, switches
   resolution to v2 and ends the deployment. It waits on the Safe's signers, so it comes after the
   handover instead of holding it up; nothing before it depends on it.

### Switch the DNS registrar

The DNSRegistrarV2 deployment uses the current UserRegistryImpl and VerifiableFactory.
It uses the v1 registrar for previous signature times and parent records.
The script grants the two root roles if the deployer has the required admin roles.
Before the switch, the role audit expects both TemporaryDNSRegistrar and DNSRegistrarV2
to hold REGISTRAR and REGISTER_RESERVED on RootRegistry.
On mainnet, include the following calls in the DAO proposal.

1. Grant DNSRegistrarV2 the missing REGISTRAR and REGISTER_RESERVED roles on RootRegistry.
2. Use the token Safe to call RootRegistry.setApprovalForAll for DNSRegistrarV2 with true.
3. Use the same Safe to set the approval for TemporaryDNSRegistrar to false.
4. Revoke both root roles from TemporaryDNSRegistrar.

After these calls, run `phase verify-roles --stage post-dns-registrar-switch`.
This stage expects no root roles on TemporaryDNSRegistrar.

Check both grants and approvals before imports. A separate DAO call to setTLDOracle
enables future handovers. Imports work before that call.

## ENSv1 test fixture corpus

An optional corpus of ENSv1 names, registered so the migration phases run against realistic v1 state
instead of only the names that happen to exist. Each name is shaped into a specific pre-migration
state — wrapped or unwrapped, particular fuses burned, particular resolver and record history, reverse
claims, parent/child hierarchies — and most of the labels are then reserved on v2 by the ordinary
pre-migration phases.

It seeds and reserves; it does **not** migrate. Migrating a name is a manual action its owner takes
whenever they choose, so seeded names can be
[registered to a tester's wallet](#choosing-who-owns-the-seeded-names) for a person to migrate by
hand. This is test scaffolding: it is refused against live mainnet, and nothing in the canonical
phases depends on it.

### Input data

The corpus ships as `contracts/fixtures/migration-fixture.tgz` and expands to tens of megabytes of
scenario JSONL, so the archive is tracked and the working copy is not. `bun install` unpacks it to
`csv-data/migration-fixture/weighted-scenarios.jsonl` — one scenario per line, and the whole corpus:
the label list pre-migration reserves is derived from it, not shipped beside it.

`bun run fixtures:extract` unpacks it by hand, after replacing the archive or when a checkout skipped
lifecycle scripts; it re-extracts only when the archive is newer than what was unpacked. To repack a
changed corpus:

```bash
cd contracts/csv-data && tar czf ../fixtures/migration-fixture.tgz migration-fixture
```

### Choosing a cohort

The bundle carries far more scenarios than a run needs, weighted by how common each migration shape
is. Selection flags compose:

| Flag | Effect |
| --- | --- |
| `--fixture-scenarios live_now` | Only scenarios a public testnet can express. `fork_only` needs Anvil/Tenderly time and reorg control. |
| `--fixture-replicas-per-vector <n>` | Keep at most *n* copies of each distinct scenario. |
| `--fixture-tiers <list>` | Restrict to popularity tiers. Concentrates volume on common shapes at the cost of behavioural coverage. |
| `--fixture-ids <list>` | An explicit set, for reproducing one case. |
| `--fixture-limit <n>` | Cap the cohort at *n* names, applied after the filters above. |

Seeding refuses a selection whose scenarios it cannot establish, naming them: an expiry that needs a
controlled clock, a v2 state that needs the name already registered there, a lease below the v1
controller's minimum, or an address record no ENSIP-19 resolver will store — a value for an EVM coin
type that is neither empty nor 20 bytes, which the v1 `PublicResolver` reverts on. `fixture verify`
applies the same check offline, so a cohort can be tested before a run starts. Every `live_now`
scenario passes it, and a unit test holds the bundled corpus to that.

> **Reverse records are shared.** A reverse node derives from the account that claims it, so
> scenarios claiming from one account all write the same node and only the last survives. Which
> claims collide depends on the layout: an alias is normally its own account, but a
> [nominated wallet](#choosing-who-owns-the-seeded-names) makes the three owner aliases one, so claims
> that were distinct start overwriting each other. `verify` and seeding both report the overlap per
> account. Nothing else the corpus shapes or checks depends on it, and no migration route reads a
> reverse record.

`--fixture-scenarios live_now --fixture-replicas-per-vector 4` is the recommended default: every
scenario the public network can express, several times over, without the long tail of replicas that
adds registration cost but no new behaviour. It filters on whether a scenario can run on a public
network at all — a separate axis from the v2 state a scenario declares, which is what decides
[whether its label gets reserved](#reserving-the-fixture-labels-on-v2). Neither filters the other, so
a `live_now` cohort still contains names meant to stay unreserved.

Always dry-run the selection first. `verify` sends nothing — it parses the corpus, checks the replica
contract, and plans every scenario's calls, so an unsupported action or an unresolvable reference
surfaces before anything touches a chain. It still derives the actor addresses the plan refers to, so
it needs the actor mnemonic and a network RPC variable set, and the same
[`--fixture-owner-key`](#choosing-who-owns-the-seeded-names) seeding will get — otherwise it previews
the default layout rather than the run you are about to make.

```bash
export MIGRATION_FIXTURE_ACTOR_MNEMONIC="<dedicated fixture mnemonic>"

bun run migration -- fixture verify --network sepolia \
  --fixture-root csv-data/migration-fixture --work-dir .dev/fixture \
  --fixture-scenarios live_now --fixture-replicas-per-vector 4
```

Planning is not a state check. It confirms every call can be *built*; whether the resulting state is
reachable on-chain is what [`verify-v1`](#checking-the-shaped-state) answers, after seeding.

### Seeding

Requires `bun run compile` first, a funded operator key, and a dedicated actor mnemonic
(`MIGRATION_FIXTURE_ACTOR_MNEMONIC`) — never a mnemonic used for anything else. Fixture names are
distributed across five named actors, which need funding because a large share of the state shaping
must be signed by the holder rather than batched. They hold the names because shaping demands it, not
because they are meant to keep them: [nominate an owner
wallet](#choosing-who-owns-the-seeded-names) and the names are registered to that instead.

```bash
export MIGRATION_FIXTURE_ACTOR_MNEMONIC="<dedicated fixture mnemonic>"

bun run migration -- fixture fund-actors --network sepolia \
  --fixture-root csv-data/migration-fixture --work-dir .dev/fixture

bun run migration -- fixture seed-v1 --network sepolia \
  --fixture-root csv-data/migration-fixture --work-dir .dev/fixture \
  --fixture-scenarios live_now --fixture-replicas-per-vector 4
```

`seed-v1` deploys a batching helper and the corpus's counterparty contracts, registers each name
through the official v1 commit/reveal controller at the duration its scenario asks for, shapes the v1
state, and writes `<work-dir>/fixture-premigration.csv`. It replays each scenario's registration
state, then the setup steps modelling the history in between, then closes on the target state — so a
name whose history clears records it is still expected to hold ends up holding them.

It also writes **`deployments/<namespace>/fixtures.md`**, the record of which name stands for which
scenario: every seeded name with the scenario's own one-line description, the form and fuses it was
shaped into, its migration route, whether it is expected to succeed or revert, and whether
pre-migration reserves it on v2 — sectioned by scenario layer. Without it a seeded testnet is a list
of names nobody can read. It is written beside the deployment's artifacts because it describes names
seeded against that deployment, and only when a run seeded something, so a deployment with no corpus
carries no such file. `fixture docs` rewrites it from `fixture-run.json` and the corpus, which needs
no RPC or key:

```bash
bun run migration -- fixture docs --network sepolia --work-dir .dev/fixture
```

A contract refusing one name's setup call does not stop the others. That name is set aside
part-shaped, with the call and the contract's reason recorded in `fixture-run.json`, and seeding
carries on with the rest. The run still writes `fixture-premigration.csv`, reserving a set-aside
name by its declared v2 state like any other, because it remains a registered v1 name. It then exits
non-zero listing every set-aside name, and `verify-v1` reports them. Anything that is not a contract's
refusal, such as a dropped connection, still stops the run where it is.

It is resumable, so re-run the same command after an interruption — a dropped connection, a
transaction that ran out of gas, a killed process. A name whose setup finished is skipped. A name
whose registration landed but whose setup did not carries on from the first call that had not landed:
`fixture-run.json` counts each name's landed calls after every transaction, and replanning yields the
same calls in the same order. One registered to anyone but a fixture actor, the batcher or a corpus
counterparty contract aborts the run rather than shaping state against a name we do not control.

Two kinds of part-shaped name still abort, naming the name: one a contract refused (set aside, with
the refusal), whose state its plan no longer expects, and one recorded by a run from before the count
was kept, which cannot say where it stopped. Keep the work directory when that happens: it records
the batcher that holds the name, and a fresh one deploys another and cannot reach it. Drop the name
from the selection, or reseed against a fresh chain.

> **Recompile first.** The counterparty contracts are deployed from the gitignored
> `generated/artifacts/`. A tree compiled before they last changed fails at the first deployment with
> viem's `AbiEncodingLengthMismatchError` — a stale ABI, not a fault in the corpus or the chain.

> **Ordering.** Seeding sits **after [phase 1](#phase-1-deploy-v2-contracts) and before
> [phase 3](#phase-3-disable-v1-registrars)**: much of the corpus approves `MigrationHelper` while
> shaping its v1 state, and that is a v2 contract phase 1 deploys, while phase 3 freezes the v1
> registration seeding needs.

### Checking the shaped state

`verify-v1` reads the seeded state back and compares it against each scenario:

```bash
bun run migration -- fixture verify-v1 --network sepolia \
  --fixture-root csv-data/migration-fixture --work-dir .dev/fixture
```

For every seeded name it checks the registry owner, resolver and TTL, the `BaseRegistrar` token owner
(the parent's, for a child name), the `NameWrapper` owner, the burned fuses, and every record the
scenario declares. Reads are batched through multicall, so a large cohort costs a few round trips.
`NameWrapper` burns `PARENT_CANNOT_CONTROL | IS_DOT_ETH` itself on every wrapped `.eth` 2LD; the
corpus does not restate those, and the check allows for them.

It exits non-zero listing every mismatch, and writes the full set to
`<work-dir>/fixture-v1-verification.json`. Run it before pre-migration, while a name whose state did
not take can still be reshaped.

It takes no owner option of its own. Each actor alias is resolved against the addresses the seeding
run recorded in `<work-dir>/fixture-run.json`, so a cohort registered to a [nominated
wallet](#choosing-who-owns-the-seeded-names) is checked against that wallet.

> **Some fuses cannot be set on some names.** `verify-v1` compares fuses exactly, so a scenario that
> asks for a fuse the chain does not allow fails the check. `fixture verify` does not warn you,
> because it only checks that the calls can be built. The fuse to watch is `CAN_EXTEND_EXPIRY` on a
> `.eth` 2LD: wrapping a 2LD always burns `PARENT_CANNOT_CONTROL`, and after that
> `CAN_EXTEND_EXPIRY` can never be set. The bundled corpus sets it only on subnames, so it is not
> affected. When you run `verify-v1` yourself a mismatch is only a report, but
> [in a rehearsal it stops the run](#in-a-rehearsal).

### Choosing who owns the seeded names

By default the corpus is owned by the five actor accounts the mnemonic derives, which is fine when
nobody but the tooling needs to touch it. To put it in a tester's hands, nominate that wallet with
`--fixture-owner-key` and seeding shapes every name into it instead.

It is a **key**, not an address, and that is the whole trick. Shaping a name means signing as its
owner — reverse claims, operator approvals, unwraps, records written after the name leaves the
batcher — so an owner we can sign for can be the tester from the moment the batcher lets go. Nothing
is handed over afterwards, so nothing can refuse to be: names carrying `CANNOT_TRANSFER`, which no
transfer could ever have moved, are the tester's on the same terms as the rest, and a subname comes
with the name above it, so it can actually be migrated.

Pass it to `fixture verify`, `fund-actors` and `seed-v1` alike — it decides which accounts the owner
aliases resolve to, so it is what the dry run previews, what funding tops up, and what registration
registers to. `fork full` and `clean-testnet` take it too. Export `MIGRATION_FIXTURE_OWNER_KEY` to
avoid repeating it. Nothing after registration takes it: `verify-v1` resolves each alias against the
addresses the seeding run recorded, and no command can change who owns a name once it is seeded.

```bash
bun run migration -- fixture seed-v1 --network sepolia \
  --fixture-root csv-data/migration-fixture --work-dir .dev/fixture \
  --fixture-scenarios live_now --fixture-replicas-per-vector 4 \
  --fixture-owner-key 0x<tester key>
```

The key covers `owner_a`, `owner_b` and `owner_c` — every alias the corpus ever names as an owner.
`operator` and `attacker` stay on the mnemonic, because each is only meaningful as an address the
owner is *not*, and a key that is one of them is refused: a tenth of the corpus migrates as the
operator or the attacker to prove that caller is turned away, and giving the owner their key would
make those calls authorised while verification, reading the same accounts, still passed.

The operator key (`--fixture-private-key`) is separate and still needed — it pays for the batcher and
the registrations. Only ownership moves to the nominated wallet, and every name still reaches it
through the batcher, which does the commit/reveal in bulk and passes the name on while its state is
being shaped, before any fuse that would refuse a transfer is burned.

> **What one wallet costs.** Collapsing the three owner aliases onto one account means the scenarios
> that turn on owners differing no longer do: `transfer_registrant` steps become self-transfers, an
> `alternate_owner` becomes the owner itself, and a third of the helper batches stop spanning more
> than one owner, so `MigrationHelper`'s per-owner grouping goes unexercised. Nothing fails; the
> coverage is simply narrower. Seed without the flag when the point is to exercise the migration
> paths rather than to hand someone a wallet.

> **Operator approvals belong to an account, not a name.** Some scenarios expect migration to revert
> because the holder never approved `MigrationHelper`; many more grant it `setApprovalForAll` while
> shaping their own state. That approval covers every name the granting account holds on the same
> token and is never revoked, so seeding both groups together leaves the first approved and its guard
> unexercised. This is a property of the corpus rather than of one wallet — every scenario relying on
> the guard shares its owner alias with one that grants, so a whole-corpus run loses it with or
> without `--fixture-owner-key`. Seed those scenarios in a cohort of their own when the guard is the
> point; nothing else detects it, since `verify-v1` reads names, not approvals.

> **Fund the wallet that signs.** On a live chain `fund-actors` is the only thing that puts gas where
> seeding needs it, and it needs the owner key to know where that is. Give the key to `seed-v1` alone
> and funding tops up three mnemonic accounts that will never sign anything while the wallet doing the
> work starts empty — seeding then runs out of gas part-way through a name it has already registered,
> leaving it part-shaped, which the resume guard refuses to replay. The wallet is funded to three
> times `--floor` for the same reason: one account is now doing three actors' work. Nominating the
> operator key itself is allowed, but then there is nowhere to fund it from — `fund-actors` reports
> the shortfall and stops rather than sending an account its own money, so top that one up from
> outside the run.

### Reserving the fixture labels on v2

**Seeding registers the whole cohort on v1; pre-migration reserves only part of it.** Every scenario
declares the v2 state it expects to meet at migration time, and only those expecting `RESERVED` belong
in pre-migration. `seed-v1` applies that split when it writes `fixture-premigration.csv`, so the file
is already the correct subset — there is no flag, and no filtering to do downstream:

| Declared v2 state | Whole corpus | Of a `live_now` cohort | In `fixture-premigration.csv` |
| --- | --- | --- | --- |
| `present` — reserved on v2, the ordinary migration case | ~86% | ~94% | yes |
| `missing` — must still be available, never pre-migrated | ~6% | ~6% | no |
| `already_registered` — already fully owned on v2 | ~6% | — | no |
| `expired` — available or past its v2 expiry | ~2% | — | no |

Reserving one of the last three would destroy the precondition its scenario exists to test. Every
`already_registered` and `expired` scenario is `fork_only`, so a `live_now` cohort meets only the
first two — but it does meet `missing`.

The emitted CSV records each row's declared state in its `reservationState` column, so the file also
serves as the record of which fixture names pre-migration was expected to touch. It leads with a
`labelName` column, which is the column [`premigration`](./premigration.md#csv-input) locates by name,
so it is fed to the ordinary phases with no transformation (the remaining columns are diagnostic):

```bash
bun run migration -- premigration run --network sepolia \
  --csv-file .dev/fixture/fixture-premigration.csv \
  --work-dir .dev/sepolia-live/premig-fixture
```

Run it in addition to the real registration export, at [phase 2](#phase-2-initial-pre-migration) and
again at [phase 5](#phase-5-final-pre-migration-sync), with its own `--work-dir` so the two runs keep
separate checkpoints.

The names left out are still live v1 names. `premigration reconcile` checks every registration on the
chain, so it would count them as missing and keep the phase 3 gate shut. Pass the fixture work
directory with `--fixture-work-dir` (repeat the flag for each seeded cohort, when a chain carries more
than one) and reconcile lists them under "kept unreserved by the fixture
corpus" instead. It reads which names were seeded from `fixture-run.json`, and what each one needs
from the corpus that run used. If a name that must stay absent is reserved on v2, reconcile reports it
as unexpected, because the case its scenario tests is gone:

```bash
bun run migration -- premigration reconcile --network sepolia \
  --work-dir .dev/premig-1 --csv-file <registrations.csv> \
  --fixture-work-dir .dev/fixture
```

### In a rehearsal

`fork full` and `clean-testnet` run the whole corpus stage themselves when given `--fixture-root`,
placing each part where the ordering above requires: seeding and the state check after phase 1, and
the reservable fixture labels folded into the pre-migration CSV so phases 2 and 5 reserve them.

```bash
bun run migration -- fork full --network sepolia \
  --csv-file ./csv-data/ens-registrations-sepolia.csv \
  --work-dir .dev/forkfull --fixture-root ./csv-data/migration-fixture \
  --fixture-scenarios live_now --fixture-replicas-per-vector 1 --fixture-limit 40
```

Every fixture flag is spelled as it is standalone, `--fixture-` prefix and all, so a cohort is
selected the same way either way and none of them can be mistaken for the rehearsal's own
`--initial-limit`, `--finish-limit` or signer options. Keep a rehearsal cohort small: every name is a
real commit/reveal registration plus its state-shaping calls, so the whole corpus costs far more
wall-clock than the rest of the rehearsal put together.

A rehearsal prepends the fixture labels to its own transformed CSV rather than running pre-migration
a second time, reserving the same set. `fixture-premigration.csv` is still written under
`<work-dir>/fixture/` for inspection, and because both phases read the one CSV, a
`--resume-from-phase 2` run keeps the labels the earlier run prepended instead of reseeding.

Against a state-controlled RPC — a local fork or a Tenderly virtual testnet — the operator key and
actor mnemonic are generated per run, funded directly, and written under `<work-dir>/fixture/` so a
resumed run addresses the same accounts. No funded keys are needed, and generating them avoids the
EIP-7702 delegations the well-known test accounts carry on live chains, which would otherwise make
ERC-1155 receipt fail. Without state controls, pass `--fixture-private-key` and
`--fixture-actor-mnemonic`.

> **The state check is fatal here.** Standalone, `verify-v1` reports mismatches and exits non-zero,
> leaving you to decide. In a rehearsal it runs inside the seed stage, so one mismatch takes the whole
> run down before phase 2.

## Rehearsals

### `fork full`

```bash
bun run migration -- fork full --network sepolia --csv-file ./csv-data/ens-registrations-sepolia.csv \
  [--work-dir <dir>] [--save-deployments] [--snapshot-file <path>] \
  [--require-full-coverage] [--resolution-names <comma-separated>]
```

Spawns a local Anvil fork of the network RPC (default port 8547 sepolia / 8548 mainnet) on the Osaka
hardfork, which gasless DNS names need to verify their P-256 DNSSEC signatures, impersonates
the deployer, owner, v1 owner, URP admins, and BatchRegistrar owner, and runs phases 1–8 in order with
smoke checks interleaved (phase 8 only when the owner is not the deployer):

- v1 registration succeeds before phase 3 and is rejected after;
- `ETHRenewerV1` owns the v1 `BaseRegistrar` after phase 4, and a real renewal there extends the v1
  registration, the v2 reservation, and a wrapped name's `NameWrapper` expiry together;
- migrating a pre-migrated name is rejected before phase 6 opens migration, and succeeds after it,
  unwrapped and wrapped, via `UnlockedMigrationController`;
- the v2 registrar rejects registrations before phase 6's grant, rejects pre-migrated reserved names
  after it, and accepts a fresh name after enablement;
- just before the handover, the network's listed names are registered directly to their owners
  (mainnet: `on.eth` to the name owner) and checked with `verify-direct-names`;
- the phase 8 handover leaves the deployer no v2 role, gives the owner every root role but the
  dangerous ones on both registries and the name owner the `eth` token with its roles, audited
  with `verify-roles`.

Pre-migration is signed off after phases 2 and 5 exactly as a live run is: the rehearsal builds an
index, runs `premigration reconcile`, and phase 3 refuses to freeze v1 without the pass it records.
A rehearsal seeds only the rows it is given, usually a slice of a chain holding far more names, so its
index covers those rows rather than every registration. Each name's expiry is still read from the
chain, the forward pass proves every one of them is reserved with the right expiry, and the reverse
pass still catches anything else written to the registry. The coverage summary states how many names
that was. The gate accepts a pass taken on a simulated node only when the freeze acts on that same
node, so a rehearsal's pass can never unlock a live freeze.

Every run starts its `<network>-fork` namespace empty, since the previous run's addresses exist only
on a fork that is gone. The fork waits out a rate-limited upstream rather than failing the read, and a
pre-migration pass that leaves names failed is retried twice from its checkpoint, as `--continue`
would, before the failure counts. Pre-migration runs with the gas price limit a live run on the
same chain would have, so a mainnet rehearsal exercises the pause, the resume and the fee cap.
Meanwhile the rehearsal mines an empty block every second: the fork otherwise mines only when a
transaction arrives, so a paused run would never see the price fall.

When the target chain has already completed the v1 hand-off, `fork full` detects this from the v1
registrar-controller state — the run calls it **post-migration mode** — and skips the smoke checks
that require live v1 registration, while still running the deploy, pre-migration, renewer
authorization, the pre-enablement rejection, and the URP cutover. A pristine chain runs all of them;
it is detected automatically.

**Live Sepolia is already migrated, so every Sepolia rehearsal runs reduced.** This is expected, not a
misconfiguration, and no flag or CSV changes it — the fork inherits a chain on which no v1
registration controller is authorized, so nothing can mint a v1 name to test against. To exercise the
full set you need a chain whose v1 is still live: `fork full --network mainnet` (mainnet has not
migrated), or [`clean-testnet`](#clean-testnet), which deploys a fresh v1 stack you own.

> **Know what a run actually covered.** Post-migration mode drops the live v1 registrations, the
> phase 3 freeze rejection, the pre-migration `RESERVED` assertions, and the only v1 → v2 migration
> smoke in the script. On a network with no mintable payment token — mainnet, which whitelists real
> USDC/DAI — every paid-registration smoke is skipped too, so the entire `ETHRegistrar` commit/reveal,
> pricing, and ERC-20 payment path goes unexercised. A repeat mainnet run hits both at once and can
> perform **zero** registrations, **zero** migrations, and **zero** rejection assertions while still
> reporting success.
>
> On a fork with state controls the paid smokes are recovered rather than skipped: the rehearsal
> writes a real USDC balance for the smoke account directly (`tenderly_setErc20Balance`, or by
> locating the token's balances storage slot on Anvil) and runs the same registration and renewal
> checks against the real token. Only when that is not possible are they dropped.
>
> Every run therefore ends with a **coverage summary**: what stopped the rehearsal covering
> everything, the checks that cost, what still ran, and the command that would exercise the rest.
> `--require-full-coverage` turns a reduced run into a failure instead — post-migration mode fails
> before the rehearsal starts, and a fork that could not fund a payment token fails at the end.
>
> Detection reads *every* known v1 registration controller rather than the bundled
> `ETHRegistrarController` alone: reading one address would report a pristine chain as
> already-migrated if ENS ever rotated that controller, which would silently drop most of the
> rehearsal's assertions.

The rehearsal deploys into a `<network>-fork` namespace (gitignored, re-created each
run) rather than the live one, so it never tries to adopt the real chain's proxies —
pass `--deployment-network` to override. The managed URP's admin is read from chain
and impersonated, so `--ur-manager` is only needed when running without state
controls.

Options:

- `--direct` skips Anvil and targets `--rpc-url` directly (see
  [Tenderly virtual testnets](#tenderly-virtual-testnets)). It requires explicit `--deployer` and
  `--ur-manager` addresses, plus `--owner` on sepolia; the Hardhat `migration fork-full` task derives
  them from the keystore instead.
- `--resume-from-phase 2` (requires `--work-dir`) skips phase 1 and reloads saved deployments.
- `--snapshot-file` records a pre-rehearsal `evm_snapshot` id, which the Hardhat `migration revert`
  task can restore.

### `clean-testnet`

`clean-testnet` stands up a **complete, throwaway v1 → v2 migration on public Sepolia using a fresh v1
stack you fully own** — for integration testing or demos where you want a real, on-chain v1 + v2
migrated set without depending on, or risking, the canonical ENS deployment.

```bash
bun run migration -- clean-testnet --network sepolia --rpc-url <url> --deployer <address>
```

Sepolia only. It runs **phase 0** — a fresh v1 stack deployed into `deployments/v1/<namespace>` — then
phases 1–7 directly against the RPC, always including `TestnetV1PremigrationRegistrar`. The v2
namespace defaults to `sepolia-clean-<timestamp>`; the command refuses to reuse the canonical
`sepolia` namespace or any namespace that already contains deployment files. Without `--csv-file`,
only the generated smoke labels are seeded. Against an RPC without state controls (anything other than
a local node or a Tenderly virtual testnet) a configured deployer key is required — prefer the Hardhat
`migration clean-testnet` task, which signs with the configured Hardhat account.

Every persisted deploy writes `deployments/<namespace>/addresses.md` beside its artifacts — the same
table as [`docs/addresses/<network>.md`](./addresses), which only tracks a network's canonical
deployment. A `clean-testnet` namespace also gets a second section listing the ENSv1 contracts it
deployed, since the v1 stack lives in `deployments/v1/<namespace>`.

Both tables give one address per contract: the latest deployed one, taken from the namespace and from
`deployments/<namespace>-adhoc`, where `bun run deploy:contract` records the contracts it deploys one at
a time. Archived records are left out. The latest deployment is not necessarily in use: some contracts
take a DAO vote, or an upgrade of the contracts that use them, first.

A changelog below the table lists every address of each contract that was deployed more than once or
deployed ad hoc, newest first, including the archived ones. Each row gives the UTC time its block was
mined, read from the chain. Archives of replaced records are named `<namespace>-<kind>-<YYYYMMDD>`, with
`-r<N>` added when the name is taken, where the kind is `redeploy` or `root`; `deploy:contract` and the
redeploy phases write them.

To drop a deployment that will not be used, archive its record by hand:

1. Create `deployments/<namespace>-redeploy-<YYYYMMDD>` (for example `mainnet-adhoc-redeploy-20261109`).
2. Move the record `<Name>.json` into it, copy `.chain` from `<namespace>`, and copy
   `build-info/<buildInfoId>.json`, so the archived contract can still be verified.
3. Run `bun run docs:addresses --network <network>`. The table then shows the previous record of the
   contract, and the changelog keeps the dropped address.

After each deploy to a public chain recorded in the canonical tree, `deploy:contract` rewrites both
tables of a network with a published page (mainnet, sepolia). If the RPC refuses the reads of block
times, the deploy still succeeds and prints the command that rewrites them. `deploy:contract` refuses to
record into such a network's namespaces through a local node, a virtual testnet or a development node such
as a fork; pass `--deployments-dir` or another `--deployment-network` to rehearse. To rewrite the tables by
hand, run `bun run docs:addresses --network <network>` with `--rpc-url`, or with `<NETWORK>_RPC_URL` set.

Beside it, `deployments/<namespace>/roles.md` records who controls the deployment, on any network.
`phase verify-roles` writes it each time it runs, from the same reads it audits, so the file always
matches an audited state. It lists every role held on each contract, each contract's `owner()` and
ERC-1967 proxy admin, whether each registry is emancipated, and the audit's result for the stage it
checked. Everything is read from the chain, not from what the deploy meant to grant, and every account
and contract is named as well as given its address. Accounts take the role the deploy config gives them
(deployer, owner, security council, v1 owner), plus a people-facing name where one is known, such as
the ENS DAO timelock on mainnet. The roles each name's owner holds on its own `.eth` name are left out,
and so is a grant on an entry that has since expired or been registered again, since it no longer
carries authority. The file is written before the verdict, so a failed audit still leaves the state it
found. Run `verify-roles` after each step that changes roles, including one the DAO or a Safe executes
from prepared calldata.

> **"Fresh v1" does not mean a fresh chain.** Only the ENS stack is deployed from scratch; the run
> still reads Sepolia contracts it does not deploy. `deploy/01_StandardRentPriceOracle.ts` reads
> `symbol()` and `decimals()` off the real Sepolia USDC, so on an empty local node that call returns
> `0x` and phase 1 dies in `decodeAbiParameters` with `AbiDecodingZeroDataError`. Point the command at
> real Sepolia, a Tenderly virtual testnet, or a **local Anvil forking Sepolia** — never a bare
> `anvil --chain-id 11155111`.

### Tenderly virtual testnets

Every command that impersonates signers also works against a **Tenderly Virtual TestNet** — an RPC
whose host is `virtual.<...>.rpc.tenderly.co`. The CLI **auto-detects** these (there is no `--tenderly`
flag) and uses Tenderly's state-control methods (`tenderly_setBalance`, `tenderly_impersonateAccount`,
time-travel) to fund and impersonate every account, so **no signer keys are needed**.

The main use is a **full dress rehearsal of a live network against a Tenderly live fork**: create a
Virtual TestNet that forks live Sepolia or mainnet (so the real v1 ENS state is present) and run the
whole migration against it in one command:

```bash
bun run migration -- fork full --direct --network sepolia \
  --rpc-url https://virtual.<...>.rpc.tenderly.co/<id> \
  --csv-file <fresh-sepolia.csv> \
  --deployer <address> --ur-manager <address> --owner <address>   # --owner required on sepolia
```

Mainnet works the same way (`--network mainnet`; it is a bootstrap URP network). Individual
[`phase`](#cli-commands) commands can likewise target a Tenderly RPC using their
`--impersonate-account` / `--impersonate-owner` / `--impersonate-v1-owner` flags instead of keys.

> `clean-testnet` also runs against a Tenderly virtual testnet, but it deploys a **fresh** v1 stack
> (phase 0) rather than migrating the forked live v1 — use `fork full --direct` to rehearse the real
> v1 → v2 migration of live Sepolia or mainnet.

## Reference

### Entry points

- **Operator CLI** — [`script/migrate.ts`](../script/migrate.ts), run as
  `bun run migration -- <command>` from `contracts/`. Each phase is an individual subcommand;
  `fork full` and `clean-testnet` run all phases end-to-end as rehearsals. The CLI auto-loads
  `contracts/.env` (already-set environment variables win).
- **Hardhat plugin** — [`plugins/migration/index.ts`](../plugins/migration/index.ts), registering
  `migration <task>` tasks that wrap the same phase functions but derive signers from the configured
  Hardhat network/keystore: `bunx hardhat --network <net> migration <task>`.
- **Phased deploy scripts** — the scripts under [`deploy/`](../deploy/) carry migration tags
  (`migration:phase1:deploy-v2`, `migration:phase5:switch-urp-to-managed`,
  `migration:phase6:upgrade-managed-urp`, `migration:post-cutover:direct-urp-to-v2`) so each on-chain
  change is bound to a deploy step. The tags are stable identifiers; the numbers in them are not the
  phase numbers above.

### Common options

Most commands share these option groups. Run `bun run migration -- <command> --help` for the
authoritative per-command list.

- **Network** (every on-chain command): `--network sepolia|mainnet` (required),
  `--rpc-url <url>` (falls back to `SEPOLIA_RPC_URL` / `MAINNET_RPC_URL`), `--chain-id <id>`.
- **Deployments**: `--deployments-dir <path>`, `--deployment-network <name>` (v2 addresses);
  `--v1-deployments-dir <path>`, `--v1-deployment-network <name>` (v1 addresses). Contract addresses
  default to the deployment JSON under these dirs; explicit address flags (e.g. `--registry`,
  `--batch-registrar`) override.
- **Owner-gated writes** (v1-owner and URP-admin phases): `--private-key <key>`, `--impersonate-owner`
  or `--impersonate-account <address>` (fork/Tenderly), `--calldata-only` (print the transaction
  target and calldata for multisig execution instead of broadcasting), and `--calldata-out <file>`
  (with `--calldata-only`, also append each prepared call to a JSONL file).

Two commands are **not** on-chain and intentionally omit the network options:

- **`premigration status`** reads the local checkpoint file only — its sole option is `--work-dir`.
  Passing `--network` / `--rpc-url` errors with `unknown option`.
- **`fetch-data`** queries TheGraph, not a chain — it has its own `--network` (default `mainnet`) and
  no `--rpc-url`.

### Deployment artifacts

Phase 1 reads and writes rocketh deployment artifacts under
[`deployments/`](../deployments/README.md), grouped into per-deployment **namespace** directories
selected with `--deployments-dir` / `--deployment-network` (v1 references via `--v1-deployments-dir` /
`--v1-deployment-network`).

`phase deploy-v2` **deploys fresh by default** — it archives the current namespace to
`deployments/<env>-<YYYYMMDD>-r<N>` and deploys into a clean one. Since phase 1 sends many
transactions and can be interrupted, re-run with `--resume` to continue into the existing namespace
instead (rocketh is idempotent, sending only the not-yet-deployed contracts). See
[`deployments/README.md`](../deployments/README.md) for the namespace layout, archiving, git-tracking,
and idempotency rules.

Sepolia's mock USDC survives the archive, because external consumers pin that faucet token's
address. When the namespace has no `MockUSDC` record, its record is copied from the newest dated
archive that holds one. The deploy step keeps the record only while its executable code and
constructor arguments match the current build and the address still has code on chain. Only the
compiler's metadata trailer is ignored, so a metadata-only change keeps the token. The mock is
supply-capped and its per-call mint limit bounds each faucet mint, so a record from an older
unrestricted build does not match and the current mock is deployed once at a new address. Every other
contract in the archived namespace is left behind.

### CLI commands

| Command | Purpose |
| --- | --- |
| `fetch-data` | Export ENS registrations from the TheGraph subgraph (mainnet or sepolia) into a pre-migration CSV |
| `premigration run` | Start pre-migration reservations from a fresh checkpoint (phases 2/5) |
| `premigration resume` | Resume pre-migration from the checkpoint |
| `premigration status` | Print the current pre-migration checkpoint JSON (local; `--work-dir` only) |
| `premigration verify` | Verify eligible CSV names were reserved or registered on v2 (CSV-scoped; superseded as the phase 2/5 gate by `reconcile`) |
| `premigration build-index` | Build an independent labelhash-keyed index of v1 names, from the subgraph or from v1 `BaseRegistrar` logs (`--source subgraph\|rpc`; `--resume` continues a partial build) |
| `premigration changed-names` | List the v1 names registered or renewed in a block range as a pre-migration CSV, for a sync that checks only changed names (`--from-block` or `--since`; `--to-block` defaults to `finalized`; `--label-csv` labels names no controller event labels). See [premigration.md](./premigration.md#syncing-only-changed-names) |
| `premigration index-status` | Print the local v1 name index metadata (local; `--work-dir` only) |
| `premigration reconcile` | Reconcile the v1 name index against v2 in both directions — the phase 2/5 sign-off (`--check-fuses` also counts names `CANNOT_TRANSFER` makes unclaimable; needs `--csv-file` for the labels). Reads each registrant from v1, so it takes `--v1-base-registrar` and `--graveyards` like `run` |
| `fixture verify` | Offline: validate a fixture selection and plan every scenario's calls |
| `fixture fund-actors` | Top up the accounts seeding will sign from, to `--floor` (default 0.5 ETH) per alias |
| `fixture deploy-fixtures` | Deploy the fixture batcher and the corpus counterparty contracts |
| `fixture seed-v1` | Register the corpus, shape each name's v1 state, and emit the labels pre-migration reserves |
| `fixture verify-v1` | Read the shaped v1 state back and check it against each scenario |
| `fixture docs` | Offline: rewrite `deployments/<namespace>/fixtures.md` for an already-seeded run |
| `phase deploy-v2` | Phase 1: deploy the v2 contracts, reverse adapters and HCA stack, with the registrar grant deferred |
| `phase reclaim-v1-registrar-ownership` | Re-migration only: reclaim v1 `BaseRegistrar` ownership from a prior `ETHRenewerV1` |
| `phase retire-previous-v2-roles` | Re-migration only: revoke the root roles superseded deployments' contracts hold on their own registries |
| `phase disable-v1-registrars` | Phase 3: revoke every v1 authorization the active deployment did not grant |
| `phase set-v1-reverse-default-resolver` | Point the v1 `ReverseRegistrar` default resolver at the v1 `PublicResolver` (v1-owner write) |
| `phase verify-v1-registrars-disabled` | Verify no v1 authorization outside the active deployment is enabled (`--require-active-grants` also asserts the active deployment's own grants are present — run it after phase 4) |
| `phase verify-reverse-adapters` | Verify the active reverse-registrar adapters hold their v1 controller grants and point back at the right registrar |
| `phase verify-roles` | Audit who holds which roles on the v2 registries against the deployment's intent, in both directions, and write `deployments/<namespace>/roles.md` with every role, owner and proxy admin on the namespace's contracts; `--stage` picks the point in the migration (`pre-handoff`, `post-handoff`, `post-registry-handover`, `post-dns-registrar-switch`) |
| `phase register-direct-names` | Phase 5: register the network's listed names straight to their owners, with every role and admin role, and the resolver and expiry the list gives or v1 holds |
| `phase verify-direct-names` | Check each listed name is registered to its owner, who alone holds its roles, and that the deployer kept no registering role |
| `phase hand-over-registry-admin` | Phase 8: the `eth` token, with every role on it, goes to the name owner; the owner takes the root registry's and the `.eth` registry's root roles; the deployer drops every role it holds on them and on every archived root registry, and renounces every batch registrar |
| `phase redeploy-root` | Replace the v2 root registry under a live namespace, with every contract built over it, before the DAO proposal executes and before go-live; the `.eth` registry and its reservations are reused, and its parent is left for `set-eth-parent` |
| `phase redeploy-contracts` | Replace the deployed contracts whose build has changed, with every contract built over one of them, before the DAO proposal executes and before go-live; the set must be named with `--replace` |
| `phase set-eth-parent` | Point the `.eth` registry at the new root registry, once every contract built over the root reports it, `verify-deployment` passes, and every replaced contract's source is verified on Etherscan |
| `phase verify-deployment` | Verify the code at every address in the namespace matches its artifact |
| `phase verify-registrar-economics` | Verify the registrar can price and take payment: oracle, the registrar's and the v1 renewer's beneficiary (`--expected-beneficiary`), accepted tokens |
| `phase authorize-v1-renewer` | Phase 4: authorize `ETHRenewerV1` as a v1 controller |
| `phase verify-v1-renewer` | Verify `ETHRenewerV1` is a v1 controller **and** owns the v1 `BaseRegistrar`, which is what a renewal needs |
| `phase execute-owner-txs` | Execute prepared owner transactions from a JSONL file (optionally filtered by `--role`); each success is journalled so a re-run does not re-send it. `--impersonate-account` sends as that account on a local fork or Tenderly virtual testnet, to play a DAO proposal |
| `phase build-dao-proposal` | Merge prepared owner transactions into one ordered, de-duplicated DAO proposal, decoded against the deployment artifacts (`calls.jsonl`, `proposal.json`, `proposal.md`) |
| `phase verify-owner-tx` | Check a transaction about to be signed in a Safe against the prepared owner transactions |
| `phase disable-batch-registrar` | Phase 6: revoke registrar/renew roles from `BatchRegistrar` |
| `phase verify-batch-registrar-disabled` | Verify `BatchRegistrar` no longer has registrar/renew roles |
| `phase batch-registrar-owner` | Print and optionally verify the `BatchRegistrar` owner |
| `phase activate-v1-handoff-controllers` | Phase 4: authorize `Graveyard` + testnet helper as v1 controllers |
| `phase activate-v1-graveyard` | Phase 4 (individual): authorize `Graveyard` only |
| `phase authorize-testnet-v1-premigration-registrar` | Phase 4 (individual, testnet): authorize the testnet premigration helper |
| `phase activate-v1-renewer` | Phase 4: transfer v1 `BaseRegistrar` ownership to `ETHRenewerV1`, which is what makes renewals work (final v1 lock-down) |
| `phase enable-v2-registrar` | Phase 6: grant registrar/renew roles to `ETHRegistrar` |
| `phase verify-v2-registrar` | Verify `ETHRegistrar` has registrar/renew roles |
| `phase enable-migration` | Phase 6: grant `ROLE_REGISTER_RESERVED` to both migration controllers, opening migration |
| `phase verify-migration-enabled` | Verify both migration controllers hold `ROLE_REGISTER_RESERVED` |
| `phase switch-urp-to-managed` | Phase 7 (bootstrap only): point the top URP at the managed URP |
| `phase upgrade-managed-urp` | Phase 7: upgrade the managed URP to `UniversalResolverV2` — the resolution cutover |
| `phase verify-urp` | Verify top and managed URP implementations |
| `phase snapshot-resolution` | Record how names resolve before the cutover (`addr`, coin types, text keys, contenthash) |
| `phase verify-resolution` | Re-resolve a snapshot's names and fail on any record that stopped resolving or changed (records that start resolving, and `.eth` names past their v1 expiry plus the bonus period, are reported, not failed) |
| `fork full` | Run the full phased migration rehearsal against an Anvil fork (or a Tenderly fork with `--direct`) |
| `clean-testnet` | Deploy fresh testnet v1 contracts and run the full phased migration (sepolia only) |

### Hardhat plugin tasks

```bash
bunx hardhat --network <net> migration <task> [--options]
```

The tasks select the migration network with `--migration-network sepolia|mainnet` and use the Hardhat
network's RPC and configured signer (so private keys can come from the Hardhat keystore instead of
flags/env). See `bunx hardhat migration <task> --help` for options.

| Task | Purpose |
| --- | --- |
| `snapshot` | Create an RPC state snapshot (`evm_snapshot`), optionally writing the id to `--file` |
| `revert` | Revert to a snapshot id (from `--snapshot-id` or `--file`) |
| `verify-all` | Verify final migration wiring plus resolution smoke checks against `--names` |
| `batch-registrar-owner` | Print and optionally verify the `BatchRegistrar` owner |
| `fork-full` | Run the full phased migration rehearsal (Hardhat-signer variant of `fork full`) |
| `clean-testnet` | Deploy fresh testnet v1 and run the full phased migration |
| `smoke-v2-registrar` | Register a fresh `.eth` name through the enabled v2 registrar |
| `set-v1-reverse-default-resolver` | Point the v1 `ReverseRegistrar` default resolver at the v1 `PublicResolver` |
| `deploy-v2` | Deploy the v2 migration contracts (phase 1) |
| `premigration-run` | Run pre-migration reservations (phases 2/5) with the Hardhat signer as BatchRegistrar owner |

### Environment variables

| Variable | Used for |
| --- | --- |
| `SEPOLIA_RPC_URL` / `MAINNET_RPC_URL` | Default RPC when `--rpc-url` is omitted |
| `DEPLOYER_KEY` | Deployer key (`phase deploy-v2`); fallback for owner/urManager keys |
| `OWNER_KEY` | Owner / registry root-role admin (`phase deploy-v2`, `disable-batch-registrar`, `enable-v2-registrar`, `enable-migration`; falls back to `DEPLOYER_KEY`) |
| `UR_MANAGER_KEY` | Intermediate URP admin (`phase upgrade-managed-urp`; falls back to `DEPLOYER_KEY`) |
| `SEPOLIA_V1_OWNER_KEY` / `V1_OWNER_KEY` | v1 owner (`disable-v1-registrars` †, `set-v1-reverse-default-resolver`, `authorize-v1-renewer`, `activate-v1-*`, `authorize-testnet-v1-premigration-registrar`) |
| `SEPOLIA_TOP_URP_OWNER_KEY` / `TOP_URP_OWNER_KEY` | Top URP admin (`phase switch-urp-to-managed`, bootstrap networks only) |
| `OWNER_TX_KEY` | Generic signer for `phase execute-owner-txs` when no role-specific key matches |
| `HCA_INTENT_EXECUTOR` | Optional intent-executor override; live/forked Sepolia defaults to the fixed Rhinestone address in `script/deploy-constants.ts` |
| `HCA_ENTRY_POINT` | Optional HCA ERC-4337 EntryPoint override |
| `HCA_GAS_REFUND_PAYMASTER` | Optional HCA validator gas-refund paymaster override |
| `<PREFIX>_MNEMONIC`, `<PREFIX>_MNEMONIC_PATH`, `<PREFIX>_MNEMONIC_INDEX`, `<PREFIX>_MNEMONIC_PASSPHRASE` | Mnemonic-backed signer alternatives for `phase execute-owner-txs`; prefixes `OWNER_TX`, `SEPOLIA_V1_OWNER` / `V1_OWNER`, `SEPOLIA_TOP_URP_OWNER` / `TOP_URP_OWNER` |
| `PREMIGRATION_PRIVATE_KEY`, `BATCH_REGISTRAR_OWNER_KEY`, `DEPLOYER_KEY` | BatchRegistrar owner key fallbacks for `premigration run` / `resume` |
| `MIGRATION_FIXTURE_ACTOR_MNEMONIC` | Dedicated mnemonic for the five `fixture` actor accounts — never reuse a mnemonic held elsewhere |
| `MIGRATION_FIXTURE_PRIVATE_KEY` | Fixture operator key (`fixture` commands) when `--fixture-private-key` is omitted |
| `MIGRATION_FIXTURE_OWNER_KEY` | Key for the wallet that should own every seeded name, when `--fixture-owner-key` is omitted; read by `fixture verify`, `fixture fund-actors` and `fixture seed-v1` alike |
| `MIGRATION_FIXTURE_V1_OWNER` | v1 owner address used only when `fixture seed-v1` finds v1 registration already frozen |
| `MIGRATION_FIXTURE_COMMIT_BATCH_SIZE`, `MIGRATION_FIXTURE_REGISTER_BATCH_SIZE` | Fixture registration batch sizes (default 80 and 12) |
| `THEGRAPH_API_KEY` / `GRAPH_API_KEY` | TheGraph Gateway key for `fetch-data` and `premigration build-index --source subgraph` (unused by `--source rpc`) |
| `ETHERSCAN_API_KEY` | Etherscan v2 (multichain) API key for source-code verification (`bun run verify:<network>`); not needed for Sourcify |

† `phase disable-v1-registrars` takes the key via `--private-key`; the env fallbacks apply when it is
executed through `phase execute-owner-txs` with `--role v1Owner`. For `phase execute-owner-txs`, the
key is selected by the `--role` filter: `v1Owner` → the v1-owner variables, `sepolia-top-urp-owner` →
the top-URP-owner variables, `deployer` → `DEPLOYER_KEY`; with no role, `OWNER_TX_KEY` then the
role-specific variables are tried in order.

## Related docs

- [premigration.md](./premigration.md) — the `BatchRegistrar` seeding step in detail (phases 2 and 5):
  CSV format, continuity expiry, checkpoints, verification.
- [universalResolver.md](./universalResolver.md) — the URP proxy chain behind phase 7, and the
  post-cutover step.
- [prepareMigration.md](./prepareMigration.md) — the non-phased, all-at-once role hand-off; phase 6 is
  the phased equivalent.
- [deployments/README.md](../deployments/README.md) — deployment artifact layout, namespace naming,
  and the idempotency rule for fresh re-deploys.
