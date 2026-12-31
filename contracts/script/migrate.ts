#!/usr/bin/env bun

import { Command, Option } from "commander";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  AbiDecodingZeroDataError,
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  createPublicClient,
  createWalletClient,
  custom,
  decodeAbiParameters,
  defineChain,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  isAddress,
  getContract,
  http,
  keccak256,
  namehash,
  parseAbi,
  parseAbiItem,
  parseGwei,
  parseEther,
  slice,
  stringToHex,
  zeroAddress,
  zeroHash,
  type AbiParameter,
  type AbiEvent,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import {
  english as englishWordlist,
  generateMnemonic,
  generatePrivateKey,
  mnemonicToAccount,
  privateKeyToAccount,
} from "viem/accounts";
import { mainnet, sepolia } from "viem/chains";
import type { AccountDefinition, AccountType, UserConfig } from "rocketh/types";
import { Artifact_BatchRegistrar } from "generated/artifacts/BatchRegistrar.js";
import { Artifact_MockERC20 } from "generated/artifacts/test/mocks/MockERC20.sol/MockERC20.js";
import { Artifact_PermissionedRegistry } from "generated/artifacts/PermissionedRegistry.js";
import { Artifact_StandardRentPriceOracle } from "generated/artifacts/StandardRentPriceOracle.js";
import { Artifact_UniversalResolverV2 } from "generated/artifacts/UniversalResolverV2.js";
import { Artifact_UpgradableUniversalResolverProxy } from "generated/artifacts/UpgradableUniversalResolverProxy.js";
import { isHCAOnlyDeployment } from "../deploy/hca/_helpers.js";
import { config as rockethConfig } from "../rocketh/config.js";
import { loadAndExecuteDeploymentsFromFilesWithConfig } from "../rocketh/environment.js";
import {
  adhocNamespace,
  type BlockTimeLookup,
  isProxyArtifact,
  rpcBlockTimes,
  writeNamespaceAddressTable,
  writeNetworkAddressPages,
} from "./addressDocs.js";
import {
  addressLabels,
  type ContractControl,
  type Labelled,
  labelled,
  type RoleHolding,
  roleFamily,
  type RoleMap,
  writeRolesMarkdown,
} from "./rolesDoc.js";
import {
  DEPLOYED_UNIVERSAL_RESOLVER_PROXY,
  DANGEROUS_ROOT_ROLES,
  DEPLOYMENT_ROLES,
  FUSES,
  LOCAL_BATCH_GATEWAY_URL,
  MAINNET_DAI,
  MAINNET_USDC,
  ROLES,
  SEC_PER_DAY,
  STATUS,
  toRequiredGrantRevokeRoles,
} from "./deploy-constants.js";
import {
  main as exportRegistrationsMain,
  parseENSRegistrationNetwork,
} from "./exportTheGraphRegistrations.js";
import {
  addFixtureSubcommands,
  keptUnreservedFixtureNames,
  runFixtureSeedStage,
} from "./migrations/fixture.js";
import { ACTOR_ALIASES, bufferedGas } from "./migrations/fixture/config.js";
import { isLogSpanRefusal } from "./migrations/logSpanRefusal.js";
import { PINNED_MOCK_TOKENS } from "./pinnedMockTokens.js";
import {
  briefError,
  ONE_CALL_PER_BATCH,
  QueryRetry,
  readUntilComplete,
} from "./migrations/queryRetry.js";
import {
  executePreparedOwnerTransactions,
  preparedOwnerTransactionLabel,
  printPreparedCall,
  readPreparedOwnerTransactions,
  recordPreparedCallsTo,
  type PreparedOwnerTransaction,
} from "./migrations/ownerTx.js";
import { buildDaoProposal } from "./migrations/daoProposal.js";
import {
  type HandoverContract,
  type RegistryHandoverCall,
  HANDED_OVER_ROOT_NAMES,
  planRegistryHandover,
  type RegistryHandoverState,
} from "./migrations/registryHandover.js";
import {
  directRegistrationStanding,
  type DirectRegistrationState,
  type ResolvedDirectRegistration,
} from "./migrations/directRegistrations.js";
import {
  archiveReplacedRecords,
  buildBytecodes,
  CONTRACT_REDEPLOY_KIND,
  driftedRecords,
  driftedReusedRecords,
  findRedeployArchive,
  findRedeployArchives,
  isInterruptedRedeploy,
  namespaceBeforeRedeploy,
  readNamespaceRecords,
  redeployDiff,
  ROOT_REDEPLOY,
  type RedeploySet,
  withDependents,
} from "./migrations/redeploy.js";
import {
  assertRejected,
  assertV1Owner,
  assertV2State,
  migrateUnwrappedV1Name,
  migrateWrappedV1Name,
  registerViaV1Controller,
  readV1Owner,
  registerViaV2Registrar,
  renewViaEthRenewerV1,
  runV2RegistrarSmoke,
} from "./migrations/smoke.js";
import {
  createRpcSnapshot,
  increaseTime,
  RPC_RETRY_COUNT,
  requestAny,
  walletClient,
  withGasBuffer,
  impersonate,
  hasRpcStateControls,
  impersonatedAccountProvider,
  requireRpcStateControls,
  installRpcCompatibility,
  isLocalRpcUrl,
  isTenderlyVirtualRpc,
  privateKeyRpcProvider,
  privateKeySignerProtocol,
  saveRpcSnapshotFile,
  setBalance,
  waitForRpc,
  withRpcCompatibility,
  httpRpcProvider,
  whileMiningBlocks,
  clearAccountDelegations,
} from "./migrations/rpc.js";
import {
  BUNDLED_V1_DEPLOYMENTS_DIR,
  labelId,
  requireRpcUrl,
  V1_BASE_REGISTRAR_NAME,
  V1_REGISTRATION_DURATION,
  V2_REGISTRATION_DURATION,
  waitForCommitmentAge,
  readContractAtBlock,
  waitForSuccessfulReceipt,
  DEFAULT_DEPLOYMENTS_DIR,
  errorMessageChain,
  forkChain,
  type JsonDeployment,
  LOCAL_V1_DEPLOYMENTS_DIR,
  loadV1Deployment,
  loadV2Deployment,
  maybeLoadV2Deployment,
  type MigrationNetwork,
  migrationChain,
  NETWORKS,
  parseMigrationNetwork,
  parseNumber,
  publicClient,
  requireV1Deployment,
  envPrivateKey,
  envValue,
  resolveDeploymentAddress,
  sameAddress,
  type RpcProvider,
  type V1DeploymentOptions,
  directRegistrations,
  type DirectRegistration,
} from "./migrations/plumbing.js";
import { dnsEncodeName } from "../test/utils/utils.js";
import { resolveRegistrarControlRoute } from "./migrations/registrarControl.js";
import {
  BaseRegistrar as BaseRegistrarFragments,
  EnsRegistry as EnsRegistryFragments,
  PermissionedRegistry as PermissionedRegistryFragments,
  RegistrarOwnershipAbi,
} from "./migrations/abis.js";
import {
  CHECKPOINT_FILE,
  type Checkpoint,
  createFreshCheckpoint,
  FailedNamesError,
  type CsvLabelColumns,
  csvLabelCell,
  csvExpiryColumnIndex,
  csvLabelColumns,
  isEncodedLabelhash,
  isLabelPlaceholder,
  isValidLabel,
  loadCheckpoint,
  main as preMigrationMain,
  parseCSVLine,
  bonusAdjustedExpiry,
  DEFAULT_BONUS_PERIOD_DAYS,
  graveyardSet,
  holdsReservation,
  isClaimableOnV1,
  parseGraveyardAddresses,
  readV1Registrations,
  resolveMaxGasPrice,
  resolveV1Contracts,
  v1Eligibility,
  waitForGasPriceAtOrBelow,
  type V1Contracts,
} from "./preMigration.js";
import {
  compareCalldata,
  describeVerdict,
  type CalldataVerdict,
} from "./migrations/safeCalldata.js";
import {
  checkPrecondition,
  clearVerification,
  describePreconditionFailure,
  readVerification,
  recordVerification,
} from "./migrations/phaseGate.js";
import {
  compareDeployedBytecode,
  describeComparison,
  extractImmutableValues,
  immutableAsAddress,
  type ImmutableReferences,
} from "./migrations/bytecodeCheck.js";
import {
  describeDifference,
  diffResolutionSnapshots,
  ethSecondLevelLabel,
  isRegression,
  partitionLapsed,
  queriesFromSnapshot,
  recordQueries,
  snapshotCarriesRecords,
  type NameSnapshot,
  type ResolutionSnapshot,
} from "./migrations/resolutionSnapshot.js";
import {
  describeRoleBitmap,
  describeRoleFinding,
  diffRoleMatrix,
  type RoleExpectation,
  type RoleHolder,
} from "./migrations/roleAudit.js";
import {
  assertCompleteCsv,
  assertIndependentSource,
  assertIndexCoversChainTime,
  buildV1NameIndex,
  buildV1NameIndexFromRpc,
  createRpcIndexClient,
  firstBlockWithCode,
  loadV1NameIndex,
  readV1NameIndexMeta,
} from "./premigrationIndex.js";
import { writeChangedNames } from "./migrations/changedNames.js";
import {
  blockAtOrAfter,
  labelControllers,
  rpcLogReader,
} from "./migrations/registrationLogs.js";
import {
  PREMIGRATION_CSV_HEADER,
  premigrationCsvRow,
} from "./preMigrationUtils.js";

const DEFAULT_ANVIL_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
export const DEFAULT_ANVIL_DEPLOYER =
  "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266" as const;
const DEFAULT_ANVIL_OWNER =
  "0x70997970c51812dc3a010c7d01b50e0d17dc79c8" as const;
const MAINNET_DAO = "0xFe89cc7aBB2C4183683ab71653C4cdc9B02D44b7" as const;
// The Sepolia ENS v1 BaseRegistrar owner EOA; derived from the `v1Owner` named
// account in rocketh/config.ts so the two values cannot drift apart.
const SEPOLIA_V1_OWNER = getAddress(rockethConfig.accounts.v1Owner.sepolia);

const REGISTRAR_ROLES = ROLES.REGISTRY.REGISTRAR | ROLES.REGISTRY.RENEW;

/// How many times the rehearsal's Anvil retries a refused upstream read, and the
/// initial wait between tries. Sized to outlast a provider's rate-limit window.
export const FORK_UPSTREAM_RETRIES = 50;
export const FORK_UPSTREAM_RETRY_BACKOFF_MS = 2_000;

/// v1 and v2 surfaces the phases read and write, each as narrow as its use.
/// The reads are issued in batches, and `multicall` infers a result type per
/// entry: doing that against a whole artifact ABI exceeds the type
/// instantiation depth and degrades every result to `unknown`.
const REGISTRY_STATE_ABI = PermissionedRegistryFragments.getState;
const REGISTRY_RESOLVER_ABI = PermissionedRegistryFragments.getResolver;
const PRIOR_RENEWER_ABI = RegistrarOwnershipAbi;
const PREMIGRATION_VERIFY_BATCH_SIZE = 250;

const MIGRATION_DEPLOY_TAGS = ["migration:phase1:deploy-v2"] as const;

export const migrationDataComponents = [
  { name: "label", type: "string" },
  { name: "owner", type: "address" },
  { name: "subregistry", type: "address" },
  { name: "resolver", type: "address" },
] as const;

type PrivateKeyOptions = {
  deployerPrivateKey?: `0x${string}`;
  ownerPrivateKey?: `0x${string}`;
  v1OwnerPrivateKey?: `0x${string}`;
  urManagerPrivateKey?: `0x${string}`;
};

function loadDotEnv(filePath: string): void {
  if (!existsSync(filePath)) return;
  for (const line of readFileSync(filePath, "utf-8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const [, key] = match;
    if (process.env[key]) continue;
    let value = match[2].trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted) {
      value = value.slice(1, -1);
    } else {
      // An unquoted value ends where an inline comment begins (whitespace
      // followed by '#'); surrounding whitespace is not part of the value.
      value = value.replace(/\s+#.*$/, "").trim();
    }
    process.env[key] = value;
  }
}

async function getProviderChainId(provider: RpcProvider): Promise<number> {
  const value = await provider.request({ method: "eth_chainId" });
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number(BigInt(value));
  throw new Error(`Unsupported eth_chainId response: ${String(value)}`);
}

type WalletAccount =
  | ReturnType<typeof privateKeyToAccount>
  | ReturnType<typeof mnemonicToAccount>;

function loadDeploymentFromRoot(
  root: string,
  environment: string,
  name: string,
): JsonDeployment | null {
  const path = join(root, environment, `${name}.json`);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as JsonDeployment;
}

function parseResumeFromPhase(value: string | undefined): 2 | undefined {
  if (value === undefined || value === "") return undefined;
  const normalized = value.toLowerCase().replace(/^phase-?/, "");
  if (normalized === "2") return 2;
  throw new Error(`Unsupported --resume-from-phase value: ${value}`);
}

// Locate the label column case-insensitively (matching the premigration run
// parser), accepting either a `labelName` or `label` header. Returns -1 when
// neither is present so callers can fail loudly instead of guessing a column.
// How many CSV rows name a v1 registration that is still claimable at `chainNow`.
//
// Rows that name a name pre-migration cannot reserve, keyed by that name's labelhash.
// A label pre-migration refuses stands for the hash of its own text. A `[labelhash]`
// label stands for the hash inside the brackets, a name whose label nobody knows; a
// name registered with that text is reserved under its own hash like any other, so it
// is never listed here.
function readUnreservableLabelRows(csvFile: string): Map<string, string> {
  const { rows, columns } = openLabelCsv(csvFile);
  const labels = new Map<string, string>();
  if (columns.label < 0) return labels;
  for (const line of rows) {
    const label = csvLabelCell(parseCSVLine(line), columns);
    if (!label) continue;
    if (isEncodedLabelhash(label)) {
      labels.set(
        toLabelhashHex(canonicalLabelId(`0x${label.slice(1, -1)}`)),
        label,
      );
      continue;
    }
    // Read into a plain boolean: the check is a type guard, and a refused string
    // would otherwise narrow to nothing.
    const refused: boolean = !isValidLabel(label);
    if (refused) {
      labels.set(
        toLabelhashHex(canonicalLabelId(keccak256(stringToHex(label)))),
        label,
      );
    }
  }
  return labels;
}

// The exporter's query has no expiry filter, so a CSV holds every registration the
// subgraph ever indexed. Comparing that raw total against an index of claimable names
// puts two correct sources millions of rows apart and calls it a discrepancy. Where
// the CSV carries expiries the rows are filtered to match; where it does not — a
// hand-made export — the count is reported as unfiltered rather than as comparable.
function countClaimableCsvRows(
  csvFile: string,
  chainNow: bigint,
): { count: number; filtered: boolean; unknownExpiry: number } {
  const { header, rows, columns } = openLabelCsv(csvFile);
  if (columns.label < 0) {
    return { count: 0, filtered: false, unknownExpiry: 0 };
  }
  const expiryIndex = csvExpiryColumnIndex(header);

  let labelled = 0;
  let expired = 0;
  let dated = 0;
  for (const line of rows) {
    const fields = parseCSVLine(line);
    if (csvLabelCell(fields, columns) === undefined) continue;
    labelled++;
    if (expiryIndex < 0) continue;
    const raw = fields[expiryIndex]?.trim();
    if (!raw) continue;
    let expiry: bigint;
    try {
      expiry = BigInt(raw);
    } catch {
      continue;
    }
    dated++;
    if (!isClaimableOnV1(expiry, chainNow)) expired++;
  }

  // A row whose expiry the CSV does not carry is of unknown claimability, not
  // expired, so it stays in the count. And a column that is present but empty on
  // every row carries no expiry data at all, whatever the header says.
  return {
    count: labelled - expired,
    filtered: dated > 0,
    unknownExpiry: labelled - dated,
  };
}

/// A label CSV opened for reading: its rows, its header fields, and where the label
/// and labelhash columns sit.
///
/// Every reader needs the same three things and had derived them for itself, with
/// three slightly different messages for the same missing column. `rows` excludes the
/// header.
function openLabelCsv(csvFile: string): {
  header: string[];
  rows: string[];
  columns: CsvLabelColumns;
} {
  const lines = readFileSync(csvFile, "utf-8")
    .replace(/^\uFEFF/, "")
    .replace(/[\r\n]+$/, "")
    .split(/\r?\n/);
  if (lines.length === 0 || !lines[0]) {
    return { header: [], rows: [], columns: { label: -1, labelhash: -1 } };
  }
  const header = parseCSVLine(lines[0]);
  const columns = csvLabelColumns(header);
  if (columns.label < 0) {
    throw new Error(
      `CSV must contain a labelName or label column, or a Dune export's name beside full_name: ${csvFile}`,
    );
  }
  return { header, rows: lines.slice(1), columns };
}

function readLabelsFromCsv(csvFile: string, limit?: number): string[] {
  const { rows, columns } = openLabelCsv(csvFile);
  if (columns.label < 0) return [];
  const labels: string[] = [];
  for (const line of rows) {
    if (limit !== undefined && labels.length >= limit) break;
    const label = csvLabelCell(parseCSVLine(line), columns);
    if (label) labels.push(label);
  }
  return labels;
}

function transformCsvForPreMigration(
  sourcePath: string,
  targetPath: string,
): number {
  const { rows, columns } = openLabelCsv(sourcePath);
  if (columns.label < 0) throw new Error(`CSV is empty: ${sourcePath}`);

  const output = [PREMIGRATION_CSV_HEADER];
  for (const line of rows) {
    const label = csvLabelCell(parseCSVLine(line), columns);
    if (label) output.push(premigrationCsvRow(label));
  }
  writeFileSync(targetPath, `${output.join("\n")}\n`);
  return output.length - 1;
}

function prependCsvLabels(csvFile: string, labels: string[]): void {
  const lines = readFileSync(csvFile, "utf-8").trimEnd().split(/\r?\n/);
  const [header, ...rows] = lines;
  const added = labels.map(premigrationCsvRow);
  writeFileSync(csvFile, `${[header, ...added, ...rows].join("\n")}\n`);
}

/// The smoke names phase 2 reserves, which later phases migrate and re-register.
type ReservedSmokeLabels = {
  migrate: string;
  reservedOnly: string;
  migrateWrapped: string;
};

/// Reads back the reserved smoke names an earlier run chose.
///
/// They cannot be recovered from the CSV: its leading rows belong to whatever
/// was prepended last, which is the fixture corpus whenever one seeds.
function readReservedSmokeLabels(path: string): ReservedSmokeLabels {
  if (!existsSync(path)) {
    throw new Error(
      `cannot resume phase 2 without the smoke labels the earlier run recorded: ${path}`,
    );
  }
  return JSON.parse(readFileSync(path, "utf-8")) as ReservedSmokeLabels;
}

function impersonationProvider(opts: DeployV2Options): RpcProvider | undefined {
  if (opts.rpcUrl) {
    return withRpcCompatibility(
      httpRpcProvider(opts.rpcUrl),
      Boolean(opts.debugRpc),
    );
  }
  if (!opts.provider) return undefined;
  return opts.rpcCompatibility
    ? withRpcCompatibility(opts.provider, Boolean(opts.debugRpc))
    : opts.provider;
}

/// Names the endpoint as simulated, or returns null for a chain that looks real.
///
/// A fork is indistinguishable from its parent on the evidence a verification would
/// otherwise record: it reports the parent's chain id and serves the parent's history
/// unchanged. State-control methods are the difference — only a simulated node offers
/// them — so a gate that must not be satisfied by a rehearsal asks for those.
async function describeSimulatedEndpoint(
  client: ReturnType<typeof publicClient>,
  rpcUrl: string,
): Promise<string | null> {
  if (isLocalRpcUrl(rpcUrl)) return `${rpcUrl} is a local endpoint`;
  if (isTenderlyVirtualRpc(rpcUrl)) {
    return `${rpcUrl} is a Tenderly virtual testnet`;
  }
  for (const method of ["anvil_nodeInfo", "hardhat_metadata"]) {
    try {
      // Cast to a no-argument method so the union-typed `request` accepts the
      // probe; the string sent is the one in `method`.
      await client.request({ method: method as "eth_chainId" });
      return `${rpcUrl} answers ${method}, so it is a simulated node`;
    } catch {
      // A real endpoint rejects the method, which is the answer being looked for.
    }
  }
  return null;
}

/// How far back from the head the phase gate records its fork-detecting block pair.
/// Deep enough that an ordinary reorg does not invalidate a good pass, shallow enough
/// that it still lands inside a fork's own history.
const PHASE_GATE_HEAD_CONFIRMATIONS = 12n;

async function runFetchData(opts: {
  thegraphApiKey?: string;
  network?: string;
  batchSize?: string;
  startId?: string;
  limit?: string;
  block?: string;
  output: string;
}) {
  const thegraphApiKey =
    opts.thegraphApiKey ?? envValue("THEGRAPH_API_KEY", "GRAPH_API_KEY");
  if (!thegraphApiKey) {
    throw new Error(
      "Missing --thegraph-api-key or THEGRAPH_API_KEY/GRAPH_API_KEY",
    );
  }
  const args = [
    "bun",
    "script/exportTheGraphRegistrations.ts",
    "--thegraph-api-key",
    thegraphApiKey,
    "--network",
    opts.network ?? "mainnet",
    "--batch-size",
    String(parseNumber(opts.batchSize, 1000)),
    "--output",
    opts.output,
  ];
  if (opts.startId) args.push("--start-id", opts.startId);
  if (opts.limit) args.push("--limit", opts.limit);
  if (opts.block) args.push("--block", opts.block);
  await exportRegistrationsMain(args);
}

export async function runPreMigrationCommand(
  opts: {
    rpcUrl: string;
    mainnetRpcUrl?: string;
    network?: MigrationNetwork;
    chainId?: string;
    v1DeploymentsDir?: string;
    v1DeploymentNetwork?: string;
    deploymentNetwork?: string;
    deploymentsDir?: string;
    registry?: Address;
    batchRegistrar?: Address;
    privateKey?: `0x${string}`;
    account?: Address;
    /// Sends as this account on a local fork or a Tenderly virtual testnet, without
    /// its key and never with an environment key.
    impersonateAccount?: Address;
    csvFile: string;
    batchSize?: string;
    limit?: string;
    bonusPeriodDays?: string;
    v1Resolver?: Address;
    v1BaseRegistrar?: Address;
    /// Every Graveyard on the chain; defaults to those the deployments record.
    graveyards?: readonly Address[];
    /// Gas price limit in gwei; left out, the script's default applies.
    maxGasPrice?: string;
    workDir?: string;
    dryRun?: boolean;
    metadataLabel?: string;
    persistMetadata?: boolean;
  },
  resume: boolean,
  run: (args: string[]) => Promise<void> = preMigrationMain,
) {
  const network = opts.network ?? "mainnet";
  const deploymentNetwork = opts.deploymentNetwork ?? network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  // Seeding from a suffix of the registration set leaves the missing names with
  // nothing to report them, so a partial export is refused before any of it is read.
  assertCompleteCsv(opts.csvFile);
  const registry = resolveDeploymentAddress(
    opts.registry,
    deploymentsDir,
    deploymentNetwork,
    "ETHRegistry",
  );
  const batchRegistrar = resolveDeploymentAddress(
    opts.batchRegistrar,
    deploymentsDir,
    deploymentNetwork,
    "BatchRegistrar",
  );
  const v1Resolver = resolveDeploymentAddress(
    opts.v1Resolver,
    deploymentsDir,
    deploymentNetwork,
    "ENSV1Resolver",
  );
  const v1BaseRegistrar =
    opts.v1BaseRegistrar ??
    requireV1Deployment(network, V1_BASE_REGISTRAR_NAME, opts).address;
  const graveyards =
    opts.graveyards ??
    deploymentGraveyards({
      network,
      chainId: opts.chainId,
      deploymentsDir,
      deploymentNetwork,
    });
  if (opts.impersonateAccount) requireRpcStateControls(opts.rpcUrl);
  const account = opts.impersonateAccount ?? opts.account;
  // An impersonated account never falls back to an environment key, which would
  // sign as whichever account that key controls.
  const envFallbackKey = opts.impersonateAccount
    ? undefined
    : envPrivateKey(
        "PREMIGRATION_PRIVATE_KEY",
        "BATCH_REGISTRAR_OWNER_KEY",
        "DEPLOYER_KEY",
      );
  // When the caller supplies an unlocked account, only consult the env fallback
  // key if it actually controls that account; otherwise the batch run would sign
  // as the wrong address and BatchRegistrar.onlyOwner would revert.
  const fallbackKey =
    account && envFallbackKey
      ? getAddress(privateKeyToAccount(envFallbackKey).address) ===
        getAddress(account)
        ? envFallbackKey
        : undefined
      : envFallbackKey;
  const privateKey = opts.privateKey ?? fallbackKey;
  if (opts.impersonateAccount && !privateKey && !opts.dryRun) {
    await impersonate(
      httpRpcProvider(opts.rpcUrl),
      getAddress(opts.impersonateAccount),
    );
  }
  const previousCwd = process.cwd();

  if (opts.workDir) {
    mkdirSync(resolve(opts.workDir), { recursive: true });
    process.chdir(resolve(opts.workDir));
  }

  try {
    const args = [
      "bun",
      "script/preMigration.ts",
      "--rpc-url",
      opts.rpcUrl,
      "--registry",
      registry,
      "--batch-registrar",
      batchRegistrar,
      "--csv-file",
      resolve(previousCwd, opts.csvFile),
      "--v1-resolver",
      v1Resolver,
      "--mainnet-rpc-url",
      opts.mainnetRpcUrl ?? opts.rpcUrl,
      "--v1-base-registrar",
      v1BaseRegistrar,
      "--graveyards",
      graveyards.join(","),
      "--batch-size",
      String(parseNumber(opts.batchSize, 50)),
    ];
    if (privateKey) args.push("--private-key", privateKey);
    if (account) args.push("--account", account);
    if (opts.limit) args.push("--limit", opts.limit);
    if (opts.dryRun) args.push("--dry-run");
    if (opts.bonusPeriodDays)
      args.push("--bonus-period-days", opts.bonusPeriodDays);
    if (opts.maxGasPrice) args.push("--max-gas-price", opts.maxGasPrice);
    if (resume) args.push("--continue");
    await run(args);

    // Persist a durable counts sidecar into the deployment namespace. Skipped on
    // dry runs and when the caller opts out (e.g. a fork rehearsal that does not
    // save deployments), so a committed namespace is never touched by a throwaway
    // run. The checkpoint lands in the workDir (or cwd when none was set).
    if (!opts.dryRun && (opts.persistMetadata ?? true)) {
      const cpDir = opts.workDir ? resolve(opts.workDir) : previousCwd;
      const checkpoint = loadCheckpoint(join(cpDir, CHECKPOINT_FILE));
      if (checkpoint) {
        recordPreMigrationMetadata({
          deploymentsDir,
          deploymentNetwork,
          network,
          label: opts.metadataLabel ?? "run",
          checkpoint,
        });
      }
    }
  } finally {
    process.chdir(previousCwd);
  }
}

/// How many passes a rehearsal gives pre-migration before a failed name fails the run.
const REHEARSAL_PREMIGRATION_ATTEMPTS = 3;

/// Runs pre-migration for a rehearsal, retrying the names a pass leaves failed.
///
/// A fork forwards every cold read to its upstream, so under a provider's rate limit a
/// batch can time out with nothing wrong with its names. Pre-migration queues such
/// names in its checkpoint, and an operator re-runs with `--continue`; the rehearsal
/// does the same, a bounded number of times, so a name that keeps failing still fails
/// the run. A retry pass carries the row cap forward rather than restarting it, so it
/// retries the queued names without reading past the rows the first pass was given.
///
/// Pre-migration runs with the gas price limit a live run would have, and the chain
/// mines an empty block every second meanwhile. A local fork otherwise mines only when
/// a transaction arrives, so a paused run would never see the price fall.
export async function runRehearsalPreMigration(
  opts: Parameters<typeof runPreMigrationCommand>[0] & { workDir: string },
  resume: boolean,
  run: (args: string[]) => Promise<void> = (args) =>
    whileMiningBlocks(httpRpcProvider(opts.rpcUrl), () =>
      preMigrationMain(args),
    ),
) {
  for (let attempt = 1; ; attempt++) {
    const checkpoint =
      attempt === 1
        ? undefined
        : loadCheckpoint(join(resolve(opts.workDir), CHECKPOINT_FILE));
    const limit =
      checkpoint && opts.limit !== undefined
        ? String(Math.max(0, Number(opts.limit) - checkpoint.totalProcessed))
        : opts.limit;
    try {
      await runPreMigrationCommand(
        { ...opts, limit },
        resume || attempt > 1,
        run,
      );
      return;
    } catch (error) {
      if (
        !(error instanceof FailedNamesError) ||
        attempt >= REHEARSAL_PREMIGRATION_ATTEMPTS
      ) {
        throw error;
      }
      console.log(
        `pre-migration left ${error.count} name(s) failed; retrying them (pass ${attempt + 1} of ${REHEARSAL_PREMIGRATION_ATTEMPTS})`,
      );
    }
  }
}

/// The chain reads a v1 name index is built from, served by a viem client.
function v1IndexClient(
  client: ReturnType<typeof publicClient>,
  baseRegistrar: Address,
) {
  return createRpcIndexClient({
    // viem's client satisfies the three calls the adapter makes; its overloaded
    // signatures do not line up structurally.
    client: client as unknown as Parameters<
      typeof createRpcIndexClient
    >[0]["client"],
    baseRegistrar,
  });
}

/// The row cap a reconciliation has to cover after passes run with each of `limits`:
/// every row any of them could have reached, and the whole file when one was uncapped.
function widestRowCap(...limits: (string | undefined)[]): string | undefined {
  if (limits.some((limit) => limit === undefined)) return undefined;
  return String(Math.max(...limits.map(Number)));
}

/// Signs off a rehearsal's pre-migration the way the phase 2 and 5 sign-off does, and
/// records the pass phase 3 requires before it freezes v1.
///
/// A rehearsal pre-migrates the rows it is given, usually a slice of a chain holding
/// far more names, so an index of every registration would report the rest as missing.
/// The index covers those rows instead. Each name's expiry is still read from the
/// chain, the forward pass proves every one of them landed with the right expiry, and
/// the reverse pass still catches anything else written to the registry — a fixture
/// name meant to stay unreserved included.
async function reconcileRehearsalPreMigration(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId: string;
  client: ReturnType<typeof publicClient>;
  csvFile: string;
  limit?: string;
  workDir: string;
  deploymentsDir: string;
  deploymentNetwork: string;
  v1BaseRegistrar: Address;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
}): Promise<ReconcileResult> {
  // Pre-migration skips a label it cannot submit, so the index does too.
  const ids = [
    ...new Set(
      readLabelsFromCsv(
        opts.csvFile,
        opts.limit === undefined ? undefined : Number(opts.limit),
      )
        .filter(isValidLabel)
        .map((label) => keccak256(stringToHex(label))),
    ),
  ];
  await buildV1NameIndexFromRpc(
    { network: opts.network, workDir: opts.workDir, ids },
    v1IndexClient(opts.client, opts.v1BaseRegistrar),
  );
  return reconcilePreMigration({
    network: opts.network,
    rpcUrl: opts.rpcUrl,
    chainId: opts.chainId,
    workDir: opts.workDir,
    deploymentsDir: opts.deploymentsDir,
    deploymentNetwork: opts.deploymentNetwork,
    v1BaseRegistrar: opts.v1BaseRegistrar,
    v1DeploymentsDir: opts.v1DeploymentsDir,
    v1DeploymentNetwork: opts.v1DeploymentNetwork,
  });
}

async function printPreMigrationStatus(opts: { workDir?: string }) {
  const previousCwd = process.cwd();
  if (opts.workDir) process.chdir(resolve(opts.workDir));
  try {
    const checkpoint = loadCheckpoint() ?? createFreshCheckpoint();
    console.log(JSON.stringify(checkpoint, null, 2));
  } finally {
    process.chdir(previousCwd);
  }
}

async function verifyPreMigration(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  mainnetRpcUrl?: string;
  chainId?: string;
  csvFile: string;
  registry?: Address;
  v1Resolver?: Address;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  v1BaseRegistrar?: Address;
  graveyards?: readonly Address[];
  limit?: string;
  expectedStatus?: "reserved" | "registered" | "reserved-or-registered";
  bonusPeriodDays?: string;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chainId = parseNumber(opts.chainId, NETWORKS[opts.network].chain.id);
  const chain = forkChain(opts.network, chainId, opts.rpcUrl);
  const client = publicClient(opts.rpcUrl, chain);
  const v1Client = publicClient(opts.mainnetRpcUrl ?? opts.rpcUrl, chain);
  const registry = getContract({
    address: resolveDeploymentAddress(
      opts.registry,
      deploymentsDir,
      deploymentNetwork,
      "ETHRegistry",
    ),
    abi: Artifact_PermissionedRegistry.abi,
    client,
  });
  const expectedResolver =
    opts.v1Resolver ??
    maybeLoadV2Deployment(deploymentsDir, deploymentNetwork, "ENSV1Resolver")
      ?.address;
  const baseRegistrar =
    opts.v1BaseRegistrar ??
    requireV1Deployment(opts.network, V1_BASE_REGISTRAR_NAME, opts).address;
  const expectedStatus = opts.expectedStatus ?? "reserved-or-registered";
  const { graveyards, v1Contracts } = await resolveGraveyards(v1Client, {
    ...opts,
    deploymentsDir,
    deploymentNetwork,
    baseRegistrar,
  });
  const labels = readLabelsFromCsv(
    opts.csvFile,
    opts.limit ? Number(opts.limit) : undefined,
  );
  const v1Block = await v1Client.getBlock();
  const v2Block = await client.getBlock();
  const v1Now = BigInt(v1Block.timestamp);
  const v2Now = BigInt(v2Block.timestamp);
  const bonusPeriodDays = parseNumber(opts.bonusPeriodDays, 62);
  const bonusPeriodSeconds = BigInt(bonusPeriodDays) * SEC_PER_DAY;
  const errors: string[] = [];
  let eligible = 0;
  let skipped = 0;
  let skippedGraveyard = 0;
  let invalid = 0;
  let verifiedActive = 0;
  let verifiedExpiredBonus = 0;
  // A name registered directly is not a pre-migration reservation; the direct
  // registration check judges it instead.
  const directLabels = new Set(
    directRegistrations(opts.network).map((entry) => entry.label),
  );
  let direct = 0;

  for (
    let start = 0;
    start < labels.length;
    start += PREMIGRATION_VERIFY_BATCH_SIZE
  ) {
    const batch = labels.slice(start, start + PREMIGRATION_VERIFY_BATCH_SIZE);
    const validBatch = batch.filter((label) => {
      if (directLabels.has(label)) {
        direct++;
        return false;
      }
      if (isValidLabel(label)) return true;
      invalid++;
      return false;
    });
    if (validBatch.length === 0) continue;

    const registrations = await readV1Registrations(
      v1Client,
      v1Contracts,
      validBatch.map(labelId),
    );
    const stateResults = await client.multicall({
      ...ONE_CALL_PER_BATCH,
      allowFailure: true,
      contracts: validBatch.map(
        (label) =>
          ({
            address: registry.address,
            abi: REGISTRY_STATE_ABI,
            functionName: "getState",
            args: [labelId(label)],
          }) as const,
      ),
    });
    const resolverChecks: string[] = [];

    for (let index = 0; index < validBatch.length; index++) {
      const label = validBatch[index];
      const registration = registrations[index];
      const stateResult = stateResults[index];
      if ("error" in registration) {
        errors.push(`${label}.eth v1 lookup failed: ${registration.error}`);
        continue;
      }
      if (stateResult.status === "failure") {
        errors.push(
          `${label}.eth v2 state lookup failed: ${briefError(stateResult.error)}`,
        );
        continue;
      }
      const state = stateResult.result;
      const expiry = registration.expiry;

      const eligibility = v1Eligibility(registration, v1Now, graveyards);
      if (isLabelPlaceholder(label, eligibility)) {
        invalid++;
        continue;
      }
      if (eligibility !== "claimable") {
        skipped++;
        if (eligibility === "graveyard") skippedGraveyard++;
        continue;
      }

      eligible++;
      // Same cap pre-migration applies; see bonusAdjustedExpiry.
      const expectedExpiry = bonusAdjustedExpiry(expiry, bonusPeriodSeconds);
      if (state.expiry !== expectedExpiry) {
        errors.push(
          `${label}.eth expiry mismatch: v2=${state.expiry} expected=${expectedExpiry} v1=${expiry}`,
        );
        continue;
      }

      if (expectedExpiry <= v2Now) {
        verifiedExpiredBonus++;
        continue;
      }

      const statusOk =
        expectedStatus === "reserved"
          ? state.status === STATUS.RESERVED
          : expectedStatus === "registered"
            ? state.status === STATUS.REGISTERED
            : state.status === STATUS.RESERVED ||
              state.status === STATUS.REGISTERED;
      if (!statusOk) {
        errors.push(`${label}.eth has status ${state.status}`);
        continue;
      }
      // The premigration fallback resolver is only asserted for names that remain
      // RESERVED. A REGISTERED name has already been migrated and carries the
      // resolver from its migration data (custom or zero), not the fallback, so
      // asserting the fallback here would fail legitimate migrated names.
      if (expectedResolver && state.status === STATUS.RESERVED) {
        resolverChecks.push(label);
      } else {
        verifiedActive++;
      }
    }

    const resolverToCheck = expectedResolver;
    if (resolverToCheck && resolverChecks.length > 0) {
      const resolverResults = await client.multicall({
        ...ONE_CALL_PER_BATCH,
        allowFailure: true,
        contracts: resolverChecks.map((label) => ({
          address: registry.address,
          abi: REGISTRY_RESOLVER_ABI,
          functionName: "getResolver",
          args: [label],
        })),
      });
      for (let index = 0; index < resolverChecks.length; index++) {
        const label = resolverChecks[index];
        const result = resolverResults[index];
        if (result.status === "failure") {
          errors.push(
            `${label}.eth resolver lookup failed: ${briefError(result.error)}`,
          );
          continue;
        }
        const actualResolver = result.result;
        if (!sameAddress(actualResolver, resolverToCheck)) {
          errors.push(`${label}.eth resolver mismatch: ${actualResolver}`);
          continue;
        }
        verifiedActive++;
      }
    }
  }

  console.log(`labels scanned: ${labels.length}`);
  console.log(`invalid labels: ${invalid}`);
  console.log(`registered directly, checked by verify-direct-names: ${direct}`);
  console.log(`eligible v1 names: ${eligible}`);
  console.log(`skipped ineligible names: ${skipped}`);
  console.log(`  of them, v1 registrant is a Graveyard: ${skippedGraveyard}`);
  console.log(`verified active names: ${verifiedActive}`);
  console.log(`verified expired-bonus names: ${verifiedExpiredBonus}`);
  console.log(`verified names: ${verifiedActive + verifiedExpiredBonus}`);
  if (errors.length > 0) {
    console.error(errors.slice(0, 20).join("\n"));
    if (errors.length > 20) {
      console.error(`...and ${errors.length - 20} more errors`);
    }
    throw new Error(
      `pre-migration verification failed for ${errors.length} names`,
    );
  }
  // A verification that examined nothing is not a pass. A header-only CSV, a wrong
  // path, or a label column that moved all produce an empty scan, and reporting that
  // as success is a green light over an unseeded registry.
  if (labels.length === 0) {
    throw new Error(
      `pre-migration verification read no labels from ${opts.csvFile}; it verified nothing`,
    );
  }
  if (verifiedActive + verifiedExpiredBonus === 0) {
    throw new Error(
      `pre-migration verification matched none of the ${labels.length} label(s) read from ${opts.csvFile}; it verified nothing`,
    );
  }
}

// The block a contract was deployed in, so a v2-side event scan starts there rather
// than at genesis.
function readDeploymentBlock(
  deploymentsDir: string,
  environment: string,
  name: string,
): bigint | undefined {
  const path = join(resolve(deploymentsDir), environment, `${name}.json`);
  if (!existsSync(path)) return undefined;
  const record = JSON.parse(readFileSync(path, "utf-8")) as {
    receipt?: { blockNumber?: string | number };
  };
  const block = record.receipt?.blockNumber;
  if (block === undefined) return undefined;
  return BigInt(block);
}

// The address that sent a deployment's own transaction. The deploy scripts grant the
// constructor roles to whoever deployed, so this is what the role audit has to compare
// against — the configured owner is a different address on any live deployment, and on
// mainnet it is the DAO.
function deploymentOrigin(deployment: JsonDeployment): Address | undefined {
  const origin = (deployment as { transaction?: { origin?: string } })
    .transaction?.origin;
  return origin ? getAddress(origin) : undefined;
}

/// The owner a namespace was deployed with, read from the constructor arguments of its
/// ETHRegistrar, whose first argument is the owner.
function deploymentOwner(
  deploymentsDir: string,
  deploymentNetwork: string,
): Address | undefined {
  const registrar = maybeLoadV2Deployment(
    deploymentsDir,
    deploymentNetwork,
    "ETHRegistrar",
  ) as (JsonDeployment & { argsData?: Hex }) | undefined;
  const constructor = registrar?.abi.find(
    (item) => item.type === "constructor",
  ) as { inputs: readonly AbiParameter[] } | undefined;
  if (!registrar?.argsData || constructor?.inputs[0]?.name !== "owner_") {
    return undefined;
  }
  const [owner] = decodeAbiParameters(
    constructor.inputs.slice(0, 1),
    slice(registrar.argsData, 0, 32),
  );
  return getAddress(owner as Address);
}

// The deploy block recorded on an already-loaded artifact, as a hex string or a
// number. Some bundled v1 artifacts carry no deploy receipt at all.
function deploymentBlockNumber(deployment: JsonDeployment): number | undefined {
  const block = (deployment as { receipt?: { blockNumber?: string | number } })
    .receipt?.blockNumber;
  if (block === undefined) return undefined;
  return Number(BigInt(block));
}

const RESERVED_EVENT = parseAbiItem(
  "event LabelReserved(uint256 indexed tokenId, bytes32 indexed labelHash, string label, uint64 expiry, address indexed sender)",
);
const REGISTERED_EVENT = parseAbiItem(
  "event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)",
);

// Every labelhash the v2 registry has ever created an entry for, and whether it was
// ever reserved. Pre-migration only reserves, and a migration registers a name that
// was reserved first, so a name registered without a reservation came from the
// registrar rather than from the migration. The registry is new, so this is a short
// scan from its deploy block — unlike the v1 side, which is why the v1 half of the
// reconciliation comes from an indexer instead.
async function discoverV2SeededLabelhashes(
  client: ReturnType<typeof publicClient>,
  registry: Address,
  fromBlock: bigint,
): Promise<Map<string, { label: string; reserved: boolean }>> {
  const toBlock = await client.getBlockNumber();
  const seeded = new Map<string, { label: string; reserved: boolean }>();
  for (const event of [RESERVED_EVENT, REGISTERED_EVENT]) {
    const logs = await readEventLogs(client, {
      address: registry,
      event,
      fromBlock,
      toBlock,
    });
    for (const log of logs) {
      const args = log.args as { labelHash?: string; label?: string };
      if (!args.labelHash) continue;
      const id = args.labelHash.toLowerCase();
      const known = seeded.get(id);
      seeded.set(id, {
        label: known?.label || (args.label ?? ""),
        reserved: (known?.reserved ?? false) || event === RESERVED_EVENT,
      });
    }
  }
  return seeded;
}

// The v2 registry keys entries by a canonical id whose low 32 bits are a version
// counter. A raw v1 labelhash is accepted as a lookup id because the registry zeroes
// those bits internally, but a token id read back out carries them — so comparisons
// between the two sides must happen on the canonical form, never on a token id.
function canonicalLabelId(labelhash: string): bigint {
  return BigInt(labelhash) & ~0xffffffffn;
}

function toLabelhashHex(id: bigint): string {
  return `0x${id.toString(16).padStart(64, "0")}`;
}

type ReconcileResult = {
  claimable: number;
  /// Index names live by expiry whose v1 registrant is a Graveyard. They are not
  /// claimable, so they are not in `claimable` and no reservation is expected.
  graveyardOwned: number;
  reserved: number;
  /// Of `reserved`, the reservations past their expiry but inside the v2 grace
  /// period, which still belong to their v1 owner.
  reservedInGrace: number;
  registered: number;
  missing: string[];
  /// Claimable names whose CSV label pre-migration refuses to submit: text of the
  /// `[labelhash]` shape, or longer than a DNS label's 255 bytes. They can never be
  /// reserved from that CSV, so they are listed on their own rather than counted as
  /// missing.
  unreservable: Array<{ id: string; label: string }>;
  /// Claimable names the network registers directly to their owners, found
  /// registered as its table says rather than reserved.
  directlyRegistered: Array<{ id: string; label: string }>;
  /// Seeded fixture names pre-migration leaves out on purpose, with the v2 state
  /// their scenario declares. They are live v1 names, so without the list they would
  /// read as missing and keep the gate shut.
  keptUnreserved: Array<{ id: string; label: string; state: string }>;
  expiryMismatched: string[];
  unexpected: string[];
  /// Names the exporter could not decode a label for, so pre-migration cannot seed
  /// them: `BatchRegistrar.batchRegister` takes a plaintext label.
  unmigratableNoLabel: number;
  /// Wrapped names whose `CANNOT_TRANSFER` fuse is burned. They can be reserved on
  /// v2, but their owner can never move the token to a migration controller, so the
  /// reservation is unclaimable through the transfer-based path.
  unmigratableCannotTransfer: number | null;
  /// Live-name counts from each source, when both are available. Two independent
  /// indexers disagreeing means one of them is wrong.
  crossSource: { csv: number; index: number } | null;
};

// Compares the v1 name set against what v2 actually holds, in both directions.
//
// The CSV-driven check can only ever confirm the names it was told about, so a name
// missing from the CSV is invisible to it. This starts from an independently-built
// index of v1 instead, which is what makes "nothing was missed" answerable.
export async function reconcilePreMigration(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  mainnetRpcUrl?: string;
  chainId?: string;
  workDir: string;
  csvFile?: string;
  registry?: Address;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  bonusPeriodDays?: string;
  expectedStatus?: "reserved" | "reserved-or-registered";
  reportOnly?: boolean;
  fromBlock?: string;
  v1BaseRegistrar?: Address;
  // Every Graveyard on the chain; defaults to those the deployments record.
  graveyards?: readonly Address[];
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  // Count names whose CANNOT_TRANSFER fuse is burned. One wrapper read per claimable
  // name, so opt-in.
  checkFuses?: boolean;
  // How far the CSV's and the index's claimable counts may differ before the
  // reconciliation fails. Defaults to no difference.
  crossSourceTolerance?: string;
  // Fixture work directories, whose seeded names pre-migration leaves unreserved on
  // purpose are listed apart rather than counted as missing. A chain can carry more
  // than one seeded cohort, each in its own work directory.
  fixtureWorkDirs?: string[];
  // Names registered directly to their owners rather than reserved; the network's
  // table by default.
  directRegistrations?: readonly DirectRegistration[];
}): Promise<ReconcileResult> {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chainId = parseNumber(opts.chainId, NETWORKS[opts.network].chain.id);
  const chain = forkChain(opts.network, chainId, opts.rpcUrl);
  const client = publicClient(opts.rpcUrl, chain);
  const v1Client = publicClient(opts.mainnetRpcUrl ?? opts.rpcUrl, chain);

  // A pass stands only until the next reconciliation. Revoked before anything can
  // fail, so a refused CSV, a count disagreement or an unreachable node cannot leave
  // an earlier pass authorising the freeze; only a run that completes clean records
  // one again.
  clearVerification(
    resolve(deploymentsDir),
    deploymentNetwork,
    PRECONDITION_RECONCILE,
  );

  const index = loadV1NameIndex(opts.workDir);
  if (opts.csvFile) {
    assertCompleteCsv(opts.csvFile);
    assertIndependentSource(index.meta.source, opts.csvFile);
  }

  const registry = resolveRegistry({
    registry: opts.registry,
    deploymentsDir,
    deploymentNetwork,
  });
  const registryAddress = registry.address;
  const v1BaseRegistrar =
    opts.v1BaseRegistrar ??
    requireV1Deployment(opts.network, V1_BASE_REGISTRAR_NAME, opts).address;
  const { graveyards, v1Contracts } = await resolveGraveyards(v1Client, {
    ...opts,
    deploymentsDir,
    deploymentNetwork,
    baseRegistrar: v1BaseRegistrar,
  });

  // Claimability is judged against chain time, not wall-clock time: on a fork pinned
  // to a past block the two disagree, and a wall-clock "now" would mark names
  // eligible that the chain considers long released.
  const v1Now = BigInt((await v1Client.getBlock()).timestamp);
  const v2Now = BigInt((await client.getBlock()).timestamp);
  // The index's own filter has to reach at least as far back as this reconciliation
  // does, or names it dropped are absent here and pass unexamined.
  assertIndexCoversChainTime(index.meta, v1Now);
  const bonusPeriodSeconds =
    BigInt(parseNumber(opts.bonusPeriodDays, 62)) * SEC_PER_DAY;
  const expectedStatus = opts.expectedStatus ?? "reserved";

  // Names whose expiry leaves them claimable. Which of them a Graveyard holds is chain
  // state the index does not carry, so it is read below; until then, this is the set
  // both sources can be compared on.
  const live: Array<{ id: string; expiry: bigint }> = [];
  for (const [id, expiry] of index.expiries) {
    if (isClaimableOnV1(expiry, v1Now)) live.push({ id, expiry });
  }

  const result: ReconcileResult = {
    claimable: 0,
    graveyardOwned: 0,
    reserved: 0,
    reservedInGrace: 0,
    registered: 0,
    missing: [],
    unreservable: [],
    directlyRegistered: [],
    keptUnreserved: [],
    expiryMismatched: [],
    unexpected: [],
    unmigratableNoLabel: 0,
    unmigratableCannotTransfer: null,
    crossSource: null,
  };

  // Two independent views of the same chain should agree on how many names are
  // live. A disagreement means one of them is wrong, and it is far cheaper to learn
  // that here than after the freeze.
  let crossSourceProblem: string | undefined;
  if (opts.csvFile && existsSync(opts.csvFile)) {
    // Both counts go by expiry alone. The CSV cannot say which names a Graveyard
    // holds, so the Graveyard exclusion is applied after this comparison.
    const csv = countClaimableCsvRows(opts.csvFile, v1Now);
    result.crossSource = { csv: csv.count, index: live.length };
    console.log(
      csv.filtered
        ? `cross-source: CSV holds ${csv.count} label(s) claimable by expiry${csv.unknownExpiry > 0 ? ` (${csv.unknownExpiry} of them with no expiry recorded, counted as claimable)` : ""}, the index has ${live.length} name(s) claimable by expiry`
        : `cross-source: CSV holds ${csv.count} label(s) and records no expiries, so this is every row it carries and not a claimable count; the index has ${live.length} name(s) claimable by expiry`,
    );
    // Only a CSV that records expiries produces a claimable count; without them the
    // number above is every row it carries, which is not the same quantity and
    // cannot be compared.
    if (csv.filtered) {
      const drift = Math.abs(csv.count - live.length);
      const tolerance = parseNumber(opts.crossSourceTolerance, 0);
      if (drift > tolerance) {
        crossSourceProblem = `cross-source: the CSV and the index disagree on how many names are live by ${drift} (CSV ${csv.count}, index ${live.length}); one of the two is incomplete, and which one decides whether a name is stranded. Re-export or rebuild, or pass --cross-source-tolerance to accept a known difference`;
        // Thrown here rather than collected with the per-name problems: a count
        // disagreement says one of the two sources is incomplete, so the passes below
        // would be examining the wrong set of names. It is also the cheapest evidence
        // available, which is the whole point of taking it before the reads. A report
        // still reads on, but the disagreement keeps it from recording a pass.
        if (!opts.reportOnly) throw new Error(crossSourceProblem);
      }
    }
  }

  console.log(
    `v1 index: ${index.expiries.size} names @ block ${index.meta.block} (${index.meta.source}${index.meta.scope === "labels" ? ", scoped to the names given rather than every registration" : ""})`,
  );

  // The registrant is read at the head rather than at the index block. A name a
  // Graveyard took after the index was built either had passed grace by then, and is
  // not live here, or was migrated, which v2 records.
  const claimable: Array<{ id: string; expiry: bigint }> = [];
  const graveyardIds = new Set<string>();
  const liveRegistrations = await readV1RegistrationsInBatches(
    v1Client,
    v1Contracts,
    live.map((entry) => entry.id),
  );
  for (const entry of live) {
    const read = liveRegistrations.get(entry.id)!;
    if ("error" in read) {
      result.missing.push(`${entry.id} v1 lookup failed: ${read.error}`);
      continue;
    }
    // Eligibility is judged on the index's expiry, as the cross-source count is. A
    // claimable name carries the expiry read here instead: the renewer extends v1 and
    // v2 together after the index was built, so v2 has to match v1 as it is now.
    const eligibility = v1Eligibility(
      { expiry: entry.expiry, registrant: read.registrant },
      v1Now,
      graveyards,
    );
    if (eligibility === "claimable") {
      claimable.push({ id: entry.id, expiry: read.expiry });
    } else if (eligibility === "graveyard") {
      graveyardIds.add(toLabelhashHex(canonicalLabelId(entry.id)));
    }
  }
  result.claimable = claimable.length;
  result.graveyardOwned = graveyardIds.size;
  console.log(`claimable v1 names: ${claimable.length}`);
  console.log(
    `not claimable, v1 registrant is a Graveyard: ${graveyardIds.size} (graveyards: ${[...graveyards].join(", ")})`,
  );

  const unreservableLabels =
    opts.csvFile && existsSync(opts.csvFile)
      ? readUnreservableLabelRows(opts.csvFile)
      : new Map<string, string>();
  const keptOut = new Map<string, { label: string; state: string }>();
  for (const workDir of opts.fixtureWorkDirs ?? []) {
    for (const name of keptUnreservedFixtureNames(workDir)) {
      keptOut.set(
        toLabelhashHex(canonicalLabelId(keccak256(stringToHex(name.label)))),
        name,
      );
    }
  }

  // Every entry the v2 registry has created, read first because the forward pass
  // needs to know which names were ever reserved.
  const fromBlock =
    opts.fromBlock !== undefined
      ? BigInt(opts.fromBlock)
      : (readDeploymentBlock(
          deploymentsDir,
          deploymentNetwork,
          "ETHRegistry",
        ) ?? 0n);
  const seeded = await discoverV2SeededLabelhashes(
    client,
    registryAddress,
    fromBlock,
  );
  const reservedIds = new Set(
    [...seeded]
      .filter(([, entry]) => entry.reserved)
      .map(([labelhash]) => toLabelhashHex(canonicalLabelId(labelhash))),
  );
  // Once migration has opened, owners renew on v2 and anyone registers names v1
  // does not hold, so neither may be read as a fault.
  const migrationOpen = expectedStatus === "reserved-or-registered";

  const directById = new Map(
    (opts.directRegistrations ?? directRegistrations(opts.network)).map(
      (entry) => [
        toLabelhashHex(canonicalLabelId(keccak256(stringToHex(entry.label)))),
        entry,
      ],
    ),
  );

  // Forward: every claimable v1 name must exist on v2 with the bonus-adjusted expiry.
  const claimableStates = await readV2StatesInBatches(
    client,
    registryAddress,
    claimable.map((entry) => entry.id),
  );
  for (const entry of claimable) {
    const {
      status,
      expiry: actualExpiry,
      latestOwner,
    } = claimableStates.get(entry.id)!;

    const canonicalId = toLabelhashHex(canonicalLabelId(entry.id));
    // A name registered directly must be registered to its table owner, with the
    // table's expiry or, for one taken from v1, the v1 expiry the index holds.
    const direct = directById.get(canonicalId);
    if (direct) {
      const expectedExpiry =
        direct.expiry === "v1" ? entry.expiry : direct.expiry;
      if (
        status === STATUS.REGISTERED &&
        sameAddress(latestOwner, direct.owner) &&
        actualExpiry === expectedExpiry
      ) {
        result.directlyRegistered.push({ id: entry.id, label: direct.label });
      } else if (status !== STATUS.REGISTERED) {
        result.missing.push(
          `${entry.id} (${direct.label}.eth) is not registered yet: run phase register-direct-names`,
        );
      } else {
        result.unexpected.push(
          `${entry.id} (${direct.label}.eth) is registered to ${latestOwner} expiring ${actualExpiry}, not to ${direct.owner} expiring ${expectedExpiry}`,
        );
      }
      continue;
    }
    const fixture = keptOut.get(canonicalId);
    // Nothing on v2 at all: the name was never seeded.
    if (status === STATUS.AVAILABLE && actualExpiry === 0n) {
      const label = unreservableLabels.get(canonicalId);
      if (fixture) result.keptUnreserved.push({ id: entry.id, ...fixture });
      else if (label === undefined) result.missing.push(entry.id);
      else result.unreservable.push({ id: entry.id, label });
      continue;
    }
    if (fixture) {
      // A name whose scenario needs it absent from v2 has been reserved after all,
      // which destroys the case it exists to test. The other kept-out states model
      // a name v2 already holds, so finding it there is what they declare.
      if (fixture.state === "missing") {
        result.unexpected.push(
          `${entry.id} (${fixture.label}.eth) is on v2, but its fixture scenario keeps it unreserved`,
        );
      } else {
        result.keptUnreserved.push({ id: entry.id, ...fixture });
      }
      continue;
    }
    // Computed with the same cap pre-migration applies, or every name near the
    // uint64 ceiling reads as a permanent mismatch and the gate never opens.
    const expectedExpiry = bonusAdjustedExpiry(
      entry.expiry,
      bonusPeriodSeconds,
    );
    // A registered name's owner can renew it on v2, which only ever extends it. A
    // reservation keeps the expiry pre-migration wrote, since the renewer extends
    // v1 and v2 together.
    const expiryHolds =
      status === STATUS.REGISTERED
        ? actualExpiry >= expectedExpiry
        : actualExpiry === expectedExpiry;
    if (!expiryHolds) {
      result.expiryMismatched.push(
        `${entry.id} v2=${actualExpiry} expected=${expectedExpiry}`,
      );
      continue;
    }
    if (
      holdsReservation({ status, latestOwner, expiry: actualExpiry }, v2Now)
    ) {
      result.reserved++;
      if (status !== STATUS.RESERVED) result.reservedInGrace++;
    } else if (status === STATUS.REGISTERED) {
      result.registered++;
      // Before migration opens no name can legitimately be claimed on v2, so a
      // REGISTERED entry in that window is an anomaly rather than a user action.
      if (expectedStatus === "reserved") {
        result.unexpected.push(
          `${entry.id} is REGISTERED before migration opened`,
        );
      } else if (!reservedIds.has(canonicalId)) {
        // A migration only ever registers a reserved name. A claimable v1 name
        // registered without one was taken through the registrar, so its v1 owner
        // lost it: pre-migration missed it.
        result.unexpected.push(
          `${entry.id} is REGISTERED on v2 but was never reserved for its v1 owner`,
        );
      }
    } else {
      result.missing.push(`${entry.id} has status ${status}`);
    }
  }

  // Reverse: anything seeded onto v2 that no claimable v1 name accounts for. This is
  // what catches a stray registrar writing into the registry, or a seed run against
  // the wrong data.
  const claimableIds = new Set(
    claimable.map((entry) => toLabelhashHex(canonicalLabelId(entry.id))),
  );
  // An entry whose v1 name has passed grace since it was seeded is expected — it was
  // claimable at the time. But "v1 once knew this labelhash" is not enough on its own:
  // a seed written after the name became unclaimable, or written with the wrong
  // expiry, would be waved through on the strength of the labelhash alone. A
  // legitimate seed carries the bonus-adjusted v1 expiry whether or not the name has
  // since lapsed, so that is what distinguishes the two.
  const staleSeeds = [...seeded.keys()].filter(
    (labelhash) =>
      !claimableIds.has(toLabelhashHex(canonicalLabelId(labelhash))) &&
      index.expiries.has(labelhash),
  );
  const staleStates = await readV2StatesInBatches(
    client,
    registryAddress,
    staleSeeds,
  );
  // A stale seed's index expiry may predate a Graveyard taking the name: a reclaim
  // replaces the expiry and the registrant together. Which of these names a Graveyard
  // holds now is read from the chain, as it was for the live ones above. They are
  // judged by the registrant alone: a name handed to a Graveyard keeps its expiry, so
  // once that lapses an expiry-first rule reads it as past grace, while a bonus period
  // longer than the v1 grace keeps its reservation blocking the name.
  const liveIds = new Set(live.map((entry) => entry.id));
  const lapsedSeeds = staleSeeds.filter((labelhash) => !liveIds.has(labelhash));
  const lapsedRegistrations = await readV1RegistrationsInBatches(
    v1Client,
    v1Contracts,
    lapsedSeeds,
  );
  for (const labelhash of lapsedSeeds) {
    const read = lapsedRegistrations.get(labelhash)!;
    if ("error" in read) {
      result.unexpected.push(`${labelhash} v1 lookup failed: ${read.error}`);
    } else if (read.registrant !== null && graveyards.has(read.registrant)) {
      graveyardIds.add(toLabelhashHex(canonicalLabelId(labelhash)));
    }
  }
  for (const [labelhash, { label, reserved }] of seeded) {
    const canonicalId = toLabelhashHex(canonicalLabelId(labelhash));
    if (claimableIds.has(canonicalId)) continue;
    // Judged by the forward pass, or registered directly with no live v1 name.
    if (directById.has(canonicalId)) continue;
    // Registered through the registrar with no reservation behind it: once
    // migration has opened that is someone registering a name v1 no longer holds,
    // not a seed. Before then nothing may register, so it is still reported.
    if (!reserved && migrationOpen) continue;
    const known = index.expiries.get(labelhash);
    if (known !== undefined) {
      const state = staleStates.get(labelhash);
      if (graveyardIds.has(canonicalId)) {
        const problem = describeGraveyardSeed(state, migrationOpen, v2Now);
        if (problem) {
          result.unexpected.push(
            `${labelhash}${label ? ` (${label}.eth)` : ""} ${problem}`,
          );
        }
        continue;
      }
      const expected = bonusAdjustedExpiry(known, bonusPeriodSeconds);
      const actual = state?.expiry;
      if (
        actual === expected ||
        (migrationOpen && actual !== undefined && actual > expected)
      ) {
        continue;
      }
      result.unexpected.push(
        `${labelhash}${label ? ` (${label}.eth)` : ""} is on v2 with expiry ${actual ?? "unreadable"}, but its v1 name lapsed carrying ${expected}`,
      );
      continue;
    }
    result.unexpected.push(
      `${labelhash}${label ? ` (${label}.eth)` : ""} is on v2 but not a v1 name`,
    );
  }

  // Names whose owner can never hand the token to a migration controller. Off by
  // default because it is one wrapper read per claimable name, which is a large
  // scan on mainnet — but the number matters, since these owners keep a reservation
  // they cannot claim through the transfer-based path.
  if (opts.checkFuses) {
    const nameWrapper = loadV1Deployment(opts.network, "NameWrapper", opts);
    if (!nameWrapper) {
      console.log("no NameWrapper artifact; skipping CANNOT_TRANSFER scan");
    } else if (!opts.csvFile || !existsSync(opts.csvFile)) {
      // NameWrapper keys tokens by namehash, which can only be derived from a
      // plaintext label. The index holds labelhashes by design, so the labels have
      // to come from the CSV. Refusing is the honest answer: querying by labelhash
      // reads empty records and would report zero however many names are affected.
      throw new Error(
        "--check-fuses needs --csv-file: NameWrapper is keyed by namehash, which requires the plaintext label",
      );
    } else {
      const labelByHash = new Map<string, string>();
      for (const label of readLabelsFromCsv(opts.csvFile)) {
        labelByHash.set(
          toLabelhashHex(canonicalLabelId(toLabelhashHex(labelId(label)))),
          label,
        );
      }

      const resolvable: Array<{ id: string; label: string }> = [];
      let unmappable = 0;
      for (const entry of claimable) {
        const label = labelByHash.get(
          toLabelhashHex(canonicalLabelId(entry.id)),
        );
        if (label === undefined) unmappable++;
        else resolvable.push({ id: entry.id, label });
      }

      let cannotTransfer = 0;
      let unreadable = 0;
      for (
        let start = 0;
        start < resolvable.length;
        start += PREMIGRATION_VERIFY_BATCH_SIZE
      ) {
        const batch = resolvable.slice(
          start,
          start + PREMIGRATION_VERIFY_BATCH_SIZE,
        );
        // Through the v1 client: NameWrapper is a v1 contract, and every other
        // eligibility read here uses that endpoint. Asking the v2 endpoint for it
        // fails on every entry where the two differ, and the failures were being
        // skipped — which reports zero burned fuses rather than an error.
        const results = await v1Client.multicall({
          ...ONE_CALL_PER_BATCH,
          allowFailure: true,
          contracts: batch.map((entry) => ({
            address: nameWrapper.address,
            abi: nameWrapper.abi,
            functionName: "getData",
            args: [BigInt(namehash(`${entry.label}.eth`))],
          })),
        });
        for (const outcome of results) {
          if (outcome.status === "failure") {
            unreadable++;
            continue;
          }
          const [, fuses] = outcome.result as [Address, number, bigint];
          if ((Number(fuses) & FUSES.CANNOT_TRANSFER) !== 0) cannotTransfer++;
        }
      }
      // A scan that could not read the wrapper has not established that no fuse is
      // burned; reporting zero would be the same vacuous pass the labelhash bug gave.
      if (unreadable > 0) {
        throw new Error(
          `could not read NameWrapper ${nameWrapper.address} for ${unreadable} of ${resolvable.length} name(s); the CANNOT_TRANSFER count would be meaningless. Check --mainnet-rpc-url points at the chain the wrapper is on.`,
        );
      }
      result.unmigratableCannotTransfer = cannotTransfer;
      console.log(
        `unmigratable (CANNOT_TRANSFER burned): ${cannotTransfer} of ${resolvable.length} checked`,
      );
      if (unmappable > 0) {
        // Not silently treated as fuse-free: these are names the CSV has no label
        // for, so their fuses are simply unknown.
        result.unmigratableNoLabel = unmappable;
        console.log(
          `fuses unknown (no label in the CSV for this labelhash): ${unmappable}`,
        );
      }
    }
  }

  console.log(
    `v2 reserved: ${result.reserved}${result.reservedInGrace > 0 ? ` (${result.reservedInGrace} past their v2 expiry, inside the v2 grace period)` : ""}`,
  );
  console.log(`v2 registered: ${result.registered}`);
  console.log(`missing from v2: ${result.missing.length}`);
  if (result.keptUnreserved.length > 0) {
    console.log(
      `kept unreserved by the fixture corpus: ${result.keptUnreserved.length}`,
    );
    for (const { id, label, state } of result.keptUnreserved) {
      console.log(`  ${id} ${label}.eth (${state})`);
    }
  }
  if (result.unreservable.length > 0) {
    console.log(
      `not reservable from the CSV, label in [labelhash] form or over 255 bytes: ${result.unreservable.length}`,
    );
    for (const { id, label } of result.unreservable) {
      const shown =
        label.length > 80
          ? `${label.slice(0, 77)}... (${label.length} chars)`
          : label;
      console.log(`  ${id} ${shown}.eth`);
    }
  }
  if (result.directlyRegistered.length > 0) {
    console.log(
      `registered directly to their owners: ${result.directlyRegistered.length}`,
    );
    for (const { id, label } of result.directlyRegistered) {
      console.log(`  ${id} ${label}.eth`);
    }
  }
  console.log(`expiry mismatches: ${result.expiryMismatched.length}`);
  console.log(`unexpected on v2: ${result.unexpected.length}`);

  const problems = [
    ...(crossSourceProblem ? [crossSourceProblem] : []),
    ...result.missing.map((entry) => `missing: ${entry}`),
    ...result.expiryMismatched.map((entry) => `expiry: ${entry}`),
    ...result.unexpected.map((entry) => `unexpected: ${entry}`),
  ];
  // Any earlier pass was revoked on the way in, so a failing run records nothing.
  if (problems.length === 0) {
    // Phase 3 freezes v1. Recording the pass lets it refuse to run when the
    // reconciliation that proves nothing was missed has not been done.
    //
    // The block recorded is the index's, not the chain head: names registered after
    // the index was built were never examined, so the index is what limits how much
    // of the chain this pass actually covers. Recording the head instead would let a
    // week-old index be read as a brand-new pass, and the freshness bound the freeze
    // applies would have nothing to bite on.
    //
    // A rehearsal reconciles a fork, and a fork answers for its parent on everything
    // the record would otherwise hold: the same chain id, and the same history below
    // the fork point. The pass is still recorded — an operator wants to see that the
    // rehearsal ran, and a later failure has to revoke an earlier pass either way —
    // but it is stamped with what answered it, and the gate accepts it only for a
    // freeze on that same node.
    const v1RpcUrl = opts.mainnetRpcUrl ?? opts.rpcUrl;
    const simulatedEndpoint =
      (await describeSimulatedEndpoint(v1Client, v1RpcUrl)) ??
      (await describeSimulatedEndpoint(client, opts.rpcUrl));
    if (simulatedEndpoint) {
      console.log(
        `recorded as a rehearsal, which only a phase 3 freeze on the same node will accept: ${simulatedEndpoint}`,
      );
    }

    const indexBlock = BigInt(index.meta.block);
    const indexBlockHash = (
      await v1Client.getBlock({ blockNumber: indexBlock })
    ).hash;
    // Read from the chain rather than from `--chain-id`, so that the id recorded is
    // the one that answered the reads.
    const observedChainId = await v1Client.getChainId();
    const headBlockNumber =
      (await v1Client.getBlockNumber()) - PHASE_GATE_HEAD_CONFIRMATIONS;
    const headBlockHash = (
      await v1Client.getBlock({ blockNumber: headBlockNumber })
    ).hash;
    recordVerification(resolve(deploymentsDir), deploymentNetwork, {
      check: PRECONDITION_RECONCILE,
      chainId: observedChainId,
      blockNumber: indexBlock.toString(),
      blockHash: indexBlockHash,
      headBlockNumber: headBlockNumber.toString(),
      headBlockHash,
      registry: getAddress(registryAddress),
      ...(simulatedEndpoint ? { simulatedEndpoint } : {}),
      verifiedAt: new Date().toISOString(),
      details: {
        claimable: result.claimable,
        graveyardOwned: result.graveyardOwned,
        graveyards: [...graveyards],
        reserved: result.reserved,
        registered: result.registered,
        unreservable: result.unreservable.length,
        directlyRegistered: result.directlyRegistered.length,
        keptUnreserved: result.keptUnreserved.length,
        rpcHead: (await client.getBlockNumber()).toString(),
      },
    });
  }
  if (problems.length > 0) {
    console.error(problems.slice(0, 20).join("\n"));
    if (problems.length > 20) {
      console.error(`...and ${problems.length - 20} more`);
    }
    if (!opts.reportOnly) {
      throw new Error(`reconciliation failed for ${problems.length} names`);
    }
  }
  return result;
}

// A seed whose v1 name a Graveyard holds, judged on its v2 state. Pre-migration never
// writes one, and no v1 owner can claim one, so what matters is whether v2 still
// keeps the name from being registered:
//   - REGISTERED is a migrated name, or one registered afresh after the Graveyard took
//     it. Either is fine once migration has opened, and an anomaly before.
//   - A reservation that still holds locks the name for nobody: `ETHRegistrar` will
//     not offer it. With the default bonus period a seed written before a Graveyard
//     reclaimed the name has always lapsed by then, since reclaiming needs the v1
//     grace period to be over.
//   - Anything else is a seed that lapsed. The index expiry says nothing about what it
//     carried, since the Graveyard's reclaim replaced it.
function describeGraveyardSeed(
  state: V2EntryState | undefined,
  migrationOpen: boolean,
  v2Now: bigint,
): string | null {
  if (state === undefined) return "is on v2 with an unreadable state";
  if (state.status === STATUS.REGISTERED) {
    return migrationOpen ? null : "is REGISTERED before migration opened";
  }
  if (holdsReservation(state, v2Now)) {
    return "holds a v2 reservation, but its v1 registrant is a Graveyard, so no v1 owner can claim it and ETHRegistrar will not offer it";
  }
  return null;
}

type V2EntryState = { status: number; expiry: bigint; latestOwner: Address };

// Each labelhash's v1 registration, batched.
async function readV1RegistrationsInBatches(
  v1Client: ReturnType<typeof publicClient>,
  v1Contracts: V1Contracts,
  labelhashes: readonly string[],
): Promise<
  Map<string, Awaited<ReturnType<typeof readV1Registrations>>[number]>
> {
  const registrations = new Map<
    string,
    Awaited<ReturnType<typeof readV1Registrations>>[number]
  >();
  const retry = new QueryRetry();
  for (
    let start = 0;
    start < labelhashes.length;
    start += PREMIGRATION_VERIFY_BATCH_SIZE
  ) {
    const batch = labelhashes.slice(
      start,
      start + PREMIGRATION_VERIFY_BATCH_SIZE,
    );
    // A revert is an answer and comes back as one; a failure left over is the
    // provider's, so the batch is asked again.
    const reads = await readUntilComplete(
      () =>
        readV1Registrations(
          v1Client,
          v1Contracts,
          batch.map((labelhash) => BigInt(labelhash)),
        ),
      (reads) => {
        const failed = reads.findIndex((read) => "error" in read);
        return failed === -1
          ? undefined
          : `v1 lookup of ${batch[failed]} failed: ${(reads[failed] as { error: string }).error}`;
      },
      retry,
    );
    for (const [index, labelhash] of batch.entries()) {
      registrations.set(labelhash, reads[index]);
    }
  }
  return registrations;
}

// Current v2 state per labelhash, batched. A state read never reverts, so a failed
// one is the provider's and its batch is asked again.
async function readV2StatesInBatches(
  client: ReturnType<typeof publicClient>,
  registryAddress: Address,
  labelhashes: readonly string[],
): Promise<Map<string, V2EntryState>> {
  const states = new Map<string, V2EntryState>();
  const retry = new QueryRetry();
  for (
    let start = 0;
    start < labelhashes.length;
    start += PREMIGRATION_VERIFY_BATCH_SIZE
  ) {
    const batch = labelhashes.slice(
      start,
      start + PREMIGRATION_VERIFY_BATCH_SIZE,
    );
    const outcomes = await readUntilComplete(
      () =>
        client.multicall({
          ...ONE_CALL_PER_BATCH,
          allowFailure: true,
          contracts: batch.map(
            (labelhash) =>
              ({
                address: registryAddress,
                abi: REGISTRY_STATE_ABI,
                functionName: "getState",
                args: [BigInt(labelhash)],
              }) as const,
          ),
        }),
      (outcomes) => {
        const failed = outcomes.findIndex(
          (outcome) => outcome.status === "failure",
        );
        return failed === -1
          ? undefined
          : `v2 state lookup of ${batch[failed]} failed: ${briefError(outcomes[failed].error)}`;
      },
      retry,
    );
    for (const [index, labelhash] of batch.entries()) {
      const outcome = outcomes[index];
      if (outcome.status === "failure") continue;
      const { status, expiry, latestOwner } = outcome.result;
      states.set(labelhash, { status, expiry, latestOwner });
    }
  }
  return states;
}

type ContractRef = { address: Address; abi: readonly any[] };

// Read owner() from the gating contract, reject a private key that does not
// control it, optionally impersonate it on a fork, and return a wallet able to
// sign as the owner.
async function resolveOwnerGatedWallet(opts: {
  client: ReturnType<typeof publicClient>;
  chain: Chain;
  rpcUrl: string;
  provider?: RpcProvider;
  gate: ContractRef;
  ownerLabel: string;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
}): Promise<{ owner: Address; wallet: ReturnType<typeof walletClient> }> {
  const owner = (await opts.client.readContract({
    address: opts.gate.address,
    abi: opts.gate.abi,
    functionName: "owner",
  })) as Address;
  if (
    opts.privateKey &&
    getAddress(privateKeyToAccount(opts.privateKey).address) !==
      getAddress(owner)
  ) {
    throw new Error(`private key does not match ${opts.ownerLabel} ${owner}`);
  }
  if (opts.impersonateOwner) await impersonate(opts.client, owner);
  const wallet = walletClient({
    rpcUrl: opts.rpcUrl,
    chain: opts.chain,
    privateKey: opts.privateKey,
    account: opts.impersonateOwner ? owner : undefined,
    provider: opts.provider,
  });
  return { owner, wallet };
}

// Send a single owner-gated write: print calldata when only preparing a
// multisig transaction, otherwise resolve the owner-signing wallet, broadcast,
// and assert the receipt did not revert.
async function sendOwnerGatedWrite(opts: {
  client: ReturnType<typeof publicClient>;
  chain: Chain;
  rpcUrl: string;
  provider?: RpcProvider;
  target: ContractRef;
  gate?: ContractRef;
  functionName: string;
  args: readonly unknown[];
  ownerLabel: string;
  calldataLabel: string;
  receiptLabel: string;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}): Promise<bigint | undefined> {
  const data = encodeFunctionData({
    abi: opts.target.abi,
    functionName: opts.functionName,
    args: opts.args,
  });
  if (opts.calldataOnly) {
    printPreparedCall(opts.calldataLabel, opts.target.address, data);
    return;
  }
  const { wallet } = await resolveOwnerGatedWallet({
    client: opts.client,
    chain: opts.chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    gate: opts.gate ?? opts.target,
    ownerLabel: opts.ownerLabel,
    privateKey: opts.privateKey,
    impersonateOwner: opts.impersonateOwner,
  });
  const hash = await wallet.writeContract({
    address: opts.target.address,
    abi: opts.target.abi,
    functionName: opts.functionName,
    args: opts.args,
  });
  return (await waitForSuccessfulReceipt(opts.client, hash, opts.receiptLabel))
    .blockNumber;
}

// Send an admin-gated write where the authorized account is supplied directly
// rather than read from the contract's owner().
async function sendAdminWrite(opts: {
  client: ReturnType<typeof publicClient>;
  chain: Chain;
  rpcUrl: string;
  provider?: RpcProvider;
  target: ContractRef;
  functionName: string;
  args: readonly unknown[];
  receiptLabel: string;
  calldataLabel?: string;
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
  calldataOnly?: boolean;
}): Promise<bigint | undefined> {
  const data = encodeFunctionData({
    abi: opts.target.abi,
    functionName: opts.functionName,
    args: opts.args,
  });
  if (opts.calldataOnly) {
    printPreparedCall(
      opts.calldataLabel ?? opts.receiptLabel,
      opts.target.address,
      data,
    );
    return;
  }
  if (opts.impersonateAccount)
    await impersonate(opts.client, opts.impersonateAccount);
  const wallet = walletClient({
    rpcUrl: opts.rpcUrl,
    chain: opts.chain,
    privateKey: opts.privateKey,
    account: opts.impersonateAccount,
    provider: opts.provider,
  });
  const hash = await wallet.writeContract({
    address: opts.target.address,
    abi: opts.target.abi,
    functionName: opts.functionName,
    args: opts.args,
  });
  return (await waitForSuccessfulReceipt(opts.client, hash, opts.receiptLabel))
    .blockNumber;
}

// v1-side controllers able to mint `.eth` registrations, removed by the freeze.
const V1_REGISTRATION_CONTROLLER_NAMES = [
  "LegacyETHRegistrarController",
  "ETHRegistrarController",
  "WrappedETHRegistrarController",
  "NameWrapper",
] as const;

// v1 reverse registrars a migration is granted control of: the premigration
// registrar writes reverse records on a registrant's behalf, and the adapters
// forward reverse updates for the accounts they are allowed to name. These are
// shared v1 contracts, so a superseded deployment's grant stays live across
// re-deploys.
const V1_REVERSE_REGISTRAR_NAMES = [
  "ReverseRegistrar",
  "DefaultReverseRegistrar",
] as const;

// v2-side contracts a migration authorizes against v1, keyed by the v1 contract
// holding the grant. Every deployment namespace holds its own instances, so
// re-deploying leaves the previous namespace's copies authorized until they are
// explicitly revoked — including the testnet premigration registrar, which
// registers names permissionlessly.
const V1_HANDOFF_CONTROLLERS: Record<
  typeof V1_BASE_REGISTRAR_NAME | (typeof V1_REVERSE_REGISTRAR_NAMES)[number],
  readonly string[]
> = {
  BaseRegistrarImplementation: [
    "ETHRenewerV1",
    "Graveyard",
    "GraveyardRepairer",
    "TestnetV1PremigrationRegistrar",
  ],
  ReverseRegistrar: [
    "TestnetV1PremigrationRegistrar",
    "ReverseRegistrarAdapter",
  ],
  DefaultReverseRegistrar: [
    "TestnetV1PremigrationRegistrar",
    "DefaultReverseRegistrarAdapter",
  ],
};

const V1_HANDOFF_CONTROLLER_ENTRIES = Object.entries(V1_HANDOFF_CONTROLLERS);

/// Handoff contracts every deployment carries, whatever the network. The testnet
/// premigration helper is deliberately absent: it exists only where a testnet needs a
/// permissionless v1 registrar, so its absence is not evidence of an incomplete set.
const V1_REQUIRED_HANDOFF_CONTROLLER_NAMES = [
  "ETHRenewerV1",
  "Graveyard",
  "ReverseRegistrarAdapter",
  "DefaultReverseRegistrarAdapter",
] as const;

// Every handoff contract name once, so each namespace's artifact is read a single
// time regardless of how many v1 surfaces it is authorized on.
const V1_HANDOFF_CONTROLLER_NAMES = [
  ...new Set(Object.values(V1_HANDOFF_CONTROLLERS).flat()),
];

// Controller-history events, differing per v1 surface: the BaseRegistrar records
// grants and revocations separately, the reverse registrars carry both in one event.
const V1_CONTROLLER_ADDED_EVENT = parseAbiItem(
  "event ControllerAdded(address indexed controller)",
);
const V1_CONTROLLER_REMOVED_EVENT = parseAbiItem(
  "event ControllerRemoved(address indexed controller)",
);
const V1_CONTROLLER_CHANGED_EVENT = parseAbiItem(
  "event ControllerChanged(address indexed controller, bool enabled)",
);

// Getter each handoff contract exposes for the reverse registrar it forwards to,
// so an instance no local artifact describes can still be recognised from chain
// state. v1's own reverse controllers hold the registrar under a different name
// and so do not answer these calls.
const V1_REVERSE_REGISTRAR_BACK_REFERENCES: Record<
  (typeof V1_REVERSE_REGISTRAR_NAMES)[number],
  string
> = {
  ReverseRegistrar: "REVERSE_REGISTRAR",
  DefaultReverseRegistrar: "DEFAULT_REVERSE_REGISTRAR",
};

type V1ControllerState = {
  // The v1 contract holding the authorization, e.g. "v1 BaseRegistrar".
  surface: string;
  name: string;
  address: Address;
  enabled: boolean;
  // Authorized by the active deployment and expected to stay enabled.
  keep: boolean;
  // A v1-side controller this tooling never granted. Reported but never revoked:
  // the reverse registrars' own controllers set reverse records during
  // registration, so revoking them would break unrelated v1 behaviour.
  foreign: boolean;
  // Contract the revoke transaction targets, and whose owner() gates it.
  target: JsonDeployment;
  revokeFunctionName: string;
  revokeArgs: readonly unknown[];
};

type V1ControllerAudit = {
  controllers: V1ControllerState[];
};

function v1ControllersToRemove(audit: V1ControllerAudit): V1ControllerState[] {
  return audit.controllers.filter(
    (controller) =>
      controller.enabled && !controller.keep && !controller.foreign,
  );
}

// Grants the active deployment depends on that are not in place. The revoke-side
// filter cannot see these: it tests `enabled` first, so a missing grant is indexed
// as "already revoked" and the audit passes over it. A revoked adapter stops reverse
// records being written and nothing else reports it.
function v1ControllersMissing(audit: V1ControllerAudit): V1ControllerState[] {
  return audit.controllers.filter(
    (controller) => controller.keep && !controller.enabled,
  );
}

function describeV1Controller(controller: V1ControllerState): string {
  return `${controller.surface}: ${controller.name} ${controller.address}`;
}

// Reads `controllers(address)` for a batch of candidates on one v1 contract.
async function readControllerFlags(
  client: ReturnType<typeof publicClient>,
  contract: JsonDeployment,
  addresses: Address[],
): Promise<boolean[]> {
  return Promise.all(
    addresses.map(
      (address) =>
        client.readContract({
          address: contract.address,
          abi: contract.abi,
          functionName: "controllers",
          args: [address],
        }) as Promise<boolean>,
    ),
  );
}

// Reads a namespace's recorded chain id, absent when the namespace predates the
// metadata. A metadata file that exists but cannot be parsed raises.
function readDeploymentChainId(path: string): number | undefined {
  const chainPath = join(path, ".chain");
  if (!existsSync(chainPath)) return undefined;
  let chainId: unknown;
  try {
    ({ chainId } = JSON.parse(readFileSync(chainPath, "utf-8")));
  } catch (error) {
    throw new Error(`unreadable deployment metadata: ${chainPath}`, {
      cause: error,
    });
  }
  const parsed = Number(chainId);
  if (!Number.isFinite(parsed)) {
    throw new Error(`invalid chainId in ${chainPath}: ${String(chainId)}`);
  }
  return parsed;
}

// Deployment namespaces that target the same chain: every namespace named for one
// of the given base names — the canonical one, the dated archives a fresh deploy
// renamed aside, and the `-fork` / `-clean-` runtime sets. The network is included
// alongside the active namespace so a fork run (`sepolia-fork`) still recognises the
// canonical `sepolia` set as superseded, whose contracts hold live grants on the
// forked v1, and so a custom namespace (`--deployment-network staging`) still finds
// its own archives. A namespace whose recorded chain id matches none of the expected
// ids is excluded so unrelated deployment sets are never treated as this chain's
// orphans.
function siblingDeploymentNamespaces(opts: {
  deploymentsDir: string;
  networks: string[];
  chainIds: number[];
}): string[] {
  const root = resolve(opts.deploymentsDir);
  if (!existsSync(root)) return [];
  const bases = [...new Set(opts.networks)];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) =>
      bases.some((base) => name === base || name.startsWith(`${base}-`)),
    )
    .filter((name) => {
      const chainId = readDeploymentChainId(join(root, name));
      return chainId === undefined || opts.chainIds.includes(chainId);
    })
    .sort();
}

/// The deployment namespaces on this chain other than the active one: the dated
/// archives a fresh deploy renamed aside and the runtime sets, named after the network
/// or after the active namespace. Their contracts are superseded but still on chain,
/// along with any v1 grant or v1 name they hold.
function supersededDeploymentNamespaces(opts: {
  network: MigrationNetwork;
  chainId?: string;
  deploymentsDir: string;
  deploymentNetwork: string;
}): string[] {
  const canonicalChainId = NETWORKS[opts.network].chain.id;
  return siblingDeploymentNamespaces({
    deploymentsDir: opts.deploymentsDir,
    networks: [opts.network, opts.deploymentNetwork],
    chainIds: [parseNumber(opts.chainId, canonicalChainId), canonicalChainId],
  }).filter((namespace) => namespace !== opts.deploymentNetwork);
}

/// The `NameWrapper` a Graveyard artifact was deployed against, read from its recorded
/// constructor arguments, or undefined when the artifact does not record them.
function graveyardNameWrapper(deployment: JsonDeployment): Address | undefined {
  const argsData = (deployment as { argsData?: Hex }).argsData;
  const constructor = deployment.abi?.find(
    (item) => item.type === "constructor",
  ) as { inputs: readonly AbiParameter[] } | undefined;
  if (!argsData || constructor?.inputs[0]?.name !== "nameWrapper") {
    return undefined;
  }
  const [nameWrapper] = decodeAbiParameters(
    constructor.inputs.slice(0, 1),
    slice(argsData, 0, 32),
  );
  return getAddress(nameWrapper as Address);
}

/// Every Graveyard deployed against this chain's v1: the active namespace's, and each
/// superseded namespace's. A superseded Graveyard keeps every v1 name it reclaimed or
/// was handed while its deployment was live, so the active one alone would leave
/// those names claimable.
///
/// A namespace whose Graveyard was deployed against a different `NameWrapper` than the
/// active one — a clean-testnet run with its own v1, beside the network's real one —
/// belongs to another v1 and holds none of this one's names, so it is left out. One
/// whose artifact does not record its constructor arguments is kept, and the on-chain
/// check refuses it if it is bound elsewhere.
///
/// The active namespace has to record one. Without it the set cannot be shown to be
/// complete, and a name missing from it is reserved for nobody.
export function deploymentGraveyards(opts: {
  network: MigrationNetwork;
  chainId?: string;
  deploymentsDir?: string;
  deploymentNetwork?: string;
}): Address[] {
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const active = maybeLoadV2Deployment(
    deploymentsDir,
    deploymentNetwork,
    "Graveyard",
  );
  if (!active) {
    throw new Error(
      `no Graveyard artifact under ${join(resolve(deploymentsDir), deploymentNetwork)}: cannot tell which v1 names a Graveyard holds. Pass --graveyards with every Graveyard on this chain.`,
    );
  }
  const activeWrapper = graveyardNameWrapper(active);
  const addresses = [active.address];
  for (const namespace of supersededDeploymentNamespaces({
    ...opts,
    deploymentsDir,
    deploymentNetwork,
  })) {
    const graveyard = maybeLoadV2Deployment(
      deploymentsDir,
      namespace,
      "Graveyard",
    );
    if (!graveyard) continue;
    const wrapper = graveyardNameWrapper(graveyard);
    if (activeWrapper && wrapper && wrapper !== activeWrapper) {
      console.log(
        `leaving out Graveyard ${graveyard.address} (${namespace}): deployed against NameWrapper ${wrapper}, not ${activeWrapper}`,
      );
      continue;
    }
    addresses.push(graveyard.address);
  }
  return [...graveyardSet(addresses)];
}

/// The Graveyard set a pre-migration check applies — the one given, or else every
/// Graveyard the deployments record — confirmed on the v1 chain, with the v1 contracts
/// it is bound to.
async function resolveGraveyards(
  v1Client: ReturnType<typeof publicClient>,
  opts: Parameters<typeof deploymentGraveyards>[0] & {
    graveyards?: readonly Address[];
    baseRegistrar: Address;
  },
): Promise<{ graveyards: ReadonlySet<Address>; v1Contracts: V1Contracts }> {
  const graveyards = graveyardSet(
    opts.graveyards ?? deploymentGraveyards(opts),
  );
  const v1Contracts = await resolveV1Contracts(
    v1Client,
    graveyards,
    opts.baseRegistrar,
  );
  return { graveyards, v1Contracts };
}

// Smallest block span a failed log query is narrowed to before it is asked again
// unchanged. A span refusal is narrowed further, down to a single block, since a cap
// on the result count can refuse even a short span of dense blocks.
const LOG_SCAN_MIN_SPAN = 1_000n;

// A decoded log with the position fields a consumer needs to order results or
// resume a scan. Decoded arguments stay untyped: the shape follows the event the
// caller passed, so each consumer narrows it to that event's parameters.
type ScannedLog = {
  args: Record<string, unknown>;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: `0x${string}`;
};

// One event's logs over a block range, in ascending block order. Providers cap
// `eth_getLogs` by block span or by result count, and a load-balanced endpoint may
// apply a cap to only some requests, so a refused span is bisected and each half
// requested in turn. The widest span the provider has accepted is carried across the
// scan, so the cap is discovered once rather than rediscovered per subrange. A
// load-balanced endpoint also fails some requests at random, so any other error is
// retried as `QueryRetry` allows, bisecting the span while it is above the smallest.
// The blocks covered are the same either way; a refusal of a single block, or a
// failure past the retry limit, raises.
export async function readEventLogs(
  client: Pick<ReturnType<typeof publicClient>, "getLogs">,
  args: {
    address: Address;
    event: AbiEvent;
    fromBlock?: bigint;
    toBlock: bigint;
    // Indexed event arguments to match, as the node filters them.
    args?: Record<string, unknown>;
  },
  retry = new QueryRetry(),
): Promise<ScannedLog[]> {
  let acceptedSpan: bigint | undefined;

  const readSpan = async (
    fromBlock: bigint,
    toBlock: bigint,
  ): Promise<ScannedLog[]> => {
    const span = toBlock - fromBlock + 1n;
    const bisect = () => {
      const mid = fromBlock + span / 2n;
      return readSpan(fromBlock, mid - 1n).then(async (left) => [
        ...left,
        ...(await readSpan(mid, toBlock)),
      ]);
    };
    if (acceptedSpan !== undefined && span > acceptedSpan) return bisect();
    try {
      const logs = await client.getLogs({
        address: args.address,
        event: args.event,
        args: args.args,
        fromBlock,
        toBlock,
      } as never);
      retry.served();
      if (acceptedSpan === undefined || span > acceptedSpan)
        acceptedSpan = span;
      return logs as unknown as ScannedLog[];
    } catch (error) {
      if (isLogSpanRefusal(error)) {
        if (span <= 1n) throw error;
      } else {
        await retry.failed(error);
        if (span <= LOG_SCAN_MIN_SPAN) return readSpan(fromBlock, toBlock);
      }
      return bisect();
    }
  };
  return readSpan(args.fromBlock ?? 0n, args.toBlock);
}

// Every `controller` address one event has ever carried on a contract.
async function readControllerEventAddresses(
  client: ReturnType<typeof publicClient>,
  args: { address: Address; event: AbiEvent; toBlock: bigint },
  retryDelayMs?: number,
): Promise<Address[]> {
  const logs = await readEventLogs(client, args, new QueryRetry(retryDelayMs));
  return logs.map((log) =>
    getAddress((log.args as { controller: Address }).controller),
  );
}

// Every address a v1 surface has ever had as a controller, across the whole chain.
async function discoverV1ControllerAddresses(
  client: ReturnType<typeof publicClient>,
  address: Address,
  events: readonly AbiEvent[],
  retryDelayMs?: number,
): Promise<Address[]> {
  const toBlock = await client.getBlockNumber();
  const discovered = await Promise.all(
    events.map((event) =>
      readControllerEventAddresses(
        client,
        { address, event, toBlock },
        retryDelayMs,
      ),
    ),
  );
  return discovered.flat();
}

// True when the call reached the chain and the contract declined to answer: it
// reverted, or the address returned no data because it holds no such function. The
// message is checked alongside the error type because a provider that flattens
// JSON-RPC errors loses the type viem would otherwise attach.
function isContractProbeRejection(error: unknown): boolean {
  if (
    error instanceof BaseError &&
    error.walk(
      (cause) =>
        cause instanceof ContractFunctionRevertedError ||
        cause instanceof ContractFunctionZeroDataError ||
        cause instanceof AbiDecodingZeroDataError,
    ) !== null
  ) {
    return true;
  }
  const message = errorMessageChain(error).join(" ").toLowerCase();
  return (
    message.includes("execution reverted") ||
    message.includes("reverted for an unknown reason") ||
    message.includes("returned no data")
  );
}

// Filters discovered addresses down to this tooling's own handoff contracts, by
// asking each one which reverse registrar it forwards to. An address that declines
// the call, or answers with a different registrar, belongs to v1. Any other failure
// means the answer is unknown and is raised.
async function filterHandoffControllersByBackReference(
  client: ReturnType<typeof publicClient>,
  surface: JsonDeployment,
  getterName: string,
  addresses: Address[],
): Promise<Address[]> {
  const abi = [
    parseAbiItem(`function ${getterName}() view returns (address)`),
  ] as const;
  const matches = await Promise.all(
    addresses.map(async (address) => {
      try {
        const backReference = (await client.readContract({
          address,
          abi,
          functionName: getterName,
        })) as Address;
        return sameAddress(backReference, surface.address);
      } catch (error) {
        if (!isContractProbeRejection(error)) throw error;
        return false;
      }
    }),
  );
  return addresses.filter((_, index) => matches[index]);
}

type V1ControllerAuditOptions = {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  // Wait before the first retry of a failed controller history query; each failure
  // in a row adds as much again.
  retryDelayMs?: number;
};

// Builds the full picture of the v1 authorizations a migration hands out, across
// every v1 contract it grants against.
//
// Candidates come from three places: the named v1 registration controllers, the
// handoff contracts recorded in each deployment namespace on this chain (so a
// superseded deployment's instances are not left authorized), and a scan of each
// surface's controller events that catches addresses no local artifact describes.
//
// What a discovered address means differs by surface. On the BaseRegistrar the
// freeze bans all v1 minting, so every controller the active deployment did not
// authorize is revoked. On the reverse registrars only this tooling's own forwarders
// are in remit: a discovered address is claimed only when it reports forwarding to
// that registrar, and everything else — the official registrar controllers, which set
// reverse records during registration — is reported and left alone, since revoking
// them would break unrelated v1 behaviour.
//
// The active namespace's handoff contracts are read directly rather than through the
// namespace scan, so a namespace naming or chain-id mismatch can only ever cause an
// under-revoke, never revoke the live deployment's own grants.
async function auditV1Controllers(
  opts: V1ControllerAuditOptions & { client: ReturnType<typeof publicClient> },
): Promise<V1ControllerAudit> {
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );
  const registrarSecurityController = loadV1Deployment(
    opts.network,
    "RegistrarSecurityController",
    opts,
  );
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;

  // Candidates are tracked per v1 surface, since a handoff contract authorized on
  // one reverse registrar has no grant to answer for on the other.
  const surfaceCandidates = new Map<string, Map<Address, string>>();
  const candidatesFor = (surface: string) => {
    let candidates = surfaceCandidates.get(surface);
    if (!candidates) {
      candidates = new Map<Address, string>();
      surfaceCandidates.set(surface, candidates);
    }
    return candidates;
  };
  // Keyed by v1 surface: a handoff contract is authorized on the surfaces its entry
  // in the map names and no others, so an address kept on the ReverseRegistrar must
  // not also be kept on the BaseRegistrar, where a grant it never needed would be
  // left standing.
  const keepAddressesBySurface = new Map<string, Set<Address>>();
  const keepOn = (surface: string, address: Address) => {
    const existing = keepAddressesBySurface.get(surface);
    if (existing) existing.add(getAddress(address));
    else keepAddressesBySurface.set(surface, new Set([getAddress(address)]));
  };
  const addCandidate = (
    map: Map<Address, string>,
    address: Address,
    name: string,
  ) => {
    const key = getAddress(address);
    if (!map.has(key)) map.set(key, name);
  };

  const registrarCandidates = candidatesFor(V1_BASE_REGISTRAR_NAME);
  for (const name of V1_REGISTRATION_CONTROLLER_NAMES) {
    const controller = loadV1Deployment(opts.network, name, opts);
    if (controller) addCandidate(registrarCandidates, controller.address, name);
  }

  // Registers a namespace's handoff contracts against every surface they hold a
  // grant on, and reports how many the namespace actually describes.
  const addNamespaceHandoffControllers = (
    namespace: string,
    isActiveNamespace: boolean,
  ) => {
    let found = 0;
    for (const name of V1_HANDOFF_CONTROLLER_NAMES) {
      const controller = maybeLoadV2Deployment(deploymentsDir, namespace, name);
      if (!controller) continue;
      found += 1;
      const label = `${name} (${namespace})`;
      for (const [surface, handoffNames] of V1_HANDOFF_CONTROLLER_ENTRIES) {
        if (handoffNames.includes(name)) {
          addCandidate(candidatesFor(surface), controller.address, label);
          if (isActiveNamespace) keepOn(surface, controller.address);
        }
      }
    }
    return found;
  };

  // The active namespace is read directly, and first so its label wins, rather than
  // waiting for the scan below to surface it: an empty keep set would mark the live
  // deployment's own grants superseded and revoke them.
  if (addNamespaceHandoffControllers(deploymentNetwork, true) === 0) {
    throw new Error(
      `no handoff contract artifacts under ${join(resolve(deploymentsDir), deploymentNetwork)}: cannot tell the active deployment's v1 authorizations from a superseded deployment's`,
    );
  }

  for (const namespace of supersededDeploymentNamespaces({
    ...opts,
    deploymentsDir,
    deploymentNetwork,
  })) {
    addNamespaceHandoffControllers(namespace, false);
  }

  const registrarRoute = await resolveRegistrarControlRoute({
    client: opts.client,
    baseRegistrar,
    registrarSecurityController,
  });
  const surfaces: Array<{
    /// Deployment name of the surface, which is how its candidates and its keep set
    /// are keyed. Distinct from `surface`, which is the label shown to an operator.
    key: string;
    surface: string;
    authority: JsonDeployment;
    target: JsonDeployment;
    revokeFunctionName: string;
    revokeArgs: (address: Address) => readonly unknown[];
    candidates: Map<Address, string>;
    events: readonly AbiEvent[];
    // Getter a discovered address must answer with this surface to be claimed as
    // this tooling's own. Absent on the BaseRegistrar, where the freeze revokes
    // every controller the active deployment did not authorize.
    backReferenceGetter?: string;
  }> = [
    {
      key: V1_BASE_REGISTRAR_NAME,
      surface: "v1 BaseRegistrar",
      authority: baseRegistrar,
      target: registrarRoute.target,
      revokeFunctionName: registrarRoute.removeFunctionName,
      revokeArgs: (address) => [address],
      candidates: registrarCandidates,
      events: [V1_CONTROLLER_ADDED_EVENT, V1_CONTROLLER_REMOVED_EVENT],
    },
  ];

  for (const name of V1_REVERSE_REGISTRAR_NAMES) {
    const reverseRegistrar = requireV1Deployment(opts.network, name, opts);
    surfaces.push({
      key: name,
      surface: `v1 ${name}`,
      authority: reverseRegistrar,
      target: reverseRegistrar,
      revokeFunctionName: "setController",
      revokeArgs: (address) => [address, false],
      candidates: candidatesFor(name),
      events: [V1_CONTROLLER_CHANGED_EVENT],
      backReferenceGetter: V1_REVERSE_REGISTRAR_BACK_REFERENCES[name],
    });
  }

  const controllers: V1ControllerState[] = [];
  for (const surface of surfaces) {
    const discovered = await discoverV1ControllerAddresses(
      opts.client,
      surface.authority.address,
      surface.events,
      opts.retryDelayMs,
    );

    // Addresses the history turned up that no artifact accounts for. Each is
    // claimed or disowned before it joins the candidate set, so the revoke pass
    // never has to guess whose grant it is.
    const unknown = [
      ...new Set(discovered.map((address) => getAddress(address))),
    ].filter((address) => !surface.candidates.has(address));
    const claimed = new Set(
      surface.backReferenceGetter
        ? await filterHandoffControllersByBackReference(
            opts.client,
            surface.authority,
            surface.backReferenceGetter,
            unknown,
          )
        : unknown,
    );
    const foreignAddresses = new Set(
      unknown.filter((address) => !claimed.has(address)),
    );
    for (const address of unknown) {
      addCandidate(
        surface.candidates,
        address,
        !surface.backReferenceGetter
          ? "unrecognized controller"
          : claimed.has(address)
            ? "handoff contract (no local artifact)"
            : "v1 controller",
      );
    }

    const entries = [...surface.candidates.entries()];
    if (entries.length === 0) continue;
    const flags = await readControllerFlags(
      opts.client,
      surface.authority,
      entries.map(([address]) => address),
    );
    entries.forEach(([address, name], index) => {
      controllers.push({
        surface: surface.surface,
        name,
        address,
        enabled: flags[index],
        keep: keepAddressesBySurface.get(surface.key)?.has(address) ?? false,
        foreign: foreignAddresses.has(address),
        target: surface.target,
        revokeFunctionName: surface.revokeFunctionName,
        revokeArgs: surface.revokeArgs(address),
      });
    });
  }

  return { controllers };
}

export async function disableV1Registrars(
  opts: V1ControllerAuditOptions & {
    privateKey?: `0x${string}`;
    impersonateOwner?: boolean;
    calldataOnly?: boolean;
    // Proceed without the reconciliation gate. Needed for a rehearsal on a chain
    // whose reconciliation cannot run, and as an operator escape hatch.
    skipPreconditions?: boolean;
    // How old the reconciliation pass may be, in blocks. Roughly a day by default.
    maxReconcileAgeBlocks?: string;
  },
) {
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);

  // This is the irreversible step: once v1 registration is frozen, a name that
  // pre-migration missed cannot be picked up by re-running it. So it will not run
  // until the reconciliation that proves nothing was missed has passed.
  if (!opts.skipPreconditions) {
    const deploymentsDir = resolve(
      opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
    );
    const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
    const failure = await checkPrecondition({
      record: readVerification(
        deploymentsDir,
        deploymentNetwork,
        PRECONDITION_RECONCILE,
      ),
      chainId: chain.id,
      currentBlock: await client.getBlockNumber(),
      // Proves the recorded block belongs to the chain about to be frozen. A
      // reconciliation run on a fork reports this chain's id, and the freeze cannot
      // be undone, so the record has to name a block this chain actually has.
      canonicalBlockHash: async (blockNumber) => {
        try {
          return (await client.getBlock({ blockNumber })).hash;
        } catch {
          return null;
        }
      },
      // A pass says the chain looked complete at the block it observed. Names keep
      // being registered on v1 until the freeze, so a pass from long ago says
      // nothing about now — re-run it rather than freezing on stale evidence.
      //
      // A count of zero means zero tolerance, not "unbounded": an operator tightening
      // the gate must not get the opposite of what they asked for. Lifting the bound
      // takes the explicit word.
      maxAgeBlocks:
        opts.maxReconcileAgeBlocks === RECONCILE_AGE_UNBOUNDED
          ? undefined
          : BigInt(parseNumber(opts.maxReconcileAgeBlocks, 7200)),
      // The pass has to be for the registry this deployment seeds, not whatever
      // `--registry` a reconciliation happened to be pointed at.
      expectedRegistry: getAddress(
        loadV2Deployment(deploymentsDir, deploymentNetwork, "ETHRegistry")
          .address,
      ),
      // A rehearsal freezes the fork it reconciled, so its own pass is the right
      // evidence there; a live freeze still refuses one taken on a simulated node.
      targetSimulated:
        (await describeSimulatedEndpoint(client, opts.rpcUrl)) !== null,
    });
    if (failure) {
      throw new Error(
        `refusing to freeze v1 registrations: ${describePreconditionFailure(
          PRECONDITION_RECONCILE,
          failure,
        )}`,
      );
    }
    console.log(`precondition satisfied: ${PRECONDITION_RECONCILE}`);
  }

  const audit = await auditV1Controllers({ ...opts, client });

  for (const controller of audit.controllers) {
    const { enabled, keep, foreign } = controller;
    if (enabled && foreign) {
      console.log(
        `leaving v1-owned controller: ${describeV1Controller(controller)}`,
      );
    } else if (enabled && keep) {
      console.log(
        `keeping active deployment grant: ${describeV1Controller(controller)}`,
      );
    } else if (!enabled) {
      console.log(`already revoked: ${describeV1Controller(controller)}`);
    }
  }

  const toRemove = v1ControllersToRemove(audit);
  if (toRemove.length === 0) {
    console.log("no superseded v1 authorizations left to revoke");
    return;
  }

  // Surfaces are gated by different owners, so resolve one signing wallet per gate.
  const wallets = new Map<Address, ReturnType<typeof walletClient>>();
  const walletForGate = async (gate: JsonDeployment, ownerLabel: string) => {
    const key = getAddress(gate.address);
    const existing = wallets.get(key);
    if (existing) return existing;
    const { wallet } = await resolveOwnerGatedWallet({
      client,
      chain,
      rpcUrl: opts.rpcUrl,
      provider: opts.provider,
      gate,
      ownerLabel,
      privateKey: opts.privateKey,
      impersonateOwner: opts.impersonateOwner,
    });
    wallets.set(key, wallet);
    return wallet;
  };

  for (const controller of toRemove) {
    const { target, revokeFunctionName, revokeArgs, surface } = controller;
    const label = describeV1Controller(controller);
    const data = encodeFunctionData({
      abi: target.abi,
      functionName: revokeFunctionName,
      args: revokeArgs,
    });
    if (opts.calldataOnly) {
      printPreparedCall(`revoke ${label}`, target.address, data);
      continue;
    }

    const wallet = await walletForGate(target, `${surface} owner`);
    const hash = await wallet.writeContract({
      address: target.address,
      abi: target.abi,
      functionName: revokeFunctionName,
      args: revokeArgs,
    });
    await waitForSuccessfulReceipt(client, hash, `revoke ${label}`);
    console.log(`revoked ${label}`);
  }
}

async function authorizeTestnetV1PremigrationRegistrar(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  registrar?: Address;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const registrar = resolveDeploymentAddress(
    opts.registrar,
    deploymentsDir,
    deploymentNetwork,
    "TestnetV1PremigrationRegistrar",
  );
  await setV1RegistrarController({
    ...opts,
    controller: registrar,
    label: "TestnetV1PremigrationRegistrar",
    enabled: true,
  });
}

async function setV1RegistrarController(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  controller: Address;
  label: string;
  enabled: boolean;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}) {
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );
  const registrarSecurityController = loadV1Deployment(
    opts.network,
    "RegistrarSecurityController",
    opts,
  );
  const current = (await client.readContract({
    address: baseRegistrar.address,
    abi: baseRegistrar.abi,
    functionName: "controllers",
    args: [opts.controller],
  })) as boolean;
  console.log(`${opts.label} v1 registrar controller enabled: ${current}`);
  if (current === opts.enabled) return;

  const route = await resolveRegistrarControlRoute({
    client,
    baseRegistrar,
    registrarSecurityController,
  });
  const functionName = opts.enabled
    ? route.addFunctionName
    : route.removeFunctionName;
  const minedIn = await sendOwnerGatedWrite({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    target: route.target,
    functionName,
    args: [opts.controller],
    ownerLabel: "v1 registrar owner",
    calldataLabel: `${opts.enabled ? "authorize" : "disable"} ${opts.label}`,
    receiptLabel: `${functionName} ${opts.label}`,
    privateKey: opts.privateKey,
    impersonateOwner: opts.impersonateOwner,
    calldataOnly: opts.calldataOnly,
  });
  if (opts.calldataOnly) return;

  const updated = await readContractAtBlock<boolean>(
    client,
    {
      address: baseRegistrar.address,
      abi: baseRegistrar.abi,
      functionName: "controllers",
      args: [opts.controller],
    },
    minedIn,
  );
  console.log(
    `${opts.label} v1 registrar controller enabled after phase: ${updated}`,
  );
  if (updated !== opts.enabled) {
    throw new Error(
      `${opts.label} v1 registrar controller did not reach expected state`,
    );
  }
}

async function activateV1Graveyard(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  graveyard?: Address;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const graveyard = resolveDeploymentAddress(
    opts.graveyard,
    deploymentsDir,
    deploymentNetwork,
    "Graveyard",
  );
  await setV1RegistrarController({
    ...opts,
    controller: graveyard,
    label: "Graveyard",
    enabled: true,
  });
}

export async function activateV1HandoffControllers(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  graveyard?: Address;
  testnetV1PremigrationRegistrar?: Address;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const testnetV1PremigrationRegistrar =
    opts.testnetV1PremigrationRegistrar ??
    maybeLoadV2Deployment(
      deploymentsDir,
      deploymentNetwork,
      "TestnetV1PremigrationRegistrar",
    )?.address;

  if (testnetV1PremigrationRegistrar) {
    await setV1RegistrarController({
      ...opts,
      controller: testnetV1PremigrationRegistrar,
      label: "TestnetV1PremigrationRegistrar",
      enabled: true,
    });
  } else {
    console.log(
      "no TestnetV1PremigrationRegistrar deployment found; skipping testnet helper authorization",
    );
  }

  await activateV1Graveyard(opts);
}

// On a chain that has already completed a migration, the v1 BaseRegistrar is
// owned by the previous deployment's ETHRenewerV1 contract, so the EOA-signed
// v1-owner controller steps cannot run. Reclaim ownership back to the v1 owner
// by routing through the prior renewer's `transferRegistrarOwnership`, signed by
// the prior renewer's own owner. No-op on a pristine chain (BaseRegistrar still
// owned by the v1 owner EOA) or once ownership is already with the v1 owner.
// Returns the prior renewer it reclaimed from, if any.
async function reclaimV1RegistrarOwnership(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  v1Owner: Address;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
}): Promise<Address | undefined> {
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );
  const currentOwner = (await client.readContract({
    address: baseRegistrar.address,
    abi: baseRegistrar.abi,
    functionName: "owner",
  })) as Address;
  if (sameAddress(currentOwner, opts.v1Owner)) return;

  const code = await client.getCode({ address: currentOwner });
  if (!code || code === "0x") {
    console.log(
      `v1 BaseRegistrar owner ${currentOwner} is an EOA other than the v1 owner; skipping reclaim`,
    );
    return;
  }

  // On a pristine chain the BaseRegistrar is owned by the live
  // RegistrarSecurityController, not a prior deployment's ETHRenewerV1. Treating
  // it as a prior renewer would move ownership to the v1 owner EOA and break the
  // controller phases, which route addController through the security controller.
  const registrarSecurityController = loadV1Deployment(
    opts.network,
    "RegistrarSecurityController",
    opts,
  );
  if (
    registrarSecurityController &&
    sameAddress(currentOwner, registrarSecurityController.address)
  ) {
    console.log(
      `v1 BaseRegistrar owner ${currentOwner} is the RegistrarSecurityController, not a prior renewer; skipping reclaim`,
    );
    return;
  }

  const gate: ContractRef = { address: currentOwner, abi: PRIOR_RENEWER_ABI };
  const { owner: priorRenewerOwner, wallet } = await resolveOwnerGatedWallet({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    gate,
    ownerLabel: "prior renewer owner",
    privateKey: opts.privateKey,
    impersonateOwner: opts.impersonateOwner,
  });
  console.log(
    `reclaiming v1 BaseRegistrar ownership from prior renewer ${currentOwner} (owner ${priorRenewerOwner}) to ${opts.v1Owner}`,
  );
  const hash = await wallet.writeContract({
    address: currentOwner,
    abi: PRIOR_RENEWER_ABI,
    functionName: "transferRegistrarOwnership",
    args: [opts.v1Owner],
  });
  const { blockNumber: minedIn } = await waitForSuccessfulReceipt(
    client,
    hash,
    "reclaim v1 BaseRegistrar ownership to v1 owner",
  );

  const updatedOwner = await readContractAtBlock<Address>(
    client,
    {
      address: baseRegistrar.address,
      abi: baseRegistrar.abi,
      functionName: "owner",
    },
    minedIn,
  );
  if (!sameAddress(updatedOwner, opts.v1Owner)) {
    throw new Error(
      `v1 BaseRegistrar ownership reclaim failed; owner is ${updatedOwner}`,
    );
  }
  return currentOwner;
}

export async function authorizeV1Renewer(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  ethRenewerV1?: Address;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const ethRenewerV1 = resolveDeploymentAddress(
    opts.ethRenewerV1,
    deploymentsDir,
    deploymentNetwork,
    "ETHRenewerV1",
  );

  await setV1RegistrarController({
    ...opts,
    controller: ethRenewerV1,
    label: "ETHRenewerV1",
    enabled: true,
  });

  return ethRenewerV1;
}

export async function activateV1RenewerAndTransferOwnership(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  ethRenewerV1?: Address;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}) {
  const ethRenewerV1 = await authorizeV1Renewer(opts);

  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );
  const registrarSecurityController = loadV1Deployment(
    opts.network,
    "RegistrarSecurityController",
    opts,
  );
  const currentOwner = (await client.readContract({
    address: baseRegistrar.address,
    abi: baseRegistrar.abi,
    functionName: "owner",
  })) as Address;
  console.log(`v1 BaseRegistrar owner: ${currentOwner}`);
  if (sameAddress(currentOwner, ethRenewerV1)) return;

  const route = await resolveRegistrarControlRoute({
    client,
    baseRegistrar,
    registrarSecurityController,
    owner: currentOwner,
  });
  const minedIn = await sendOwnerGatedWrite({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    target: route.target,
    functionName: route.transferFunctionName,
    args: [ethRenewerV1],
    ownerLabel: "v1 registrar owner",
    calldataLabel: "transfer v1 BaseRegistrar ownership to ETHRenewerV1",
    receiptLabel: "transfer v1 BaseRegistrar ownership to ETHRenewerV1",
    privateKey: opts.privateKey,
    impersonateOwner: opts.impersonateOwner,
    calldataOnly: opts.calldataOnly,
  });
  if (opts.calldataOnly) return;

  const updatedOwner = await readContractAtBlock<Address>(
    client,
    {
      address: baseRegistrar.address,
      abi: baseRegistrar.abi,
      functionName: "owner",
    },
    minedIn,
  );
  console.log(`v1 BaseRegistrar owner after phase: ${updatedOwner}`);
  if (!sameAddress(updatedOwner, ethRenewerV1)) {
    throw new Error(`unexpected v1 BaseRegistrar owner: ${updatedOwner}`);
  }
}

// Asserts the *complete* set of v1 authorizations the migration hands out — across
// the BaseRegistrar and the reverse registrars — not just the named registration
// controllers. Anything enabled that the active deployment did not authorize can mint
// or mutate v1 names and so fails the check.
export async function verifyV1RegistrarsDisabled(
  opts: V1ControllerAuditOptions & {
    // Also assert the active deployment's own grants are present. Off by default
    // because the handoff contracts are authorized across two phases: the reverse
    // adapters in phase 1, and ETHRenewerV1 with the Graveyard in phase 4. Turn it
    // on once the last of them has run.
    requireActiveGrants?: boolean;
  },
) {
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const audit = await auditV1Controllers({ ...opts, client });

  for (const controller of audit.controllers) {
    const state = controller.enabled
      ? controller.foreign
        ? "enabled (v1-owned, outside migration remit)"
        : controller.keep
          ? "enabled (authorized by active deployment)"
          : "ENABLED"
      : controller.keep
        ? "MISSING (expected to be authorized by active deployment)"
        : "disabled";
    console.log(`${describeV1Controller(controller)}: ${state}`);
  }

  const unexpected = v1ControllersToRemove(audit);
  if (unexpected.length > 0) {
    throw new Error(
      `superseded v1 authorizations still enabled: ${unexpected
        .map(describeV1Controller)
        .join(", ")}`,
    );
  }

  // Everything above is driven by the audit, so it inherits whatever the candidate
  // discovery missed: a registration controller the scan never surfaced is reported
  // as neither enabled nor disabled, and an empty candidate set and a frozen v1 read
  // the same. The named registration controllers are therefore asserted directly.
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );
  const stillEnabled: string[] = [];
  for (const name of V1_REGISTRATION_CONTROLLER_NAMES) {
    const controller = loadV1Deployment(opts.network, name, opts);
    if (!controller) continue;
    const enabled = (await client.readContract({
      address: baseRegistrar.address,
      abi: baseRegistrar.abi,
      functionName: "controllers",
      args: [controller.address],
    })) as boolean;
    console.log(
      `v1 registration controller ${name} ${controller.address}: ${enabled ? "ENABLED" : "disabled"}`,
    );
    if (enabled) stillEnabled.push(`${name} ${controller.address}`);
  }
  if (stillEnabled.length > 0) {
    throw new Error(
      `v1 registration controllers still enabled: ${stillEnabled.join(", ")}`,
    );
  }

  if (opts.requireActiveGrants) {
    // Only a contract with an artifact ever becomes a candidate, so an absent
    // artifact narrows the assertion to what happens to be on disk instead of
    // failing. Checked first: a missing adapter would otherwise read as "disabled"
    // and pass, and nothing else reports a reverse adapter that was never granted.
    const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
    const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
    const absent = V1_REQUIRED_HANDOFF_CONTROLLER_NAMES.filter(
      (name) => !maybeLoadV2Deployment(deploymentsDir, deploymentNetwork, name),
    );
    if (absent.length > 0) {
      throw new Error(
        `cannot assert the active deployment's v1 authorizations: ${deploymentNetwork} has no artifact for ${absent.join(", ")}, so their grants would go unchecked`,
      );
    }

    const missing = v1ControllersMissing(audit);
    if (missing.length > 0) {
      throw new Error(
        `active deployment authorizations missing: ${missing
          .map(describeV1Controller)
          .join(", ")}`,
      );
    }
  }
}

// Gives an address a balance of a real ERC-20 on a fork.
//
// Mainnet whitelists real USDC/DAI instead of the free-mint mocks, so every
// paid-registration smoke is skipped there and the entire ETHRegistrar payment path
// goes unexercised on the one network it matters most for. Writing the balance
// directly lets the same smokes run against the real token.
//
// Tenderly exposes a purpose-built method. On Anvil the balances mapping has to be
// located first: its slot is an implementation detail that differs per token (and
// per proxy), so candidate slots are written and read back until `balanceOf` agrees.
async function setErc20Balance(opts: {
  client: ReturnType<typeof publicClient>;
  token: Address;
  account: Address;
  amount: bigint;
  tenderly: boolean;
}): Promise<void> {
  const readBalance = async () =>
    (await opts.client.readContract({
      address: opts.token,
      abi: Artifact_MockERC20.abi,
      functionName: "balanceOf",
      args: [opts.account],
    })) as bigint;

  if (opts.tenderly) {
    await requestAny(opts.client, [
      {
        method: "tenderly_setErc20Balance",
        params: [opts.token, opts.account, `0x${opts.amount.toString(16)}`],
      },
    ]);
    if ((await readBalance()) < opts.amount) {
      throw new Error(
        `tenderly_setErc20Balance did not fund ${opts.account} with ${opts.token}`,
      );
    }
    return;
  }

  const original = await readBalance();
  const value = `0x${opts.amount.toString(16).padStart(64, "0")}` as const;
  for (let slot = 0; slot < 32; slot++) {
    const key = keccak256(
      encodeAbiParameters(
        [{ type: "address" }, { type: "uint256" }],
        [opts.account, BigInt(slot)],
      ),
    );
    const previous = (await opts.client.request({
      method: "eth_getStorageAt" as never,
      params: [opts.token, key, "latest"] as never,
    })) as `0x${string}`;
    await requestAny(opts.client, [
      { method: "anvil_setStorageAt", params: [opts.token, key, value] },
      { method: "hardhat_setStorageAt", params: [opts.token, key, value] },
    ]);
    if ((await readBalance()) === opts.amount) return;
    // Wrong slot: put back exactly what was there rather than leaving a stray write.
    await requestAny(opts.client, [
      { method: "anvil_setStorageAt", params: [opts.token, key, previous] },
      { method: "hardhat_setStorageAt", params: [opts.token, key, previous] },
    ]);
  }
  throw new Error(
    `could not locate the balances slot for ${opts.token} (balance still ${original})`,
  );
}

// Resolves a set of names through a Universal Resolver and records every answer.
// Used to capture the pre-cutover state and to re-read it afterwards, so phase 7 can
// be verified by comparison rather than by checking that resolution returns
// something non-zero.
async function captureResolutionSnapshot(opts: {
  client: ReturnType<typeof publicClient>;
  universalResolver: Address;
  names: string[];
  coinTypes?: readonly bigint[];
  textKeys?: readonly string[];
  // Ask exactly the records a previous snapshot captured, per name, instead of the
  // configured set. Verification uses this so both halves answer the same questions.
  recordsByName?: Map<string, string[]>;
}): Promise<ResolutionSnapshot> {
  const names: NameSnapshot[] = [];

  for (const name of opts.names) {
    const previous = opts.recordsByName?.get(name);
    const queries = previous
      ? queriesFromSnapshot(name, previous)
      : recordQueries(name, {
          coinTypes: opts.coinTypes,
          textKeys: opts.textKeys,
        });
    const records: Record<string, Hex | null> = {};
    let resolver: Address = zeroAddress;

    for (const query of queries) {
      try {
        const [answer, usedResolver] = (await opts.client.readContract({
          address: opts.universalResolver,
          abi: Artifact_UniversalResolverV2.abi,
          functionName: "resolve",
          args: [dnsEncodeName(name), query.call],
        })) as [Hex, Address];
        records[query.label] = answer;
        if (usedResolver) resolver = usedResolver;
      } catch {
        // A record a name does not carry reverts, which is a legitimate answer and
        // recorded as such — the comparison cares whether it *changes*.
        records[query.label] = null;
      }
    }
    names.push({ name, resolver, records });
  }

  return {
    capturedAt: new Date().toISOString(),
    chainId: await opts.client.getChainId(),
    resolverAddress: opts.universalResolver,
    names,
  };
}

// How many candidate names to probe, and how many resolvable ones to keep. The pool
// is larger than the sample because most names carry no records at all.
const RESOLUTION_CANDIDATE_POOL = 25;
const RESOLUTION_SAMPLE_SIZE = 5;

// Picks names that actually carry records, so the cutover comparison has something
// to compare. Candidates are probed with the address lookups alone rather than the
// full record set, keeping the cost proportional to the pool size rather than to the
// records per name.
//
// A name past v1's grace period is excluded even when it still resolves. Its records
// survive on v1 until someone re-registers it, but pre-migration will not reserve it
// — it is not claimable — so after the cutover it has no v2 entry and resolves to
// nothing. That is the migration working, not a regression, and sampling such a name
// puts an expected change into the one report whose whole purpose is to show that
// nothing changed.
export async function selectResolvableNames(opts: {
  client: ReturnType<typeof publicClient>;
  universalResolver: Address;
  candidates: string[];
  limit: number;
  v1Client: ReturnType<typeof publicClient>;
  v1BaseRegistrar: JsonDeployment;
  v1Now: bigint;
}): Promise<string[]> {
  const chosen: string[] = [];
  for (const name of opts.candidates) {
    if (chosen.length >= opts.limit) break;
    const label = name.replace(/\.eth$/, "");
    const expiry = (await opts.v1Client.readContract({
      address: opts.v1BaseRegistrar.address,
      abi: opts.v1BaseRegistrar.abi,
      functionName: "nameExpires",
      args: [labelId(label)],
    })) as bigint;
    if (!isClaimableOnV1(expiry, opts.v1Now)) continue;
    const probe = await captureResolutionSnapshot({
      client: opts.client,
      universalResolver: opts.universalResolver,
      names: [name],
      coinTypes: [],
      textKeys: [],
    });
    if (snapshotCarriesRecords(probe)) chosen.push(name);
  }
  return chosen;
}

export async function snapshotResolution(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  names: string;
  universalResolver?: Address;
  outFile: string;
  coinTypes?: string;
  textKeys?: string;
}) {
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const names = opts.names
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0) throw new Error("no names given to snapshot");

  const snapshot = await captureResolutionSnapshot({
    client,
    universalResolver:
      opts.universalResolver ?? DEPLOYED_UNIVERSAL_RESOLVER_PROXY,
    names,
    coinTypes: opts.coinTypes
      ? opts.coinTypes.split(",").map((value) => BigInt(value.trim()))
      : undefined,
    textKeys: opts.textKeys
      ? opts.textKeys.split(",").map((value) => value.trim())
      : undefined,
  });

  writeFileSync(opts.outFile, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  const recordCount = snapshot.names.reduce(
    (total, entry) => total + Object.keys(entry.records).length,
    0,
  );
  console.log(
    `captured ${snapshot.names.length} name(s), ${recordCount} record(s) -> ${opts.outFile}`,
  );
  return snapshot;
}

/// The labels, among the `.eth` names given, whose v1 registration has outlived its
/// v2 term — the v1 expiry plus the bonus period — at the latest block. A label whose
/// expiry cannot be read is left out, so its changes still count against the cutover.
async function lapsedEthLabels(
  client: ReturnType<typeof publicClient>,
  names: readonly string[],
  opts: V1DeploymentOptions & {
    network: MigrationNetwork;
    bonusPeriodDays?: string;
    v1BaseRegistrar?: Address;
  },
): Promise<Set<string>> {
  const lapsed = new Set<string>();
  const labels = new Set(
    names
      .map(ethSecondLevelLabel)
      .filter((label): label is string => label !== undefined),
  );
  if (labels.size === 0) return lapsed;
  const registrar =
    opts.v1BaseRegistrar ??
    requireV1Deployment(opts.network, V1_BASE_REGISTRAR_NAME, opts).address;
  const bonusPeriodSeconds =
    BigInt(parseNumber(opts.bonusPeriodDays, DEFAULT_BONUS_PERIOD_DAYS)) *
    SEC_PER_DAY;
  const now = (await client.getBlock()).timestamp;
  for (const label of labels) {
    try {
      const expiry = (await client.readContract({
        address: registrar,
        abi: BaseRegistrarFragments.nameExpires,
        functionName: "nameExpires",
        args: [labelId(label)],
      })) as bigint;
      // A name never registered on v1 has no v1 term to outlive.
      if (
        expiry > 0n &&
        bonusAdjustedExpiry(expiry, bonusPeriodSeconds) <= now
      ) {
        lapsed.add(label);
      }
    } catch (error) {
      console.log(
        `could not read the v1 expiry of ${label}.eth (${errorMessageChain(error)[0]}); its changes count against the cutover`,
      );
    }
  }
  return lapsed;
}

export async function verifyResolution(
  opts: V1DeploymentOptions & {
    network: MigrationNetwork;
    rpcUrl: string;
    chainId?: string;
    provider?: RpcProvider;
    snapshotFile: string;
    universalResolver?: Address;
    reportOnly?: boolean;
    bonusPeriodDays?: string;
    v1BaseRegistrar?: Address;
  },
) {
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const before = JSON.parse(
    readFileSync(opts.snapshotFile, "utf8"),
  ) as ResolutionSnapshot;

  const after = await captureResolutionSnapshot({
    client,
    universalResolver:
      opts.universalResolver ??
      (before.resolverAddress as Address) ??
      DEPLOYED_UNIVERSAL_RESOLVER_PROXY,
    names: before.names.map((entry) => entry.name),
    // Re-ask exactly the questions the snapshot answered. Falling back to the
    // defaults would compare a different record set: anything captured under custom
    // coin types or text keys would be absent here and read as a revert.
    recordsByName: new Map(
      before.names.map((entry) => [entry.name, Object.keys(entry.records)]),
    ),
  });

  // A snapshot in which nothing resolved compares equal to another in which nothing
  // resolved, so an empty capture reports the cutover as unchanged having examined no
  // record at all. The rehearsal already refuses this; the command an operator runs
  // against mainnet has to as well.
  if (!snapshotCarriesRecords(before)) {
    throw new Error(
      `${opts.snapshotFile} holds no resolved records, so comparing against it proves nothing about the cutover; re-take it against a resolver that answers`,
    );
  }

  const differences = diffResolutionSnapshots(before, after);
  console.log(
    `compared ${before.names.length} name(s) against ${opts.snapshotFile}`,
  );
  if (differences.length === 0) {
    console.log("resolution unchanged across the cutover");
    return differences;
  }

  // Records that only start resolving are reported but do not fail the check: a name
  // the old resolver path could not see answers once the cutover points at it.
  const gained = differences.filter((difference) => !isRegression(difference));
  if (gained.length > 0) {
    const names = [...new Set(gained.map((difference) => difference.name))];
    console.log(
      `now resolving after the cutover: ${gained.length} record(s) on ${names.length} name(s): ${names.join(", ")}`,
    );
  }
  // A `.eth` name whose v2 term has run out stops resolving at the cutover by design:
  // v2 answers only for a live registration, while v1's registry keeps an expired
  // name's record. The term comes from the v1 expiry rather than from v2, so a live
  // name missing from v2 still counts against the cutover.
  const regressions = differences.filter(isRegression);
  const { lapsed, broken } = partitionLapsed(
    regressions,
    await lapsedEthLabels(
      client,
      regressions.map((difference) => difference.name),
      opts,
    ),
  );
  if (lapsed.length > 0) {
    const names = [...new Set(lapsed.map((difference) => difference.name))];
    console.log(
      `stopped resolving with a lapsed .eth registration: ${lapsed.length} record(s) on ${names.length} name(s): ${names.join(", ")}`,
    );
  }
  for (const difference of broken) {
    console.error(describeDifference(difference));
  }
  if (broken.length > 0 && !opts.reportOnly) {
    throw new Error(
      `resolution changed across the cutover for ${broken.length} record(s)`,
    );
  }
  if (broken.length === 0) {
    console.log(
      "no record of a live name stopped resolving or changed across the cutover",
    );
  }
  return differences;
}

// Name of the reconciliation gate, shared by the check that records it and the
// phase that requires it.
/// Lifts the freshness bound on a recorded pass. Spelled as a word so that no
/// numeric value can turn the bound off by accident.
const RECONCILE_AGE_UNBOUNDED = "none";

const PRECONDITION_RECONCILE = "premigration-reconcile";

const EAC_ROLES_CHANGED_EVENT = parseAbiItem(
  "event EACRolesChanged(uint256 indexed resource, address indexed account, uint256 previousRoles, uint256 newRoles)",
);

// Registries whose role matrix is audited, and the contracts expected to hold roles
// on each. Derived from the deploy scripts rather than from the README table, which
// documents contracts that are never deployed and omits grants that are.
const AUDITED_REGISTRIES = ["RootRegistry", "ETHRegistry"] as const;

/// Points in the migration the v2 role audit checks against, in order: before phase 6,
/// after it, after the deployer hands the registries over, and after DNSRegistrarV2
/// replaces TemporaryDNSRegistrar.
export const ROLE_AUDIT_STAGES = [
  "pre-handoff",
  "post-handoff",
  "post-registry-handover",
  "post-dns-registrar-switch",
] as const;
export type RoleAuditStage = (typeof ROLE_AUDIT_STAGES)[number];

const DEPLOYER_STAGES: RoleAuditStage[] = ["pre-handoff", "post-handoff"];
const HANDED_OVER_STAGES: RoleAuditStage[] = [
  "post-registry-handover",
  "post-dns-registrar-switch",
];
const REGISTRAR_STAGES: RoleAuditStage[] = [
  "post-handoff",
  "post-registry-handover",
  "post-dns-registrar-switch",
];
const TEMPORARY_REGISTRAR_STAGES: RoleAuditStage[] = [
  "pre-handoff",
  "post-handoff",
  "post-registry-handover",
];

// Root-scope grants each deploy script makes, keyed by the registry they land on.
// `deployer` is the constructor's initial role holder; the rest are explicit grants.
//
// Expectations are the bitmaps as granted, not as effective. An admin bit does not
// add the regular role to what an account *holds* — `withAdminRolesApplied` governs
// what an account may grant or revoke for others
// (`EnhancedAccessControl._getSettableRoles`), not `roles()`. The distinction is
// worth stating because it is not a privilege boundary: an account holding
// REGISTRAR_ADMIN can grant itself REGISTRAR at any time, which is exactly what the
// devnet fixture does. Treat an admin bit as implying the regular one when reasoning
// about authority, while still auditing the two separately.
const EXPECTED_ROOT_ROLES: Record<
  (typeof AUDITED_REGISTRIES)[number],
  Array<{
    deployment: string;
    roles: bigint;
    // The stages the grant is expected at; unset means every stage.
    stages?: RoleAuditStage[];
  }>
> = {
  RootRegistry: [
    {
      deployment: "@deployer",
      roles: DEPLOYMENT_ROLES.ROOT_REGISTRY_ROOT,
      stages: DEPLOYER_STAGES,
    },
    { deployment: "@owner", roles: DEPLOYMENT_ROLES.ROOT_REGISTRY_MANAGER },
    {
      deployment: "TemporaryDNSRegistrar",
      roles: DEPLOYMENT_ROLES.TEMPORARY_DNS_REGISTRAR_ROOT,
      stages: TEMPORARY_REGISTRAR_STAGES,
    },
    {
      deployment: "DNSRegistrarV2",
      roles: DEPLOYMENT_ROLES.DNS_REGISTRAR_ROOT,
    },
    // The handover gives the owner every safe root role with its admin role.
    {
      deployment: "@owner",
      roles: DEPLOYMENT_ROLES.REGISTRY_OWNER_ROOT,
      stages: HANDED_OVER_STAGES,
    },
  ],
  ETHRegistry: [
    // The handover gives the owner every safe root role with its admin role, and
    // drops the deployer's. None of them reaches a name, so .eth names stay
    // emancipated.
    {
      deployment: "@deployer",
      roles: DEPLOYMENT_ROLES.ETH_REGISTRY_ROOT,
      stages: DEPLOYER_STAGES,
    },
    { deployment: "@owner", roles: DEPLOYMENT_ROLES.ETH_REGISTRY_MANAGER },
    {
      deployment: "@owner",
      roles: DEPLOYMENT_ROLES.REGISTRY_OWNER_ROOT,
      stages: HANDED_OVER_STAGES,
    },
    // Phase 1 defers the ETHRegistrar and migration controller grants and phase 6
    // makes them, while BatchRegistrar seeds pre-migration reservations until phase 6
    // strips its roles. What each should hold therefore depends on which side of the
    // handoff the audit runs.
    {
      deployment: "ETHRegistrar",
      roles: DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT,
      stages: REGISTRAR_STAGES,
    },
    {
      deployment: "BatchRegistrar",
      roles: DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT,
      stages: ["pre-handoff"],
    },
    { deployment: "ETHRenewerV1", roles: DEPLOYMENT_ROLES.ETH_RENEWER_V1_ROOT },
    {
      deployment: "UnlockedMigrationController",
      roles: DEPLOYMENT_ROLES.MIGRATION_CONTROLLER_ROOT,
      stages: REGISTRAR_STAGES,
    },
    {
      deployment: "LockedMigrationController",
      roles: DEPLOYMENT_ROLES.MIGRATION_CONTROLLER_ROOT,
      stages: REGISTRAR_STAGES,
    },
    {
      deployment: "TestnetV1PremigrationRegistrar",
      roles: DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT,
    },
    {
      deployment: "FastETHRegistrar",
      roles: DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT,
    },
    {
      deployment: "MockPremigrator",
      roles: DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT,
    },
  ],
};

// Token-scoped grants the deploy scripts make, keyed by the registry they land on.
// `register` grants its role bitmap to the new owner at the *token's* resource, not
// at the root, so none of these appear in a root-only audit.
//
// Only RootRegistry is audited this way. Its token set is the TLDs the deployment
// creates, so an unexpected scoped grant there means something. ETHRegistry's token
// set is the whole namespace — every registered name grants its owner roles at its
// own resource — so its scoped grants are not read at all (see
// `NAMESPACE_REGISTRIES`).
const EXPECTED_TOKEN_ROLES: Record<
  (typeof AUDITED_REGISTRIES)[number],
  Array<{
    label: string;
    deployment: string;
    roles: bigint;
    stages?: RoleAuditStage[];
  }>
> = {
  RootRegistry: [
    // 01_ETHRegistry.ts and 01_ReverseMirror.ts register `eth` and `reverse` to the
    // deployer with every role. The handover transfers both tokens to the name
    // owner, and the roles on each entry move with it.
    ...HANDED_OVER_ROOT_NAMES.flatMap((label) => [
      {
        label,
        deployment: "@deployer",
        roles: DEPLOYMENT_ROLES.ROOT_NAME_TOKEN,
        stages: DEPLOYER_STAGES,
      },
      {
        label,
        deployment: "@nameOwner",
        roles: DEPLOYMENT_ROLES.ROOT_NAME_TOKEN,
        stages: HANDED_OVER_STAGES,
      },
    ]),
  ],
  ETHRegistry: [],
};

// Every (resource, account) a role has ever been granted at on a registry. Used only
// to decide who to ask about — what they actually hold is read live, because expiry
// and re-registration change effective authority without emitting anything.
//
// The resource is kept rather than discarded: a grant scoped to a token is invisible
// at the root, so dropping it here is what let a scoped privilege go unexamined.
async function discoverRoleGrants(
  client: ReturnType<typeof publicClient>,
  registry: Address,
  fromBlock: bigint,
): Promise<Array<{ resource: bigint; account: Address }>> {
  const toBlock = await client.getBlockNumber();
  const logs = await readEventLogs(client, {
    address: registry,
    event: EAC_ROLES_CHANGED_EVENT,
    fromBlock,
    toBlock,
  });
  const grants = new Map<string, { resource: bigint; account: Address }>();
  for (const log of logs) {
    const args = log.args as { resource?: bigint; account?: Address };
    if (!args.account || args.resource === undefined) continue;
    const account = getAddress(args.account);
    grants.set(`${args.resource}|${account.toLowerCase()}`, {
      resource: args.resource,
      account,
    });
  }
  return [...grants.values()];
}

export async function verifyV2Roles(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  deployer?: Address;
  owner?: Address;
  nameOwner?: Address;
  fromBlock?: string;
  reportOnly?: boolean;
  // The point in the migration to audit against; after phase 6 by default.
  stage?: RoleAuditStage;
}) {
  const stage = opts.stage ?? "post-handoff";
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);

  // The owner the namespace was deployed with, which is what every grant to it was
  // made against. The network's configured default is only a guess where no
  // deployment record names one: on live Sepolia it is a local test account.
  const owner =
    opts.owner ??
    deploymentOwner(deploymentsDir, deploymentNetwork) ??
    NETWORKS[opts.network].defaultOwner;
  const nameOwner =
    opts.nameOwner ?? NETWORKS[opts.network].defaultNameOwner ?? owner;
  // Falling back to the owner here made the audit compare every constructor grant
  // against the wrong address: on a live deployment the deployer and the owner
  // differ, so the real deployer was reported as unexpected and the owner as missing
  // the roles it never had. The deploy transaction recorded in the namespace names
  // the deployer; where no record carries one, say so rather than guess.
  const deployer =
    opts.deployer ?? namespaceDeployer(deploymentsDir, deploymentNetwork);
  if (!deployer) {
    throw new Error(
      `cannot determine the deployer for ${deploymentNetwork}: no deployment record carries its deploy transaction. Pass --deployer.`,
    );
  }

  console.log(`auditing the ${stage} role matrix`);
  const map = await readRoleMap({
    client,
    chainId: chain.id,
    network: opts.network,
    deploymentsDir,
    deploymentNetwork,
    deployer,
    owner,
    nameOwner,
    fromBlock:
      opts.fromBlock !== undefined ? BigInt(opts.fromBlock) : undefined,
  });

  const holders: RoleHolder[] = [];
  const expectations: RoleExpectation[] = [];
  for (const registryName of AUDITED_REGISTRIES) {
    const registry = maybeLoadV2Deployment(
      deploymentsDir,
      deploymentNetwork,
      registryName,
    );
    if (!registry) continue;

    const resolveAccount = (deployment: string): Address | undefined => {
      if (deployment === "@deployer") return deployer;
      if (deployment === "@owner") return owner;
      if (deployment === "@nameOwner") return nameOwner;
      return maybeLoadV2Deployment(
        deploymentsDir,
        deploymentNetwork,
        deployment,
      )?.address;
    };

    // A grant limited to other stages is expected to be absent here, so it is
    // reported if held rather than simply not being checked. A contract this
    // deployment does not include simply has no expectation; the reads still report
    // it if it somehow holds roles.
    const expected = [
      ...EXPECTED_ROOT_ROLES[registryName].map((entry) => ({
        ...entry,
        scope: "root",
      })),
      ...EXPECTED_TOKEN_ROLES[registryName].map((entry) => ({
        ...entry,
        scope: entry.label,
      })),
    ];
    for (const entry of expected) {
      if (entry.stages && !entry.stages.includes(stage)) continue;
      const address = resolveAccount(entry.deployment);
      if (!address) continue;
      expectations.push({
        contract: registryName,
        scope: entry.scope,
        account: getAddress(address),
        roles: entry.roles,
      });
    }

    if (registryName === "RootRegistry") {
      for (const name of ["TemporaryDNSRegistrar", "DNSRegistrarV2"]) {
        expectations.push(
          ...(await syncedTLDExpectations({
            client,
            registry,
            dnsRegistrar: maybeLoadV2Deployment(
              deploymentsDir,
              deploymentNetwork,
              name,
            ),
            fromBlock:
              opts.fromBlock !== undefined ? BigInt(opts.fromBlock) : undefined,
          })),
        );
      }
    }

    for (const holding of map.holdings) {
      if (!sameAddress(holding.contract.address, registry.address)) continue;
      holders.push({
        contract: registryName,
        address: registry.address,
        scope:
          holding.resource === ROOT_RESOURCE
            ? "root"
            : (holding.entry ?? `resource ${holding.resource}`),
        account: holding.holder.address,
        roles: holding.roles,
      });
    }
  }

  for (const holder of holders) {
    console.log(
      `${holder.contract} [${holder.scope}] ${holder.account}: ${describeRoleBitmap(holder.roles)}`,
    );
  }

  const findings = diffRoleMatrix(holders, expectations);
  const proxyFindings = proxyUpgraderFindings(
    map.control,
    deploymentsDir,
    deploymentNetwork,
    owner,
  );
  const described = [...findings.map(describeRoleFinding), ...proxyFindings];
  // Written before the verdict, so a failed audit still leaves the state it found.
  const docPath = writeRolesMarkdown(
    { ...map, audit: { stage, findings: described } },
    deploymentsDir,
    deploymentNetwork,
  );
  console.log(`role mapping: ${docPath}`);

  if (described.length === 0) {
    console.log(`role audit passed: ${holders.length} holder(s) as expected`);
    return findings;
  }

  for (const line of described) {
    console.error(line);
  }
  if (!opts.reportOnly) {
    throw new Error(`role audit failed: ${described.length} finding(s)`);
  }
  return findings;
}

/// The TLD grants the namespace's DNS registrar has made on the root registry.
/// Anyone may sync a TLD, and each sync registers it to the registrar's token owner
/// with every role at the TLD's own resource, so those grants are expected for
/// whichever TLDs have been synced so far.
async function syncedTLDExpectations(opts: {
  client: ReturnType<typeof publicClient>;
  registry: JsonDeployment;
  dnsRegistrar: JsonDeployment | null;
  fromBlock?: bigint;
}): Promise<RoleExpectation[]> {
  const { client, registry, dnsRegistrar } = opts;
  if (!dnsRegistrar?.address) return [];
  const logs = await readEventLogs(client, {
    address: getAddress(registry.address),
    event: LABEL_REGISTERED_EVENT,
    args: { sender: dnsRegistrar.address },
    fromBlock:
      opts.fromBlock ?? BigInt(deploymentBlockNumber(dnsRegistrar) ?? 0),
    toBlock: await client.getBlockNumber(),
  });
  if (logs.length === 0) return [];
  const tokenOwner = (await client.readContract({
    address: getAddress(dnsRegistrar.address),
    abi: parseAbi(["function TOKEN_OWNER() view returns (address)"]),
    functionName: "TOKEN_OWNER",
  })) as Address;
  return logs.map((log) => ({
    contract: "RootRegistry",
    scope: (log.args as { label: string }).label,
    account: getAddress(tokenOwner),
    roles: DEPLOYMENT_ROLES.ROOT_NAME_TOKEN,
  }));
}

/// Whoever can upgrade a proxied contract controls it, so every contract the
/// namespace deployed behind a proxy must be upgradeable by the owner alone. The
/// upgrader is the ERC-1967 admin where the proxy keeps one, else the contract's
/// `owner()`.
function proxyUpgraderFindings(
  control: ContractControl[],
  deploymentsDir: string,
  deploymentNetwork: string,
  owner: Address,
): string[] {
  const records = readNamespaceRecords(deploymentsDir, deploymentNetwork);
  const findings: string[] = [];
  for (const [name, { address }] of records) {
    if (!records.has(`${name}_Proxy`) || !address) continue;
    const entry = control.find(({ contract }) =>
      sameAddress(contract.address, address),
    );
    const upgrader = (entry?.proxyAdmin ?? entry?.owner)?.address;
    if (!upgrader || !sameAddress(upgrader, owner)) {
      findings.push(
        `${name} (${address}) can be upgraded by ${upgrader ?? "no readable account"}, not the owner ${owner}`,
      );
    }
  }
  return findings;
}

/// The account that sent a namespace's registry deploys, read from their deployment
/// records; undefined when no record carries its deploy transaction.
function namespaceDeployer(
  deploymentsDir: string,
  deploymentNetwork: string,
): Address | undefined {
  return AUDITED_REGISTRIES.map((name) =>
    maybeLoadV2Deployment(deploymentsDir, deploymentNetwork, name),
  )
    .map((record) => record && deploymentOrigin(record))
    .find((address): address is Address => address !== undefined);
}

// Registries whose per-name roles belong to the names' owners rather than to anyone
// administering the deployment, so the role mapping leaves them out.
const NAMESPACE_REGISTRIES = new Set(["ETHRegistry"]);
const LABEL_REGISTERED_EVENT = parseAbiItem(
  "event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)",
);
const ERC1967_ADMIN_SLOT =
  "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
// People-facing names for accounts a deployment's config only knows by role.
const ACCOUNT_NAMES: Record<string, string> = {
  [MAINNET_DAO.toLowerCase()]: "ENS DAO timelock",
  [rockethConfig.accounts.securityCouncil.mainnet.toLowerCase()]:
    "ENS Security Council Safe",
  [rockethConfig.accounts.nameOwner.mainnet.toLowerCase()]:
    "ENS DAO name owner",
};
type RockethAccountName = keyof typeof rockethConfig.accounts;

// The address a named account in rocketh/config.ts resolves to for an environment,
// following aliases; undefined where it is a local signer index.
function configuredAccount(
  name: RockethAccountName,
  environment: string,
): Address | undefined {
  const spec = rockethConfig.accounts[name] as Record<string, unknown>;
  const value = spec[environment] ?? spec.default;
  if (typeof value !== "string") return undefined;
  if (isAddress(value)) return getAddress(value);
  return value in rockethConfig.accounts
    ? configuredAccount(value as RockethAccountName, environment)
    : undefined;
}

/// Reads who controls every contract of a deployment namespace: the roles each
/// account holds on it now, its `owner()` and ERC-1967 proxy admin, and whether a
/// registry is emancipated. Accounts are named by the role the deploy config gives
/// them, and by a people-facing name where one is known, so the result reads the
/// same on any network.
///
/// Role holders are found from each contract's role-change events and their roles
/// read live. A grant scoped to an entry survives in storage after the entry
/// expires or is registered again, but the registry no longer consults the
/// resource it sits at, so such a grant carries no authority and is left out.
async function readRoleMap(opts: {
  client: ReturnType<typeof publicClient>;
  chainId: number;
  network: MigrationNetwork;
  deploymentsDir: string;
  deploymentNetwork: string;
  deployer: Address;
  owner: Address;
  nameOwner?: Address;
  /// Where every event scan starts; each contract's deploy block by default.
  fromBlock?: bigint;
}): Promise<RoleMap> {
  const { client } = opts;
  const environment = NETWORKS[opts.network].environment;
  const namespaceDir = join(opts.deploymentsDir, opts.deploymentNetwork);
  const deployments = readdirSync(namespaceDir)
    .filter((file) => file.endsWith(".json") && !file.startsWith("."))
    .map((file) => {
      const record = JSON.parse(
        readFileSync(join(namespaceDir, file), "utf-8"),
      ) as JsonDeployment & {
        contractName?: string;
        receipt?: { blockNumber?: string | number };
      };
      return {
        name: file.slice(0, -".json".length),
        address: record.address ? getAddress(record.address) : undefined,
        abi: record.abi ?? [],
        contractName: record.contractName ?? file.slice(0, -".json".length),
        deployBlock:
          opts.fromBlock ??
          (record.receipt?.blockNumber !== undefined
            ? BigInt(record.receipt.blockNumber)
            : 0n),
      };
    })
    .filter(
      (d): d is typeof d & { address: Address } => d.address !== undefined,
    );
  // Each address is read once, through the first record naming it, so a proxy's own
  // record, with the implementation's functions, goes before its proxy artifact.
  const names = new Set(deployments.map((d) => d.name));
  deployments.sort(
    (a, b) =>
      Number(isProxyArtifact(a.name, names)) -
        Number(isProxyArtifact(b.name, names)) || a.name.localeCompare(b.name),
  );
  const hasFunction = (abi: readonly unknown[], name: string) =>
    abi.some(
      (item) =>
        (item as { type?: string; name?: string }).type === "function" &&
        (item as { name?: string }).name === name,
    );

  const accounts: Labelled[] = [];
  const addAccount = (label: string, address: Address | undefined) => {
    if (!address) return;
    accounts.push({ label, address: getAddress(address) });
    const name = ACCOUNT_NAMES[address.toLowerCase()];
    if (name) accounts.push({ label: name, address: getAddress(address) });
  };
  addAccount("deployer", opts.deployer);
  addAccount("owner", opts.owner);
  addAccount("nameOwner", opts.nameOwner);
  addAccount(
    "security council",
    configuredAccount("securityCouncil", environment),
  );
  addAccount("v1 owner", configuredAccount("v1Owner", environment));
  addAccount(
    "UniversalResolver (top proxy)",
    DEPLOYED_UNIVERSAL_RESOLVER_PROXY,
  );
  const label = addressLabels(deployments, accounts);

  const holdings: RoleHolding[] = [];
  const control: ContractControl[] = [];
  const seen = new Set<string>();
  for (const deployment of deployments) {
    if (seen.has(deployment.address.toLowerCase())) continue;
    seen.add(deployment.address.toLowerCase());
    const contract = labelled(label, deployment.address);
    // A registry with many grants takes thousands of reads; one the provider
    // refuses for a passing reason is asked again rather than ending the audit.
    const read = (functionName: string, args: readonly unknown[] = []) =>
      readUntilComplete(
        () =>
          client.readContract({
            address: deployment.address,
            abi: deployment.abi,
            functionName,
            args,
          } as never) as Promise<unknown>,
        () => undefined,
      );

    if (hasFunction(deployment.abi, "roles")) {
      const isNamespace = NAMESPACE_REGISTRIES.has(deployment.name);
      const isRegistry = hasFunction(deployment.abi, "getResource");
      // The entries a registry registered, by the resource their roles sit at now.
      const entries = new Map<string, string>();
      if (isRegistry && !isNamespace) {
        const registered = await readEventLogs(client, {
          address: deployment.address,
          event: LABEL_REGISTERED_EVENT,
          fromBlock: deployment.deployBlock,
          toBlock: await client.getBlockNumber(),
        });
        for (const log of registered) {
          const { tokenId, label: entry } = log.args as {
            tokenId: bigint;
            label: string;
          };
          const resource = (await read("getResource", [tokenId])) as bigint;
          entries.set(resource.toString(), entry);
        }
      }
      let superseded = 0;
      for (const grant of await discoverRoleGrants(
        client,
        deployment.address,
        deployment.deployBlock,
      )) {
        if (grant.resource !== ROOT_RESOURCE) {
          if (isNamespace) continue;
          if (
            isRegistry &&
            ((await read("getResource", [grant.resource])) as bigint) !==
              grant.resource
          ) {
            superseded++;
            continue;
          }
        }
        const roles = (await read("roles", [
          grant.resource,
          grant.account,
        ])) as bigint;
        if (roles === 0n) continue;
        holdings.push({
          contract,
          resource: grant.resource,
          entry: entries.get(grant.resource.toString()),
          holder: labelled(label, grant.account),
          roles,
          family: roleFamily(deployment.contractName),
        });
      }
      if (superseded > 0) {
        console.log(
          `${contract.label}: ${superseded} scoped grant(s) superseded by an expiry or re-registration, so no longer reachable`,
        );
      }
    }

    const owner = hasFunction(deployment.abi, "owner")
      ? ((await read("owner").catch(() => undefined)) as Address | undefined)
      : undefined;
    const adminWord = await client.getStorageAt({
      address: deployment.address,
      slot: ERC1967_ADMIN_SLOT,
    });
    const proxyAdmin =
      adminWord && BigInt(adminWord) !== 0n
        ? getAddress(`0x${adminWord.slice(-40)}`)
        : undefined;
    const emancipated = hasFunction(deployment.abi, "isEmancipated")
      ? ((await read("isEmancipated")) as boolean)
      : undefined;
    if (owner || proxyAdmin || emancipated !== undefined) {
      control.push({
        contract,
        owner: owner && labelled(label, owner),
        proxyAdmin: proxyAdmin && labelled(label, proxyAdmin),
        emancipated,
      });
    }
  }

  return {
    network: opts.deploymentNetwork,
    chainId: opts.chainId,
    block: await client.getBlockNumber(),
    readAt: new Date().toISOString(),
    holdings,
    control,
    namespaceRegistries: [...NAMESPACE_REGISTRIES].filter((name) =>
      deployments.some((d) => d.name === name),
    ),
  };
}

const ROOT_RESOURCE = 0n;
// `ROLES.ALL` sets every role bit, regular roles in the low half and their admin
// roles in the high half.
const ANY_ROLE = ROLES.ALL;
const ANY_ADMIN_ROLE = ROLES.ALL & ~((1n << 128n) - 1n);

type RegistryAdminOptions = V1DeploymentOptions & {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  owner?: Address;
  nameOwner?: Address;
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
  calldataOnly?: boolean;
};

function registryAdminContext(opts: RegistryAdminOptions) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const registry = (name: string): ContractRef => ({
    address: loadV2Deployment(deploymentsDir, deploymentNetwork, name).address,
    abi: Artifact_PermissionedRegistry.abi,
  });
  const owner = getAddress(
    opts.owner ??
      deploymentOwner(deploymentsDir, deploymentNetwork) ??
      NETWORKS[opts.network].defaultOwner,
  );
  const nameOwner = getAddress(
    opts.nameOwner ?? NETWORKS[opts.network].defaultNameOwner ?? owner,
  );
  const read = (
    registry: ContractRef,
    functionName: string,
    args: readonly unknown[],
  ) =>
    client.readContract({
      address: registry.address,
      abi: registry.abi,
      functionName,
      args,
    } as never) as Promise<unknown>;
  const roles = async (
    registry: ContractRef,
    resource: bigint,
    account: Address,
  ) => (await read(registry, "roles", [resource, account])) as bigint;
  const assignees = async (
    registry: ContractRef,
    resource: bigint,
    roleBitmap: bigint,
  ) =>
    (
      (await read(registry, "getAssigneeCount", [resource, roleBitmap])) as [
        bigint,
        bigint,
      ]
    )[0];
  return {
    chain,
    client,
    deploymentsDir,
    deploymentNetwork,
    owner,
    nameOwner,
    rootRegistry: registry("RootRegistry"),
    ethRegistry: registry("ETHRegistry"),
    read,
    roles,
    assignees,
  };
}

type RegistryAdminContext = ReturnType<typeof registryAdminContext>;

// The batch registrars this namespace deployed, as the handover writes to them.
function handoverBatchRegistrars(ctx: RegistryAdminContext) {
  return (["BatchRegistrar", "RootBatchRegistrar"] as const).flatMap(
    (contract) => {
      const deployment = maybeLoadV2Deployment(
        ctx.deploymentsDir,
        ctx.deploymentNetwork,
        contract,
      );
      return deployment
        ? [
            {
              contract,
              ref: { address: deployment.address, abi: deployment.abi },
            },
          ]
        : [];
    },
  );
}

// The root registries earlier root replacements set aside, with the batch registrar
// each archive holds, oldest first.
function archivedRootRegistries(ctx: RegistryAdminContext) {
  return findRedeployArchives(
    ctx.deploymentsDir,
    ctx.deploymentNetwork,
    ROOT_REDEPLOY,
  ).map((archive) => {
    const batchRegistrar = maybeLoadV2Deployment(
      ctx.deploymentsDir,
      archive,
      "RootBatchRegistrar",
    );
    return {
      archive,
      rootRegistry: {
        address: loadV2Deployment(ctx.deploymentsDir, archive, "RootRegistry")
          .address,
        abi: Artifact_PermissionedRegistry.abi,
      } as ContractRef,
      batchRegistrar: batchRegistrar
        ? ({
            address: batchRegistrar.address,
            abi: batchRegistrar.abi,
          } as ContractRef)
        : undefined,
    };
  });
}

async function readOwner(ctx: RegistryAdminContext, ref: ContractRef) {
  return getAddress(
    (await ctx.client.readContract({
      address: ref.address,
      abi: ref.abi,
      functionName: "owner",
    } as never)) as Address,
  );
}

async function readRegistryHandoverState(
  ctx: RegistryAdminContext,
  deployer: Address,
): Promise<RegistryHandoverState> {
  const [
    rootNameTokens,
    ownerRootRoles,
    deployerRootRoles,
    ownerEthRegistryRoles,
    deployerEthRegistryRoles,
  ] = await Promise.all([
    Promise.all(
      HANDED_OVER_ROOT_NAMES.map(async (label) => {
        const [tokenId, holder] = (await Promise.all([
          ctx.read(ctx.rootRegistry, "getTokenId", [labelId(label)]),
          ctx.read(ctx.rootRegistry, "getOwner", [labelId(label)]),
        ])) as [bigint, Address];
        return { label, tokenId, holder: getAddress(holder) };
      }),
    ),
    ctx.roles(ctx.rootRegistry, ROOT_RESOURCE, ctx.owner),
    ctx.roles(ctx.rootRegistry, ROOT_RESOURCE, deployer),
    ctx.roles(ctx.ethRegistry, ROOT_RESOURCE, ctx.owner),
    ctx.roles(ctx.ethRegistry, ROOT_RESOURCE, deployer),
  ]);
  const batchRegistrars = await Promise.all(
    handoverBatchRegistrars(ctx).map(async ({ contract, ref }) => ({
      contract,
      owner: await readOwner(ctx, ref),
    })),
  );
  const archivedRoots = await Promise.all(
    archivedRootRegistries(ctx).map(
      async ({ archive, rootRegistry, batchRegistrar }) => {
        const [nameRoles, deployerRootRoles, batchRegistrarOwner] =
          await Promise.all([
            Promise.all(
              HANDED_OVER_ROOT_NAMES.map(async (label) => ({
                label,
                id: labelId(label),
                roles: await ctx.roles(rootRegistry, labelId(label), deployer),
              })),
            ),
            ctx.roles(rootRegistry, ROOT_RESOURCE, deployer),
            batchRegistrar ? readOwner(ctx, batchRegistrar) : undefined,
          ]);
        return {
          archive,
          nameRoles,
          deployerRootRoles,
          ...(batchRegistrarOwner ? { batchRegistrarOwner } : {}),
        };
      },
    ),
  );
  return {
    deployer,
    owner: ctx.owner,
    nameOwner: ctx.nameOwner,
    rootNameTokens,
    batchRegistrars,
    ownerRootRoles,
    deployerRootRoles,
    ownerEthRegistryRoles,
    deployerEthRegistryRoles,
    archivedRoots,
  };
}

// Checks the handed-over state from the registries' own role counts, so an account
// the plan never looked at cannot hold what nobody should.
async function assertRegistryHandoverComplete(
  ctx: RegistryAdminContext,
  deployer: Address,
) {
  const state = await readRegistryHandoverState(ctx, deployer);
  const remaining = planRegistryHandover(state);
  if (remaining.length > 0) {
    throw new Error(
      `registry handover incomplete: ${remaining.map((call) => call.label).join("; ")}`,
    );
  }
  // A role's assignee count sits in the lowest bit of its nybble, so one holder of
  // each role in a bitmap reads back as the bitmap itself. The plan being empty
  // says the name owner holds the root names' tokens and the owner the root roles.
  const failures: string[] = [];
  for (const label of HANDED_OVER_ROOT_NAMES) {
    const resource = (await ctx.read(ctx.rootRegistry, "getResource", [
      labelId(label),
    ])) as bigint;
    if (
      (await ctx.assignees(ctx.rootRegistry, resource, ANY_ROLE)) !==
        DEPLOYMENT_ROLES.ROOT_NAME_TOKEN ||
      (await ctx.roles(ctx.rootRegistry, resource, state.nameOwner)) !==
        DEPLOYMENT_ROLES.ROOT_NAME_TOKEN
    ) {
      failures.push(
        `the name owner is not the only holder of the ${label} entry's roles, or lacks some of them`,
      );
    }
  }
  // Each registry's admin roles have the owner as their only holder, and nobody
  // holds a dangerous root role, so both leave their names emancipated.
  const ownerAdmin = DEPLOYMENT_ROLES.REGISTRY_OWNER_ROOT & ANY_ADMIN_ROLE;
  for (const [label, registry] of [
    ["root registry", ctx.rootRegistry],
    [".eth registry", ctx.ethRegistry],
  ] as const) {
    if (
      (await ctx.assignees(registry, ROOT_RESOURCE, ANY_ADMIN_ROLE)) !==
        ownerAdmin ||
      ((await ctx.roles(registry, ROOT_RESOURCE, ctx.owner)) &
        DEPLOYMENT_ROLES.REGISTRY_OWNER_ROOT) !==
        DEPLOYMENT_ROLES.REGISTRY_OWNER_ROOT
    ) {
      failures.push(
        `the owner is not the only admin on the ${label}, or lacks a safe root role`,
      );
    }
    if (
      (await ctx.assignees(registry, ROOT_RESOURCE, DANGEROUS_ROOT_ROLES)) !==
        0n ||
      !(await ctx.read(registry, "isEmancipated", []))
    ) {
      failures.push(
        `the ${label} is not emancipated: an account holds a root role that reaches its names`,
      );
    }
  }
  if (failures.length > 0) {
    throw new Error(`registry handover check failed: ${failures.join("; ")}`);
  }
  console.log(
    `registry handover complete: ${state.nameOwner} holds the eth and reverse tokens and every role on their entries; ${ctx.owner} holds every safe root role on the root registry and the .eth registry; the deployer holds nothing, on ${state.archivedRoots.length} archived root registr${state.archivedRoots.length === 1 ? "y" : "ies"} either, the batch registrars have no owner, and both registries are emancipated`,
  );
}

// The deployer behind a registry admin command, and the signer that must be it.
function registryAdminDeployer(
  ctx: RegistryAdminContext,
  opts: RegistryAdminOptions & { deployer?: Address },
): Address {
  const signer = keyAddress(opts.privateKey) ?? opts.impersonateAccount;
  const deployer =
    opts.deployer ??
    signer ??
    namespaceDeployer(ctx.deploymentsDir, ctx.deploymentNetwork);
  if (!deployer) {
    throw new Error(
      `cannot determine the deployer for ${ctx.deploymentNetwork}; pass --deployer`,
    );
  }
  if (!opts.calldataOnly && signer && !sameAddress(signer, deployer)) {
    throw new Error(
      `the signer ${signer} is not the deployer ${deployer}, which holds the roles this needs`,
    );
  }
  return getAddress(deployer);
}

/// Hands the deployer's authority over the v2 registries to their final holders: the
/// `eth` token, with every role on its entry, goes to the name owner; the owner takes
/// the root registry's and the `.eth` registry's root roles; the deployer drops every
/// role it holds on them and on every archived root registry, and renounces every
/// batch registrar. Sends only what is missing, then checks the end state.
export async function handOverRegistryAdmin(
  opts: RegistryAdminOptions & { deployer?: Address },
) {
  const ctx = registryAdminContext(opts);
  const deployer = registryAdminDeployer(ctx, opts);
  const batchRegistrars = handoverBatchRegistrars(ctx);
  const targets: Record<HandoverContract, ContractRef | undefined> = {
    RootRegistry: ctx.rootRegistry,
    ETHRegistry: ctx.ethRegistry,
    BatchRegistrar: batchRegistrars.find((b) => b.contract === "BatchRegistrar")
      ?.ref,
    RootBatchRegistrar: batchRegistrars.find(
      (b) => b.contract === "RootBatchRegistrar",
    )?.ref,
  };
  const archivedRoots = archivedRootRegistries(ctx);
  const target = (call: RegistryHandoverCall) => {
    if (!call.archive) return targets[call.contract];
    const archived = archivedRoots.find((r) => r.archive === call.archive);
    return call.contract === "RootBatchRegistrar"
      ? archived?.batchRegistrar
      : call.contract === "RootRegistry"
        ? archived?.rootRegistry
        : undefined;
  };
  const calls = planRegistryHandover(
    await readRegistryHandoverState(ctx, deployer),
  );
  console.log(
    `registry handover from ${deployer} to ${ctx.owner}, eth and reverse tokens to ${ctx.nameOwner}: ${calls.length} call(s) to make`,
  );
  for (const call of calls) {
    const ref = target(call);
    if (!ref) {
      throw new Error(
        `no ${call.contract} in ${call.archive ?? "the namespace"}`,
      );
    }
    await sendAdminWrite({
      client: ctx.client,
      chain: ctx.chain,
      rpcUrl: opts.rpcUrl,
      provider: opts.provider,
      target: ref,
      functionName: call.functionName,
      args: call.args,
      receiptLabel: call.label,
      calldataLabel: call.label,
      privateKey: opts.privateKey,
      impersonateAccount: opts.impersonateAccount,
      calldataOnly: opts.calldataOnly,
    });
    if (!opts.calldataOnly) console.log(`  ${call.label}: done`);
  }
  if (opts.calldataOnly) return;
  await assertRegistryHandoverComplete(ctx, deployer);
}

// The network's directly registered names, with any value the table takes from v1
// read from it now. A name with no live v1 registration has no expiry to copy.
async function resolveDirectRegistrations(
  ctx: RegistryAdminContext,
  opts: RegistryAdminOptions & {
    directRegistrations?: readonly DirectRegistration[];
  },
): Promise<ResolvedDirectRegistration[]> {
  const entries = opts.directRegistrations ?? directRegistrations(opts.network);
  if (entries.length === 0) return [];
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );
  const ensRegistry = requireV1Deployment(opts.network, "ENSRegistry", opts);
  const now = (await ctx.client.getBlock()).timestamp;
  return Promise.all(
    entries.map(async (entry) => {
      const expiry =
        entry.expiry === "v1"
          ? ((await ctx.client.readContract({
              address: baseRegistrar.address,
              abi: BaseRegistrarFragments.nameExpires,
              functionName: "nameExpires",
              args: [labelId(entry.label)],
            })) as bigint)
          : entry.expiry;
      if (expiry <= now) {
        throw new Error(
          `${entry.label}.eth has no live v1 registration to take its expiry from`,
        );
      }
      const resolver =
        entry.resolver === "v1"
          ? ((await ctx.client.readContract({
              address: ensRegistry.address,
              abi: EnsRegistryFragments.resolver,
              functionName: "resolver",
              args: [namehash(`${entry.label}.eth`)],
            })) as Address)
          : entry.resolver;
      return {
        label: entry.label,
        owner: getAddress(entry.owner),
        resolver: getAddress(resolver),
        expiry,
      };
    }),
  );
}

async function readDirectRegistrationState(
  ctx: RegistryAdminContext,
  label: string,
): Promise<DirectRegistrationState> {
  const [state, resolver] = await Promise.all([
    ctx.read(ctx.ethRegistry, "getState", [labelId(label)]) as Promise<{
      status: number;
      expiry: bigint;
      latestOwner: Address;
    }>,
    ctx.read(ctx.ethRegistry, "getResolver", [label]) as Promise<Address>,
  ]);
  return {
    status: Number(state.status),
    latestOwner: getAddress(state.latestOwner),
    resolver: getAddress(resolver),
    expiry: state.expiry,
  };
}

/// Registers the network's directly registered names straight to their owners, with
/// every role and admin role. For each name not yet registered, the deployer grants
/// itself the `.eth` registry role the name's state needs, registers it, and revokes
/// the role again whether or not the registration succeeded. A name already
/// registered as the table says is left alone; one held any other way stops the run.
export async function registerDirectNames(
  opts: RegistryAdminOptions & {
    deployer?: Address;
    directRegistrations?: readonly DirectRegistration[];
  },
) {
  const ctx = registryAdminContext(opts);
  const deployer = registryAdminDeployer(ctx, opts);
  const write = (
    functionName: string,
    args: readonly unknown[],
    label: string,
  ) =>
    sendAdminWrite({
      client: ctx.client,
      chain: ctx.chain,
      rpcUrl: opts.rpcUrl,
      provider: opts.provider,
      target: ctx.ethRegistry,
      functionName,
      args,
      receiptLabel: label,
      calldataLabel: label,
      privateKey: opts.privateKey,
      impersonateAccount: opts.impersonateAccount,
      calldataOnly: opts.calldataOnly,
    });
  for (const entry of await resolveDirectRegistrations(ctx, opts)) {
    const standing = directRegistrationStanding(
      entry,
      await readDirectRegistrationState(ctx, entry.label),
    );
    if (standing.kind === "registered") {
      console.log(`${entry.label}.eth: already registered as the table says`);
      continue;
    }
    if (standing.kind === "conflict") throw new Error(standing.reason);
    const held =
      (await ctx.roles(ctx.ethRegistry, ROOT_RESOURCE, deployer)) &
      standing.role;
    if (held === 0n) {
      await write(
        "grantRootRoles",
        [standing.role, deployer],
        `let the deployer register ${entry.label}.eth`,
      );
    }
    try {
      await write(
        "register",
        [
          entry.label,
          entry.owner,
          zeroAddress,
          entry.resolver,
          DEPLOYMENT_ROLES.DIRECT_REGISTRATION,
          entry.expiry,
        ],
        `register ${entry.label}.eth to ${entry.owner} with every role, resolver ${entry.resolver} and expiry ${entry.expiry}`,
      );
    } finally {
      if (held === 0n) {
        await write(
          "revokeRootRoles",
          [standing.role, deployer],
          `revoke the deployer's role to register ${entry.label}.eth`,
        );
      }
    }
    if (!opts.calldataOnly) console.log(`${entry.label}.eth: registered`);
  }
  if (opts.calldataOnly) return;
  await verifyDirectNames({ ...opts, deployer });
}

/// Checks every directly registered name is registered to its owner with its
/// resolver and expiry, that the owner alone holds every role on it, and that the
/// deployer kept no role it took to register them.
export async function verifyDirectNames(
  opts: RegistryAdminOptions & {
    deployer?: Address;
    directRegistrations?: readonly DirectRegistration[];
  },
) {
  const ctx = registryAdminContext(opts);
  const failures: string[] = [];
  const entries = await resolveDirectRegistrations(ctx, opts);
  for (const entry of entries) {
    const standing = directRegistrationStanding(
      entry,
      await readDirectRegistrationState(ctx, entry.label),
    );
    if (standing.kind === "pending") {
      failures.push(`${entry.label}.eth is not registered`);
      continue;
    }
    if (standing.kind === "conflict") {
      failures.push(standing.reason);
      continue;
    }
    const resource = (await ctx.read(ctx.ethRegistry, "getResource", [
      labelId(entry.label),
    ])) as bigint;
    if (
      (await ctx.assignees(ctx.ethRegistry, resource, ANY_ROLE)) !==
        DEPLOYMENT_ROLES.DIRECT_REGISTRATION ||
      (await ctx.roles(ctx.ethRegistry, resource, entry.owner)) !==
        DEPLOYMENT_ROLES.DIRECT_REGISTRATION
    ) {
      failures.push(
        `${entry.owner} is not the only holder of every role on ${entry.label}.eth`,
      );
    }
  }
  const deployer =
    opts.deployer ??
    keyAddress(opts.privateKey) ??
    namespaceDeployer(ctx.deploymentsDir, ctx.deploymentNetwork);
  if (deployer) {
    const kept =
      (await ctx.roles(ctx.ethRegistry, ROOT_RESOURCE, deployer)) &
      (ROLES.REGISTRY.REGISTRAR | ROLES.REGISTRY.REGISTER_RESERVED);
    if (kept !== 0n) {
      failures.push(
        `the deployer still holds ${describeRoleBitmap(kept)} on the .eth registry`,
      );
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `direct registrations check failed: ${failures.join("; ")}`,
    );
  }
  console.log(
    `direct registrations: ${entries.length} name(s) registered to their owners with every role${entries.map((entry) => ` ${entry.label}.eth`).join(",")}`,
  );
}

// Compares a transaction about to be signed against the prepared one it claims to be.
//
// The owner-gated phases emit calldata that travels by hand into a Safe. Nothing
// checks that what gets signed is what was produced, and a wrong target or argument
// is invisible by inspection. This is the check that makes "verified the calldata"
// a real statement.
export async function verifyOwnerTransaction(opts: {
  file: string;
  to: string;
  data: string;
  value?: string;
  role?: string;
}) {
  const prepared = readPreparedOwnerTransactions(opts.file, opts.role);
  if (prepared.length === 0) {
    throw new Error(`No prepared owner transactions found in ${opts.file}`);
  }

  const actual = { to: opts.to, data: opts.data, value: opts.value };

  // The Safe transaction should correspond to exactly one prepared call. Reporting
  // the closest near-miss is what makes a mismatch diagnosable rather than just a
  // refusal.
  let closest: { label: string; verdict: CalldataVerdict } | null = null;
  for (const candidate of prepared) {
    const verdict = compareCalldata(
      { to: candidate.to, data: candidate.data, value: candidate.value },
      actual,
    );
    const label = preparedOwnerTransactionLabel(candidate);
    if (verdict.kind === "match") {
      console.log(`${describeVerdict(verdict)}: ${label}`);
      console.log(`  to:   ${candidate.to}`);
      console.log(`  data: ${candidate.data}`);
      return { matched: label };
    }
    // A same-target mismatch is a closer near-miss than a different-target one, so
    // it wins when reporting what went wrong.
    if (closest === null || verdict.kind !== "target-mismatch") {
      closest = { label, verdict };
    }
  }

  console.error(
    `no prepared transaction in ${opts.file} matches this one (${prepared.length} candidate(s))`,
  );
  if (closest) {
    console.error(`closest was ${closest.label}:`);
    console.error(describeVerdict(closest.verdict));
  }
  throw new Error(
    "the transaction about to be signed does not match any prepared transaction",
  );
}

// Checks that the registrar can actually take money for a name.
//
// Nothing verifies this today, and it fails quietly: the registrar is enabled, roles
// are correct, every wiring check passes — and registration still reverts because
// the price oracle rejects the payment token, or succeeds while sending the fee to an
// address nobody controls. On mainnet the tokens are real USDC/DAI, which the fork
// rehearsal skipped until now, so this had no coverage at all.
export async function verifyRegistrarEconomics(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  expectedBeneficiary?: Address;
  paymentTokens?: string;
  reportOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);

  const ethRegistrar = loadV2Deployment(
    deploymentsDir,
    deploymentNetwork,
    "ETHRegistrar",
  );
  const problems: string[] = [];

  const oracle = (await client.readContract({
    address: ethRegistrar.address,
    abi: ethRegistrar.abi,
    functionName: "rentPriceOracle",
  })) as Address;
  console.log(`ETHRegistrar rent price oracle: ${oracle}`);
  if (sameAddress(oracle, zeroAddress)) {
    problems.push("rent price oracle is the zero address");
  } else if ((await client.getCode({ address: oracle })) === undefined) {
    problems.push(`rent price oracle ${oracle} has no code`);
  }

  // Registration and renewal fees are transferred to each contract's beneficiary. A
  // zero beneficiary means every payment is burned, which no other check would
  // notice.
  const payees = [
    ethRegistrar,
    maybeLoadV2Deployment(deploymentsDir, deploymentNetwork, "ETHRenewerV1"),
  ].flatMap((deployment, index) =>
    deployment
      ? [{ name: index === 0 ? "ETHRegistrar" : "ETHRenewerV1", deployment }]
      : [],
  );
  for (const { name, deployment } of payees) {
    const beneficiary = (await client.readContract({
      address: deployment.address,
      abi: deployment.abi,
      functionName: "BENEFICIARY",
    })) as Address;
    console.log(`${name} beneficiary: ${beneficiary}`);
    if (sameAddress(beneficiary, zeroAddress)) {
      problems.push(
        `${name} beneficiary is the zero address; its fees would be burnt`,
      );
    }
    if (
      opts.expectedBeneficiary &&
      !sameAddress(beneficiary, opts.expectedBeneficiary)
    ) {
      problems.push(
        `${name} beneficiary is ${beneficiary}, expected ${opts.expectedBeneficiary}`,
      );
    }
  }

  // Every token a user is expected to be able to pay with must be accepted by the
  // oracle, and must actually quote a price.
  const tokens = (
    opts.paymentTokens
      ? opts.paymentTokens.split(",").map((value) => value.trim())
      : [
          maybeLoadV2Deployment(deploymentsDir, deploymentNetwork, "MockUSDC")
            ?.address,
          maybeLoadV2Deployment(deploymentsDir, deploymentNetwork, "MockDAI")
            ?.address,
          // The free-mint mocks are testnet-only (00_MockTokens returns early where
          // the DAO owns the deployment), so on mainnet the real tokens the oracle is
          // configured with are the whole list. Both of them: checking only one
          // leaves the other able to be unaccepted or unpriceable and still pass.
          ...(opts.network === "mainnet" ? [MAINNET_USDC, MAINNET_DAI] : []),
        ]
  ).filter((token): token is string => Boolean(token));

  if (tokens.length === 0) {
    problems.push("no payment tokens to check");
  }
  for (const token of tokens) {
    const address = getAddress(token as Address);
    const accepted = (await client.readContract({
      address: oracle,
      abi: Artifact_StandardRentPriceOracle.abi,
      functionName: "isPaymentToken",
      args: [address],
    })) as boolean;
    if (!accepted) {
      problems.push(`payment token ${address} is not accepted by the oracle`);
      continue;
    }
    // Accepting a token is not the same as being able to price in it.
    try {
      const price = (await client.readContract({
        address: ethRegistrar.address,
        abi: ethRegistrar.abi,
        functionName: "getRegisterPrice",
        args: ["averagelengthname", V2_REGISTRATION_DURATION, address],
      })) as [bigint, bigint];
      const total = price[0] + price[1];
      console.log(`payment token ${address}: accepted, price ${total}`);
      if (total === 0n) {
        problems.push(`payment token ${address} prices a name at zero`);
      }
    } catch (error) {
      problems.push(
        `payment token ${address} accepted but pricing failed: ${errorMessageChain(error)[0]}`,
      );
    }
  }

  for (const problem of problems) console.error(problem);
  if (problems.length > 0 && !opts.reportOnly) {
    throw new Error(
      `registrar economics verification failed: ${problems.length} problem(s)`,
    );
  }
  if (problems.length === 0) {
    console.log(
      `registrar economics verified: ${tokens.length} payment token(s)`,
    );
  }
  return problems;
}

// Checks that every contract a namespace describes is actually the contract running
// at that address, and that its cross-contract references stay inside the namespace.
//
// Deploying fresh onto an already-migrated chain archives the previous namespace and
// leaves it on-chain. An address leaking from the archive into the live set is the
// failure mode that invites, and it is invisible to every other check: the wrong
// contract answers calls perfectly well, it is just the wrong one.
export async function verifyDeployment(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  reportOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);

  const namespaceDir = join(deploymentsDir, deploymentNetwork);
  if (!existsSync(namespaceDir)) {
    throw new Error(`no deployment namespace at ${namespaceDir}`);
  }
  const files = readdirSync(namespaceDir).filter(
    (name) => name.endsWith(".json") && !name.startsWith("."),
  );
  if (files.length === 0) {
    throw new Error(`no deployment records under ${namespaceDir}`);
  }

  // Addresses this namespace owns. Any reference to something outside it — and not
  // to a v1 contract — points at another deployment.
  const ownAddresses = new Map<string, string>();
  type DeploymentRecord = {
    address?: Address;
    deployedBytecode?: string;
    immutableReferences?: ImmutableReferences;
    argsData?: string;
    receipt?: unknown;
    transaction?: unknown;
  };
  const byName = new Map<string, DeploymentRecord>();
  const records: Array<{ name: string; record: DeploymentRecord }> = [];
  for (const file of files) {
    const name = file.slice(0, -".json".length);
    const record = JSON.parse(
      readFileSync(join(namespaceDir, file), "utf8"),
    ) as (typeof records)[number]["record"];
    byName.set(name, record);
    if (!record.address) continue;
    records.push({ name, record });
    ownAddresses.set(getAddress(record.address).toLowerCase(), name);
  }

  // Addresses recorded by the *other* namespaces under the same deployments
  // directory — archived deployments, and rehearsal namespaces. An immutable
  // pointing into one of these is the leak this check exists to find.
  const foreignAddresses = new Map<string, string>();
  for (const entry of readdirSync(deploymentsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === deploymentNetwork) continue;
    const dir = join(deploymentsDir, entry.name);
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".json") || file.startsWith(".")) continue;
      let foreign: { address?: Address };
      try {
        foreign = JSON.parse(readFileSync(join(dir, file), "utf8"));
      } catch {
        continue;
      }
      if (!foreign.address) continue;
      const key = getAddress(foreign.address).toLowerCase();
      if (ownAddresses.has(key) || foreignAddresses.has(key)) continue;
      foreignAddresses.set(
        key,
        `${entry.name}/${file.slice(0, -".json".length)}`,
      );
    }
  }

  const problems: string[] = [];
  let matched = 0;
  let skipped = 0;
  let immutablesChecked = 0;

  // The bytecode comparison blanks the immutable ranges, so a record leaking a
  // contract of the same type from an archived namespace matches on every byte it
  // looks at. The constructor-set addresses are read back out of the deployed code
  // and checked against the namespaces on disk, which is the only place the leak
  // shows.
  const auditImmutables = (
    name: string,
    address: Address,
    onChain: string,
    immutableReferences: ImmutableReferences | undefined,
  ) => {
    for (const immutable of extractImmutableValues(
      onChain,
      immutableReferences,
    )) {
      if (immutable.inconsistent) {
        problems.push(
          `${name} ${address}: immutable ${immutable.astId} differs between its copies in the deployed code`,
        );
        continue;
      }
      const referenced = immutableAsAddress(immutable);
      if (!referenced) continue;
      immutablesChecked++;
      // Set membership is what decides whether these bytes are a wiring at all: a
      // scalar immutable has the same shape as an address and will never collide
      // with a deployed one, so anything the namespaces do not know is left alone.
      const foreign = foreignAddresses.get(referenced.toLowerCase());
      if (foreign) {
        problems.push(
          `${name} ${address}: immutable at byte ${immutable.offsets[0]} points at ${referenced}, recorded in namespace ${foreign} rather than ${deploymentNetwork}`,
        );
      }
    }
  };

  for (const { name, record } of records) {
    const address = getAddress(record.address as Address);
    if (!record.deployedBytecode || record.deployedBytecode === "0x") {
      skipped++;
      continue;
    }
    // An address this deployment adopted rather than deployed — the reused URPs, for
    // instance — has no deploy transaction here. Its artifact describes a contract
    // built elsewhere, so comparing bytecode compares two different builds.
    if (!record.receipt && !record.transaction) {
      skipped++;
      continue;
    }
    // A proxy-backed record holds the *implementation's* bytecode at the *proxy's*
    // address, so the proxy's own artifact is what runs there.
    const proxyRecord = byName.get(`${name}_Proxy`);
    const expected =
      proxyRecord && proxyRecord.deployedBytecode ? proxyRecord : record;

    const onChain = await client.getCode({ address });
    const comparison = compareDeployedBytecode({
      onChain,
      artifact: expected.deployedBytecode,
      immutableReferences: expected.immutableReferences,
    });
    if (comparison.kind === "match") {
      matched++;
      auditImmutables(
        name,
        address,
        onChain ?? "",
        expected.immutableReferences,
      );
      continue;
    }
    problems.push(describeComparison(name, address, comparison));
  }

  console.log(
    `deployment integrity: ${matched} verified, ${skipped} without comparable bytecode, ${problems.length} problem(s)`,
  );
  console.log(
    `immutable wiring: ${immutablesChecked} constructor-set value(s) checked against ${foreignAddresses.size} address(es) recorded outside ${deploymentNetwork}`,
  );
  for (const problem of problems) console.error(problem);

  if (problems.length > 0 && !opts.reportOnly) {
    throw new Error(
      `deployment verification failed for ${problems.length} contract(s)`,
    );
  }
  // Every record skipped for want of comparable bytecode is a contract this did not
  // check, so a namespace of adopted addresses verifies nothing and says so only in
  // a count nobody reads.
  if (matched === 0 && skipped > 0 && !opts.reportOnly) {
    throw new Error(
      `deployment verification compared no bytecode: all ${skipped} record(s) in ${deploymentNetwork} lack a deploy transaction to compare against`,
    );
  }
  return { matched, skipped, problems };
}

// Every contract in the namespace that exposes the root registry it was built over,
// with the root it reports.
async function rootRegistryReferences(
  client: ReturnType<typeof publicClient>,
  deploymentsDir: string,
  deploymentNetwork: string,
): Promise<Array<{ name: string; root: Address }>> {
  const references: Array<{ name: string; root: Address }> = [];
  for (const name of readNamespaceRecords(
    deploymentsDir,
    deploymentNetwork,
  ).keys()) {
    const deployment = loadV2Deployment(
      deploymentsDir,
      deploymentNetwork,
      name,
    );
    const getter = (deployment.abi as readonly AbiItemLike[]).some(
      (item) =>
        item.type === "function" &&
        item.name === "ROOT_REGISTRY" &&
        (item.inputs?.length ?? 0) === 0,
    );
    if (!getter) continue;
    const root = (await client.readContract({
      address: deployment.address,
      abi: deployment.abi,
      functionName: "ROOT_REGISTRY",
    } as never)) as Address;
    references.push({ name, root: getAddress(root) });
  }
  return references;
}

type AbiItemLike = { type: string; name?: string; inputs?: readonly unknown[] };

// Deployed contracts may only be replaced while nothing yet depends on them beyond
// this deployment: before the DAO hands v1 over and before go-live. Replacing the
// root registry also needs the deployer able to repoint the `.eth` registry.
async function assertRedeployAllowed(opts: {
  client: ReturnType<typeof publicClient>;
  network: MigrationNetwork;
  deploymentsDir: string;
  deploymentNetwork: string;
  deployer: Address;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  // What is replaced, as the refusal names it.
  subject: string;
  set: Pick<RedeploySet, "kind" | "marker">;
  requireSetParent: boolean;
}) {
  const { client } = opts;
  const failures: string[] = [];
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );
  const registrarSecurityController = requireV1Deployment(
    opts.network,
    "RegistrarSecurityController",
    opts,
  );
  const v1Owner = (await client.readContract({
    address: baseRegistrar.address,
    abi: RegistrarOwnershipAbi,
    functionName: "owner",
  })) as Address;
  if (!sameAddress(v1Owner, registrarSecurityController.address)) {
    failures.push(
      `the v1 BaseRegistrar is owned by ${v1Owner}, not RegistrarSecurityController: the DAO proposal has already executed`,
    );
  }
  const v2 = (name: string) =>
    loadV2Deployment(opts.deploymentsDir, opts.deploymentNetwork, name);
  const ethRegistry = v2("ETHRegistry");
  const hasRootRoles = (roles: bigint, account: Address) =>
    client.readContract({
      address: ethRegistry.address,
      abi: Artifact_PermissionedRegistry.abi,
      functionName: "hasRootRoles",
      args: [roles, account],
    }) as Promise<boolean>;
  if (
    !(await hasRootRoles(
      ROLES.REGISTRY.REGISTRAR,
      v2("BatchRegistrar").address,
    ))
  ) {
    failures.push(
      "BatchRegistrar no longer holds the registrar role: go-live has started",
    );
  }
  // A resumed redeploy has moved the registrar's record to the archive and may not
  // have deployed its replacement yet, so both namespaces are checked.
  const archive = findRedeployArchive(
    opts.deploymentsDir,
    opts.deploymentNetwork,
    opts.set,
  );
  for (const namespace of [opts.deploymentNetwork, archive]) {
    const registrar = namespace
      ? maybeLoadV2Deployment(opts.deploymentsDir, namespace, "ETHRegistrar")
      : null;
    if (
      registrar &&
      (await hasRootRoles(ROLES.REGISTRY.REGISTRAR, registrar.address))
    ) {
      failures.push(
        `ETHRegistrar ${registrar.address} holds the registrar role: v2 registration is open`,
      );
    }
  }
  if (
    opts.requireSetParent &&
    !(await hasRootRoles(ROLES.REGISTRY.SET_PARENT, opts.deployer))
  ) {
    failures.push(
      `the deployer ${opts.deployer} cannot set the .eth registry's parent`,
    );
  }
  if (failures.length > 0) {
    throw new Error(
      `${opts.subject} cannot be redeployed: ${failures.join("; ")}`,
    );
  }
}

/// Replaces the v2 root registry under a live namespace, with every contract built
/// over it, and reuses the rest. The `.eth` registry keeps its address and
/// reservations; its parent is left for `phase set-eth-parent`. Refuses once v1 has
/// been handed over or go-live has begun, or when a contract that should be reused
/// has drifted from the build and would be replaced too. Re-running after an
/// interruption resumes, and after completion does nothing.
// A namespace's contract records, with the block each was deployed at.
function namespaceContracts(deploymentsDir: string, namespace: string) {
  return [...readNamespaceRecords(deploymentsDir, namespace)].flatMap(
    ([name, record]) => {
      const deployment = maybeLoadV2Deployment(deploymentsDir, namespace, name);
      const receipt = record.receipt as
        | { blockNumber?: string | number }
        | undefined;
      return deployment
        ? [
            {
              name,
              ref: { address: deployment.address, abi: deployment.abi },
              deployBlock:
                receipt?.blockNumber !== undefined
                  ? BigInt(receipt.blockNumber)
                  : 0n,
            },
          ]
        : [];
    },
  );
}

const abiHasFunction = (abi: readonly unknown[], name: string) =>
  abi.some(
    (item) =>
      (item as { type?: string; name?: string }).type === "function" &&
      (item as { name?: string }).name === name,
  );

// Takes away every authority a contract the redeploy replaced still holds: each
// access-control role it holds on any contract of the namespace or of the archive,
// an approval in a permissioned address set, and an approved HCA implementation,
// all revoked as the deployer. A v1 controller grant, or anything the deployer
// cannot revoke, stops the run with what is left, for the owner to revoke.
async function revokeReplacedContractAuthority(opts: {
  client: ReturnType<typeof publicClient>;
  chain: Chain;
  rpcUrl: string;
  provider?: RpcProvider;
  network: MigrationNetwork;
  deploymentsDir: string;
  deploymentNetwork: string;
  archive: string | undefined;
  before: ReturnType<typeof readNamespaceRecords>;
  after: ReturnType<typeof readNamespaceRecords>;
  deployerAddress: Address;
  deployerPrivateKey?: `0x${string}`;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  replacedNames: readonly string[];
}) {
  const replaced = opts.replacedNames.flatMap((name) => {
    const old = opts.before.get(name)?.address;
    const now = opts.after.get(name)?.address;
    return old && !(now && sameAddress(old, now))
      ? [{ name, address: getAddress(old) }]
      : [];
  });
  if (replaced.length === 0) return;
  const nameOf = new Map(
    replaced.map(({ name, address }) => [address.toLowerCase(), name]),
  );
  const describe = (address: Address) =>
    `the replaced ${nameOf.get(address.toLowerCase())} ${address}`;
  const contracts = [
    ...namespaceContracts(opts.deploymentsDir, opts.deploymentNetwork),
    ...(opts.archive
      ? namespaceContracts(opts.deploymentsDir, opts.archive)
      : []),
  ];
  const read = (ref: ContractRef, functionName: string, args: unknown[]) =>
    opts.client.readContract({
      address: ref.address,
      abi: ref.abi,
      functionName,
      args,
    } as never) as Promise<unknown>;
  const left: string[] = [];
  const revoke = async (
    ref: ContractRef,
    functionName: string,
    args: readonly unknown[],
    label: string,
  ) => {
    try {
      await sendAdminWrite({
        client: opts.client,
        chain: opts.chain,
        rpcUrl: opts.rpcUrl,
        provider: opts.provider,
        target: ref,
        functionName,
        args,
        receiptLabel: label,
        privateKey: opts.deployerPrivateKey,
        impersonateAccount: opts.deployerPrivateKey
          ? undefined
          : opts.deployerAddress,
      });
      console.log(`  ${label}: done`);
    } catch (error) {
      left.push(`${label}: ${errorMessageChain(error)[0]}`);
    }
  };

  const toBlock = await opts.client.getBlockNumber();
  const oldAddresses = replaced.map(({ address }) => address);
  for (const { name, ref, deployBlock } of contracts) {
    if (abiHasFunction(ref.abi, "roles")) {
      const logs = await readEventLogs(opts.client, {
        address: ref.address,
        event: EAC_ROLES_CHANGED_EVENT,
        args: { account: oldAddresses },
        fromBlock: deployBlock,
        toBlock,
      });
      const grants = new Map<string, { resource: bigint; account: Address }>();
      for (const log of logs) {
        const args = log.args as { resource?: bigint; account?: Address };
        if (!args.account || args.resource === undefined) continue;
        if (!nameOf.has(args.account.toLowerCase())) continue;
        grants.set(`${args.resource}|${args.account.toLowerCase()}`, {
          resource: args.resource,
          account: getAddress(args.account),
        });
      }
      for (const { resource, account } of grants.values()) {
        const held = (await read(ref, "roles", [resource, account])) as bigint;
        if (held === 0n) continue;
        const label = `revoke ${describeRoleBitmap(held)} from ${describe(account)} on ${name}${resource === ROOT_RESOURCE ? "" : ` at resource ${resource}`}`;
        if (
          resource === ROOT_RESOURCE &&
          abiHasFunction(ref.abi, "revokeRootRoles")
        ) {
          await revoke(ref, "revokeRootRoles", [held, account], label);
        } else {
          await revoke(ref, "revokeRoles", [resource, held, account], label);
        }
      }
    }
    if (
      abiHasFunction(ref.abi, "includes") &&
      abiHasFunction(ref.abi, "approve")
    ) {
      for (const address of oldAddresses) {
        if (await read(ref, "includes", [address])) {
          await revoke(
            ref,
            "approve",
            [address, false],
            `remove ${describe(address)} from ${name}`,
          );
        }
      }
    }
    if (abiHasFunction(ref.abi, "approvedImplementations")) {
      for (const address of oldAddresses) {
        if (await read(ref, "approvedImplementations", [address])) {
          await revoke(
            ref,
            "setImplementationApproval",
            [address, false],
            `withdraw ${name}'s approval of ${describe(address)}`,
          );
        }
      }
    }
  }

  // v1 grants belong to the v1 owner, so they are reported rather than revoked.
  for (const v1Name of [
    V1_BASE_REGISTRAR_NAME,
    "ReverseRegistrar",
    "DefaultReverseRegistrar",
  ]) {
    const v1 = loadV1Deployment(opts.network, v1Name, opts);
    if (!v1 || !abiHasFunction(v1.abi, "controllers")) continue;
    for (const address of oldAddresses) {
      if (await read(v1, "controllers", [address])) {
        left.push(
          `${describe(address)} is a v1 ${v1Name} controller, which only the v1 owner can revoke`,
        );
      }
    }
  }
  if (left.length > 0) {
    for (const line of left) console.error(`  ${line}`);
    throw new Error(
      `replaced contracts keep authority the deployer could not revoke: ${left.length} grant(s)`,
    );
  }
  console.log(
    `replaced contracts hold no authority: checked ${contracts.length} contract(s) and the v1 controllers`,
  );
}

export async function redeployRootRegistry(
  opts: DeployV2Options & { rpcUrl: string; deployerAddress: Address },
) {
  const network = NETWORKS[opts.network];
  const deploymentNetwork = opts.deploymentNetwork ?? network.environment;
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);

  const active = readNamespaceRecords(deploymentsDir, deploymentNetwork);
  const archive = findRedeployArchive(
    deploymentsDir,
    deploymentNetwork,
    ROOT_REDEPLOY,
  );
  const archived = archive
    ? readNamespaceRecords(deploymentsDir, archive)
    : (new Map() as typeof active);
  const replacedAlready = ROOT_REDEPLOY.replaced.every((name) => {
    const now = active.get(name)?.address;
    const old = archived.get(name)?.address;
    if (!now && !old) return true;
    return now && old && !sameAddress(now, old);
  });
  if (archive && replacedAlready) {
    const { replaced, problems } = redeployDiff(
      namespaceBeforeRedeploy(active, archived, ROOT_REDEPLOY.replaced),
      active,
      ROOT_REDEPLOY.replaced,
    );
    for (const line of replaced) console.log(`  replaced ${line}`);
    if (problems.length > 0) {
      for (const problem of problems) console.error(`  ${problem}`);
      throw new Error(
        `the root registry redeploy left the namespace in an unexpected state: ${problems.length} problem(s)`,
      );
    }
    await revokeReplacedContractAuthority({
      client,
      chain,
      rpcUrl: opts.rpcUrl,
      provider: opts.provider,
      network: opts.network,
      deploymentsDir,
      deploymentNetwork,
      archive,
      before: namespaceBeforeRedeploy(active, archived, ROOT_REDEPLOY.replaced),
      after: active,
      deployerAddress: opts.deployerAddress,
      deployerPrivateKey: opts.deployerPrivateKey,
      v1DeploymentsDir: opts.v1DeploymentsDir,
      v1DeploymentNetwork: opts.v1DeploymentNetwork,
      replacedNames: ROOT_REDEPLOY.replaced,
    });
    console.log(
      `the root registry was already redeployed: the replaced records are in ${archive}`,
    );
    return;
  }
  // A root that already registers `eth` transferable needs no replacing; every
  // deploy since the token became transferable makes one.
  if (!archive) {
    const root = loadV2Deployment(
      deploymentsDir,
      deploymentNetwork,
      "RootRegistry",
    );
    const readRoot = (functionName: string, args: readonly unknown[]) =>
      client.readContract({
        address: root.address,
        abi: Artifact_PermissionedRegistry.abi,
        functionName,
        args,
      } as never) as Promise<unknown>;
    const ethResource = (await readRoot("getResource", [
      labelId("eth"),
    ])) as bigint;
    const ethRoles = (await readRoot("roles", [
      ethResource,
      opts.deployerAddress,
    ])) as bigint;
    if ((ethRoles & ROLES.ADMIN.REGISTRY.CAN_TRANSFER) !== 0n) {
      console.log(
        `the root registry ${root.address} already registers eth transferable; nothing to replace`,
      );
      return;
    }
  }

  await assertRedeployAllowed({
    client,
    network: opts.network,
    deploymentsDir,
    deploymentNetwork,
    deployer: opts.deployerAddress,
    v1DeploymentsDir: opts.v1DeploymentsDir,
    v1DeploymentNetwork: opts.v1DeploymentNetwork,
    subject: "the root registry",
    set: ROOT_REDEPLOY,
    requireSetParent: true,
  });
  const drifted = driftedReusedRecords(
    active,
    await buildBytecodes(active),
    ROOT_REDEPLOY.replaced,
  );
  if (drifted.length > 0) {
    throw new Error(
      `the root registry cannot be redeployed without replacing more than it should: ${drifted.join("; ")}`,
    );
  }

  const before = namespaceBeforeRedeploy(
    active,
    archived,
    ROOT_REDEPLOY.replaced,
  );
  const resuming =
    archive !== undefined &&
    ROOT_REDEPLOY.replaced.some((name) => {
      const now = active.get(name)?.address;
      const old = archived.get(name)?.address;
      return old !== undefined && (!now || !sameAddress(now, old));
    });
  if (resuming) {
    console.log(`resuming the root registry redeploy archived in ${archive}`);
  } else {
    const moved = archiveReplacedRecords(
      deploymentsDir,
      deploymentNetwork,
      new Date(),
      ROOT_REDEPLOY,
    );
    console.log(
      `moved the records to replace to ${moved}: ${ROOT_REDEPLOY.replaced.join(", ")}`,
    );
  }

  await deployV2({
    ...opts,
    fresh: false,
    saveDeployments: true,
    deferEthParent: true,
  });

  const after = readNamespaceRecords(deploymentsDir, deploymentNetwork);
  const { replaced, problems } = redeployDiff(
    before,
    after,
    ROOT_REDEPLOY.replaced,
  );
  for (const line of replaced) console.log(`  replaced ${line}`);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`  ${problem}`);
    throw new Error(
      `the root registry redeploy changed the namespace unexpectedly: ${problems.length} problem(s)`,
    );
  }
  await revokeReplacedContractAuthority({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    network: opts.network,
    deploymentsDir,
    deploymentNetwork,
    archive: findRedeployArchive(
      deploymentsDir,
      deploymentNetwork,
      ROOT_REDEPLOY,
    ),
    before,
    after,
    deployerAddress: opts.deployerAddress,
    deployerPrivateKey: opts.deployerPrivateKey,
    v1DeploymentsDir: opts.v1DeploymentsDir,
    v1DeploymentNetwork: opts.v1DeploymentNetwork,
    replacedNames: ROOT_REDEPLOY.replaced,
  });
  console.log(
    "root registry redeployed; the .eth registry's parent is unchanged until phase set-eth-parent",
  );
}

const sameNames = (a: readonly string[], b: readonly string[]) => {
  const sorted = [...b].sort();
  return (
    a.length === b.length &&
    [...a].sort().every((name, i) => name === sorted[i])
  );
};

/// Replaces the deployed contracts whose build has changed under a live namespace,
/// with every contract holding one of them as a constructor argument, and reuses
/// the rest. The set is worked out from the records and the build, less `keep`,
/// whose deploy scripts reuse what is recorded, and the caller must name it in
/// `replace`, so a build that changes more than expected stops the run before
/// anything is sent. Refuses once v1 has been handed over or go-live has begun, and
/// for the root registry, which `redeployRootRegistry` replaces. Re-running after an
/// interruption resumes the archived set. Any other run first takes away whatever
/// authority the contracts of the newest completed redeploy still hold, since the
/// run that replaced them may have stopped before doing so, and after completion
/// finds nothing to replace.
export async function redeployContracts(
  opts: DeployV2Options & {
    rpcUrl: string;
    deployerAddress: Address;
    keep: readonly string[];
    replace: readonly string[];
  },
) {
  const network = NETWORKS[opts.network];
  const deploymentNetwork = opts.deploymentNetwork ?? network.environment;
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const kind = { kind: CONTRACT_REDEPLOY_KIND };

  const active = readNamespaceRecords(deploymentsDir, deploymentNetwork);
  const archive = findRedeployArchive(deploymentsDir, deploymentNetwork, kind);
  const archived = archive
    ? readNamespaceRecords(deploymentsDir, archive)
    : (new Map() as typeof active);
  // A run that stopped part way resumes with the set it archived.
  const resuming = isInterruptedRedeploy(active, archived);
  const revokeAuthority = (
    args: Pick<
      Parameters<typeof revokeReplacedContractAuthority>[0],
      "archive" | "before" | "after" | "replacedNames"
    >,
  ) =>
    revokeReplacedContractAuthority({
      ...args,
      client,
      chain,
      rpcUrl: opts.rpcUrl,
      provider: opts.provider,
      network: opts.network,
      deploymentsDir,
      deploymentNetwork,
      deployerAddress: opts.deployerAddress,
      deployerPrivateKey: opts.deployerPrivateKey,
      v1DeploymentsDir: opts.v1DeploymentsDir,
      v1DeploymentNetwork: opts.v1DeploymentNetwork,
    });

  let replaced: string[];
  if (resuming) {
    replaced = [...archived.keys()].sort();
    console.log(
      `resuming the redeploy archived in ${archive}: ${replaced.join(", ")}`,
    );
  } else {
    if (archive) {
      const archivedNames = [...archived.keys()];
      console.log(
        `checking that the contracts replaced by the redeploy archived in ${archive} hold no authority`,
      );
      await revokeAuthority({
        archive,
        before: namespaceBeforeRedeploy(active, archived, archivedNames),
        after: active,
        replacedNames: archivedNames,
      });
    }
    const { drifted, metadataOnly, uncomparable } = driftedRecords(
      active,
      await buildBytecodes(active),
    );
    if (uncomparable.length > 0) {
      throw new Error(
        `cannot tell what the build changes: ${uncomparable.map(({ name, reason }) => `${name}: ${reason}`).join("; ")}`,
      );
    }
    // The deploy tool would replace these too, though their code is unchanged.
    const unkeptMetadataOnly = metadataOnly.filter(
      (name) => !opts.keep.includes(name),
    );
    if (unkeptMetadataOnly.length > 0) {
      throw new Error(
        `the build differs from ${unkeptMetadataOnly.join(", ")} only in an embedded metadata trailer, yet the deploy tool would replace ${unkeptMetadataOnly.length === 1 ? "it" : "them"}; keep ${unkeptMetadataOnly.length === 1 ? "it" : "them"} with --keep, with a deploy script that reuses the record`,
      );
    }
    const unknownKeep = opts.keep.filter(
      (name) => !drifted.includes(name) && !metadataOnly.includes(name),
    );
    if (unknownKeep.length > 0) {
      throw new Error(
        `nothing to keep: ${unknownKeep.join(", ")} ${unknownKeep.length === 1 ? "matches" : "match"} the build or ${unknownKeep.length === 1 ? "is" : "are"} not recorded`,
      );
    }
    replaced = withDependents(
      active,
      drifted.filter((name) => !opts.keep.includes(name)),
      opts.keep,
    );
    if (replaced.length === 0) {
      console.log(
        "every deployed contract matches the build; nothing to replace",
      );
      return;
    }
  }
  if (replaced.includes("RootRegistry")) {
    throw new Error(
      "the build changes the root registry, which only phase redeploy-root replaces",
    );
  }
  if (!sameNames(replaced, opts.replace)) {
    throw new Error(
      `the redeploy would replace ${replaced.join(", ")}, not the ${opts.replace.join(", ") || "nothing"} named; pass exactly that set to proceed`,
    );
  }
  await assertRedeployAllowed({
    client,
    network: opts.network,
    deploymentsDir,
    deploymentNetwork,
    deployer: opts.deployerAddress,
    v1DeploymentsDir: opts.v1DeploymentsDir,
    v1DeploymentNetwork: opts.v1DeploymentNetwork,
    subject: "the contracts",
    set: kind,
    requireSetParent: false,
  });

  // A completed earlier redeploy's archive holds what that run replaced, so only a
  // resumed run takes its originals from the archive.
  const before = resuming
    ? namespaceBeforeRedeploy(active, archived, replaced)
    : active;
  if (!resuming) {
    const moved = archiveReplacedRecords(
      deploymentsDir,
      deploymentNetwork,
      new Date(),
      { ...kind, replaced },
    );
    console.log(
      `moved the records to replace to ${moved}: ${replaced.join(", ")}`,
    );
  }

  await deployV2({
    ...opts,
    fresh: false,
    saveDeployments: true,
    deferEthParent: true,
  });

  const after = readNamespaceRecords(deploymentsDir, deploymentNetwork);
  const diff = redeployDiff(before, after, replaced);
  for (const line of diff.replaced) console.log(`  replaced ${line}`);
  if (diff.problems.length > 0) {
    for (const problem of diff.problems) console.error(`  ${problem}`);
    throw new Error(
      `the redeploy changed the namespace unexpectedly: ${diff.problems.length} problem(s)`,
    );
  }
  await revokeAuthority({
    archive: findRedeployArchive(deploymentsDir, deploymentNetwork, kind),
    before,
    after,
    replacedNames: replaced,
  });
  console.log(`redeployed ${replaced.length} contract(s)`);
}

// Whether Etherscan holds verified source for an address.
async function isSourceVerifiedOnEtherscan(
  chainId: number,
  address: Address,
  apiKey: string,
): Promise<boolean> {
  const url = `https://api.etherscan.io/v2/api?chainid=${chainId}&module=contract&action=getsourcecode&address=${address}&apikey=${apiKey}`;
  for (let attempt = 0; ; attempt++) {
    const body = (await (await fetch(url)).json()) as {
      status?: string;
      result?: Array<{ SourceCode?: string }> | string;
    };
    if (body.status === "1" && Array.isArray(body.result)) {
      return Boolean(body.result[0]?.SourceCode);
    }
    if (attempt >= 4) {
      throw new Error(
        `etherscan could not report on ${address}: ${typeof body.result === "string" ? body.result : "no result"}`,
      );
    }
    await sleep(1_500 * (attempt + 1));
  }
}

/// Points the `.eth` registry at the namespace's root registry, as the last step of
/// a root registry redeploy. Sends nothing unless every check passes: each contract
/// built over a root reports the new one and none of the replaced contracts is still
/// recorded; the deployment check passes, so no record points into the archived
/// namespace; every replaced contract's source is verified on Etherscan; and the new
/// root's `eth` entry points at the `.eth` registry with the deployer holding it.
export async function setEthParent(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
  skipSourceVerification?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const deployer = keyAddress(opts.privateKey) ?? opts.impersonateAccount;
  if (!deployer) {
    throw new Error(
      "set-eth-parent needs the deployer: pass --private-key or --impersonate-account",
    );
  }
  const v2 = (name: string) =>
    loadV2Deployment(deploymentsDir, deploymentNetwork, name);
  const root = getAddress(v2("RootRegistry").address);
  const ethRegistry: ContractRef = {
    address: v2("ETHRegistry").address,
    abi: Artifact_PermissionedRegistry.abi,
  };
  const readRoot = (functionName: string, args: readonly unknown[]) =>
    client.readContract({
      address: root,
      abi: Artifact_PermissionedRegistry.abi,
      functionName,
      args,
    } as never) as Promise<unknown>;

  const [parent, label] = (await client.readContract({
    address: ethRegistry.address,
    abi: ethRegistry.abi,
    functionName: "getParent",
  })) as [Address, string];
  if (sameAddress(parent, root) && label === "eth") {
    console.log(`the .eth registry's parent is already ${root}`);
    return;
  }

  const failures: string[] = [];
  const archive = findRedeployArchive(
    deploymentsDir,
    deploymentNetwork,
    ROOT_REDEPLOY,
  );
  if (!archive) {
    failures.push(
      "no archived root registry namespace: run phase redeploy-root first",
    );
  } else {
    const archived = readNamespaceRecords(deploymentsDir, archive);
    const active = readNamespaceRecords(deploymentsDir, deploymentNetwork);
    for (const name of ROOT_REDEPLOY.replaced) {
      const now = active.get(name)?.address;
      const old = archived.get(name)?.address;
      if (!now && !old) continue;
      if (!now) failures.push(`${name} has no record`);
      else if (old && sameAddress(now, old)) {
        failures.push(`${name} is still the replaced contract ${now}`);
      }
    }
  }
  for (const { name, root: built } of await rootRegistryReferences(
    client,
    deploymentsDir,
    deploymentNetwork,
  )) {
    if (!sameAddress(built, root)) {
      failures.push(
        `${name} is built over ${built}, not the root registry ${root}`,
      );
    }
  }
  try {
    await verifyDeployment({ ...opts, deploymentsDir, deploymentNetwork });
  } catch (error) {
    failures.push(errorMessageChain(error)[0]);
  }
  if (opts.skipSourceVerification) {
    console.log("source verification on Etherscan: skipped");
  } else {
    const apiKey = envValue("ETHERSCAN_API_KEY");
    if (!apiKey) {
      failures.push(
        "ETHERSCAN_API_KEY is not set, so source verification cannot be checked",
      );
    } else {
      for (const name of ROOT_REDEPLOY.replaced) {
        const record = maybeLoadV2Deployment(
          deploymentsDir,
          deploymentNetwork,
          name,
        );
        if (!record) continue;
        const address = record.address;
        if (!(await isSourceVerifiedOnEtherscan(chain.id, address, apiKey))) {
          failures.push(
            `${name} ${address} has no verified source on Etherscan`,
          );
        }
        await sleep(250);
      }
    }
  }
  const ethId = labelId("eth");
  const [subregistry, ethOwner, ethResource] = (await Promise.all([
    readRoot("getSubregistry", ["eth"]),
    readRoot("getOwner", [ethId]),
    readRoot("getResource", [ethId]),
  ])) as [Address, Address, bigint];
  if (!sameAddress(subregistry, ethRegistry.address)) {
    failures.push(
      `the root's eth entry points at ${subregistry}, not the .eth registry`,
    );
  }
  if (!sameAddress(ethOwner, deployer)) {
    failures.push(
      `the root's eth token is held by ${ethOwner}, not the deployer`,
    );
  }
  if (
    ((await readRoot("roles", [ethResource, deployer])) as bigint) !==
    DEPLOYMENT_ROLES.ROOT_NAME_TOKEN
  ) {
    failures.push("the deployer does not hold exactly the eth token's roles");
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`  ${failure}`);
    throw new Error(
      `the .eth registry's parent was not changed: ${failures.length} check(s) failed`,
    );
  }

  const minedIn = await sendAdminWrite({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    target: ethRegistry,
    functionName: "setParent",
    args: [root, "eth"],
    receiptLabel: "point the .eth registry at the root registry",
    privateKey: opts.privateKey,
    impersonateAccount: opts.impersonateAccount,
  });
  const [newParent, newLabel] = await readContractAtBlock<[Address, string]>(
    client,
    {
      address: ethRegistry.address,
      abi: ethRegistry.abi,
      functionName: "getParent",
    },
    minedIn,
  );
  if (!sameAddress(newParent, root) || newLabel !== "eth") {
    throw new Error(
      `the .eth registry's parent reads ${newParent} (${newLabel}) after the change`,
    );
  }
  console.log(`the .eth registry's parent is now ${root} ("eth")`);
}

// The reverse adapters are what let v2 write reverse records on the v1 registrars.
// They are granted in phase 1 and must stay granted for the rest of the migration,
// but the controller audit is one-sided — it only looks for grants that should be
// gone — so a revoked adapter passes it silently. This asserts the other direction.
export async function verifyReverseAdapters(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);

  // Each adapter, the v1 registrar it should be a controller on, and the getter it
  // exposes naming that registrar — so a mismatched pair is caught as well as a
  // missing grant.
  const pairs = [
    {
      adapterName: "ReverseRegistrarAdapter",
      registrarName: "ReverseRegistrar",
      backReference: "REVERSE_REGISTRAR",
    },
    {
      adapterName: "DefaultReverseRegistrarAdapter",
      registrarName: "DefaultReverseRegistrar",
      backReference: "DEFAULT_REVERSE_REGISTRAR",
    },
  ] as const;

  const problems: string[] = [];
  let checked = 0;

  for (const pair of pairs) {
    const adapter = maybeLoadV2Deployment(
      deploymentsDir,
      deploymentNetwork,
      pair.adapterName,
    );
    // Not every deployment carries both adapters; only what was deployed is checked.
    if (!adapter) continue;
    const registrar = loadV1Deployment(opts.network, pair.registrarName, opts);
    if (!registrar) {
      problems.push(`${pair.registrarName}: no v1 deployment artifact`);
      continue;
    }
    checked++;

    const enabled = (await client.readContract({
      address: registrar.address,
      abi: registrar.abi,
      functionName: "controllers",
      args: [adapter.address],
    })) as boolean;
    console.log(
      `${pair.registrarName}: ${pair.adapterName} ${adapter.address} controller=${enabled}`,
    );
    if (!enabled) {
      problems.push(
        `${pair.adapterName} ${adapter.address} is not a ${pair.registrarName} controller`,
      );
      continue;
    }

    // An adapter granted on the wrong registrar would still read as enabled, so
    // confirm it points back at the registrar holding the grant.
    try {
      const target = (await client.readContract({
        address: adapter.address,
        abi: [
          parseAbiItem(
            `function ${pair.backReference}() view returns (address)`,
          ),
        ],
        functionName: pair.backReference,
      })) as Address;
      if (!sameAddress(target, registrar.address)) {
        problems.push(
          `${pair.adapterName} forwards to ${target}, not ${pair.registrarName} ${registrar.address}`,
        );
      }
    } catch (error) {
      if (!isContractProbeRejection(error)) throw error;
      problems.push(
        `${pair.adapterName} ${adapter.address} did not answer ${pair.backReference}()`,
      );
    }
  }

  if (checked === 0) {
    throw new Error(
      `no reverse adapters found under ${join(resolve(deploymentsDir), deploymentNetwork)}`,
    );
  }
  if (problems.length > 0) {
    throw new Error(
      `reverse adapter verification failed: ${problems.join(", ")}`,
    );
  }
  console.log(`reverse adapters verified: ${checked}`);
}

export async function setV1ReverseDefaultResolver(opts: {
  network: MigrationNetwork;
  rpcUrl?: string;
  chainId?: string;
  provider?: RpcProvider;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
}) {
  const rpcUrl = requireRpcUrl(opts, opts.network);
  const chain = forkChain(
    opts.network,
    parseNumber(opts.chainId, NETWORKS[opts.network].chain.id),
    rpcUrl,
  );
  const client = publicClient(rpcUrl, chain, opts.provider);
  const reverseRegistrar = requireV1Deployment(
    opts.network,
    "ReverseRegistrar",
    opts,
  );
  const publicResolver = requireV1Deployment(
    opts.network,
    "PublicResolver",
    opts,
  );
  const currentResolver = (await client.readContract({
    address: reverseRegistrar.address,
    abi: reverseRegistrar.abi,
    functionName: "defaultResolver",
  })) as Address;
  console.log(`v1 reverse registrar default resolver: ${currentResolver}`);
  if (sameAddress(currentResolver, publicResolver.address)) {
    return;
  }

  // setDefaultResolver is owner-gated; the v1 ReverseRegistrar owner is the v1
  // owner, not the deployer, so a key controlling it (or impersonation) is
  // required.
  const minedIn = await sendOwnerGatedWrite({
    client,
    chain,
    rpcUrl,
    provider: opts.provider,
    target: reverseRegistrar,
    functionName: "setDefaultResolver",
    args: [publicResolver.address],
    ownerLabel: "v1 reverse registrar owner",
    calldataLabel: "set v1 reverse default resolver",
    receiptLabel: "set v1 reverse default resolver",
    privateKey: opts.privateKey,
    impersonateOwner: opts.impersonateOwner,
    calldataOnly: opts.calldataOnly,
  });
  if (opts.calldataOnly) return;

  const updatedResolver = await readContractAtBlock<Address>(
    client,
    {
      address: reverseRegistrar.address,
      abi: reverseRegistrar.abi,
      functionName: "defaultResolver",
    },
    minedIn,
  );
  console.log(
    `v1 reverse registrar default resolver after update: ${updatedResolver}`,
  );
  if (!sameAddress(updatedResolver, publicResolver.address)) {
    throw new Error(
      `unexpected v1 reverse default resolver: ${updatedResolver}`,
    );
  }
}

// Resolve the v2 ETHRegistry to write to: an explicit address (with the default
// PermissionedRegistry abi) or the deployment artifact (carrying its own abi).
function resolveRegistry(opts: {
  registry?: Address;
  deploymentsDir: string;
  deploymentNetwork: string;
}): ContractRef {
  const registry = opts.registry
    ? null
    : loadV2Deployment(
        opts.deploymentsDir,
        opts.deploymentNetwork,
        "ETHRegistry",
      );
  return {
    address: opts.registry ?? registry!.address,
    abi: registry?.abi ?? Artifact_PermissionedRegistry.abi,
  };
}

/// Whether the account holds *every* role in the bitmap, which is what a completed
/// grant looks like.
///
/// `hasRootRoles` is all-or-nothing (`roles & bitmap == bitmap`), so it answers "did
/// the grant land in full" and not "can this account still write". The two questions
/// differ for a partially-granted or partially-revoked account, and asking the wrong
/// one reads a contract that still holds one of the roles as disabled.
async function holdsAllRootRoles(
  client: ReturnType<typeof publicClient>,
  registry: ContractRef,
  account: Address,
  roles: bigint,
  blockNumber?: bigint,
): Promise<boolean> {
  return readContractAtBlock<boolean>(
    client,
    {
      address: registry.address,
      abi: registry.abi,
      functionName: "hasRootRoles",
      args: [roles, account],
    },
    blockNumber,
  );
}

/// Whether the account holds *any* role in the bitmap, which is what still being
/// able to write looks like. A revocation is only complete when this is false.
///
/// Asked one role at a time because `hasRootRoles` answers all-or-nothing, and the
/// registry's own `roles(anyId, …)` resolves its argument through `getResource`, so it
/// cannot be handed the root resource directly.
async function holdsAnyRootRole(
  client: ReturnType<typeof publicClient>,
  registry: ContractRef,
  account: Address,
  roles: bigint,
  blockNumber?: bigint,
): Promise<boolean> {
  for (let role = 1n; role <= roles; role <<= 1n) {
    if ((roles & role) === 0n) continue;
    if (await holdsAllRootRoles(client, registry, account, role, blockNumber))
      return true;
  }
  return false;
}

/// Where a contract's root roles are being taken, and how to tell they arrived.
///
/// Granting and revoking are the same operation in opposite directions, but they are
/// not asking the same question of the result. A grant has landed when the account
/// holds *every* role; a revocation only when it holds *none*. `hasRootRoles` answers
/// the first, so using it for both reports a half-revoked account as disabled.
type RootRolesTarget = {
  deployment: string;
  address?: Address;
  roles: bigint;
  /// How the roles are named in log lines and errors.
  rolesName: string;
  /// True to grant the roles, false to revoke them.
  grant: boolean;
  label: string;
};

type RootRolesOptions = {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  registry?: Address;
  deploymentsDir?: string;
  deploymentNetwork?: string;
};

type RootRolesSigner = {
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
};

const REGISTRAR_ROLES_NAME = "registrar/renew roles";
const MIGRATION_ROLES_NAME = "register-reserved role";

function resolveRootRolesTarget(
  opts: RootRolesOptions,
  target: RootRolesTarget,
) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain);
  const registry = resolveRegistry({
    registry: opts.registry,
    deploymentsDir,
    deploymentNetwork,
  });
  const account = resolveDeploymentAddress(
    target.address,
    deploymentsDir,
    deploymentNetwork,
    target.deployment,
  );
  const check = target.grant ? holdsAllRootRoles : holdsAnyRootRole;
  const holds = (blockNumber?: bigint) =>
    check(client, registry, account, target.roles, blockNumber);
  return { chain, client, registry, account, holds };
}

function rootRolesMismatch(target: RootRolesTarget, account: Address) {
  return new Error(
    target.grant
      ? `${target.deployment} ${account} does not hold the ${target.rolesName}`
      : `${target.deployment} ${account} still has the ${target.rolesName}`,
  );
}

async function setRootRoles(
  opts: RootRolesOptions & RootRolesSigner,
  target: RootRolesTarget,
) {
  const { chain, client, registry, account, holds } = resolveRootRolesTarget(
    opts,
    target,
  );

  const before = await holds();
  console.log(`${target.label} before phase: ${before}`);
  // Already where it is being taken. Read in the direction of travel, so a partial
  // grant is not mistaken for a complete one, nor a partial revocation for none.
  if (before === target.grant) return;

  const minedIn = await sendAdminWrite({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    target: registry,
    functionName: target.grant ? "grantRootRoles" : "revokeRootRoles",
    args: [target.roles, account],
    receiptLabel: `${target.grant ? "enable" : "disable"} ${target.deployment} ${account}`,
    privateKey: opts.privateKey,
    impersonateAccount: opts.impersonateAccount,
  });

  const after = await holds(minedIn);
  console.log(`${target.label} after phase: ${after}`);
  if (after !== target.grant) throw rootRolesMismatch(target, account);
}

async function verifyRootRoles(
  opts: RootRolesOptions,
  target: RootRolesTarget,
) {
  const { account, holds } = resolveRootRolesTarget(opts, target);
  const held = await holds();
  console.log(`${target.label}: ${held}`);
  if (held !== target.grant) throw rootRolesMismatch(target, account);
}

function v2RegistrarTarget(ethRegistrar?: Address): RootRolesTarget {
  return {
    deployment: "ETHRegistrar",
    address: ethRegistrar,
    roles: REGISTRAR_ROLES,
    rolesName: REGISTRAR_ROLES_NAME,
    grant: true,
    label: "v2 registrar enabled",
  };
}

function batchRegistrarTarget(batchRegistrar?: Address): RootRolesTarget {
  return {
    deployment: "BatchRegistrar",
    address: batchRegistrar,
    roles: REGISTRAR_ROLES,
    rolesName: REGISTRAR_ROLES_NAME,
    grant: false,
    label: "batch registrar enabled",
  };
}

type MigrationControllerAddresses = {
  unlockedMigrationController?: Address;
  lockedMigrationController?: Address;
};

/// Both migration controllers, which together open migration: the unlocked one
/// takes unwrapped and unlocked wrapped names, the locked one locked wrapped names.
function migrationControllerTargets(
  opts: MigrationControllerAddresses,
): RootRolesTarget[] {
  const target = (deployment: string, address?: Address): RootRolesTarget => ({
    deployment,
    address,
    roles: DEPLOYMENT_ROLES.MIGRATION_CONTROLLER_ROOT,
    rolesName: MIGRATION_ROLES_NAME,
    grant: true,
    label: `${deployment} migration enabled`,
  });
  return [
    target("UnlockedMigrationController", opts.unlockedMigrationController),
    target("LockedMigrationController", opts.lockedMigrationController),
  ];
}

async function enableV2Registrar(
  opts: RootRolesOptions & RootRolesSigner & { ethRegistrar?: Address },
) {
  await setRootRoles(opts, v2RegistrarTarget(opts.ethRegistrar));
}

async function disableBatchRegistrar(
  opts: RootRolesOptions & RootRolesSigner & { batchRegistrar?: Address },
) {
  await setRootRoles(opts, batchRegistrarTarget(opts.batchRegistrar));
}

/// Strips every root role a superseded deployment's contracts were granted on that
/// deployment's own registries. A redeploy leaves those registries, and the
/// registrars and migration controllers able to write to them, live beside the new
/// ones, so an old migration controller would still accept a v1 name into a registry
/// nothing resolves through any more.
///
/// The signer must hold the admin roles on each registry; whatever it cannot revoke
/// is reported together at the end, after the rest has been revoked. The namespace
/// the network deploys to is refused, as is any namespace sharing its registries.
export async function retirePreviousV2Roles(
  opts: Omit<RootRolesOptions, "registry" | "deploymentNetwork"> &
    RootRolesSigner & {
      namespaces: string[];
      /// The namespace being deployed to, and where its records are; by default
      /// the network's own namespace beside the superseded ones.
      active?: { deploymentsDir: string; namespace: string };
      /// On a fork, accounts to impersonate in turn: whichever holds the admin
      /// roles on a registry revokes there.
      impersonateCandidates?: Address[];
    },
) {
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const active = opts.active ?? {
    deploymentsDir,
    namespace: NETWORKS[opts.network].environment,
  };
  const client = publicClient(opts.rpcUrl, migrationChain(opts));
  const signers =
    opts.impersonateCandidates ??
    [
      opts.impersonateAccount ??
        (opts.privateKey && privateKeyToAccount(opts.privateKey).address),
    ].filter((address): address is Address => address !== undefined);
  if (signers.length === 0) {
    throw new Error("pass --private-key or --impersonate-account");
  }
  const impersonating = opts.impersonateCandidates !== undefined;

  const unrevoked: string[] = [];
  for (const namespace of opts.namespaces) {
    if (
      namespace === active.namespace &&
      resolve(deploymentsDir) === resolve(active.deploymentsDir)
    ) {
      throw new Error(`${namespace} is the namespace being deployed to`);
    }
    for (const registryName of AUDITED_REGISTRIES) {
      const registry = maybeLoadV2Deployment(
        deploymentsDir,
        namespace,
        registryName,
      );
      if (!registry) continue;
      const current = maybeLoadV2Deployment(
        active.deploymentsDir,
        active.namespace,
        registryName,
      );
      if (current && sameAddress(current.address, registry.address)) {
        throw new Error(
          `${namespace} ${registryName} ${registry.address} is the one ${active.namespace} uses`,
        );
      }
      const registryRef: ContractRef = {
        address: getAddress(registry.address),
        abi: Artifact_PermissionedRegistry.abi,
      };
      for (const entry of EXPECTED_ROOT_ROLES[registryName]) {
        if (entry.deployment.startsWith("@")) continue;
        const record = maybeLoadV2Deployment(
          deploymentsDir,
          namespace,
          entry.deployment,
        );
        if (!record) continue;
        const account = getAddress(record.address);
        if (
          !(await holdsAnyRootRole(client, registryRef, account, entry.roles))
        )
          continue;
        const label = `${namespace} ${registryName} ${entry.deployment} ${account}`;
        const adminRoles = toRequiredGrantRevokeRoles(entry.roles);
        let signer: Address | undefined;
        for (const candidate of signers) {
          if (
            await holdsAllRootRoles(client, registryRef, candidate, adminRoles)
          ) {
            signer = candidate;
            break;
          }
        }
        if (!signer) {
          unrevoked.push(
            `${label}: ${signers.join(", ")} cannot revoke its roles`,
          );
          continue;
        }
        await setRootRoles(
          {
            ...opts,
            deploymentsDir,
            deploymentNetwork: namespace,
            registry: registryRef.address,
            impersonateAccount: impersonating
              ? signer
              : opts.impersonateAccount,
          },
          {
            deployment: entry.deployment,
            address: account,
            roles: entry.roles,
            rolesName: `${registryName} root roles`,
            grant: false,
            label,
          },
        ).catch((error: Error) => unrevoked.push(`${label}: ${error.message}`));
      }
    }
  }
  if (unrevoked.length > 0) {
    throw new Error(
      `roles left in place:\n${unrevoked.map((line) => `  ${line}`).join("\n")}`,
    );
  }
}

async function verifyBatchRegistrarDisabled(
  opts: RootRolesOptions & { batchRegistrar?: Address },
) {
  await verifyRootRoles(opts, batchRegistrarTarget(opts.batchRegistrar));
}

/// Opens migration by letting both migration controllers turn reserved names into
/// registered ones. Held back until go-live, so no name moves to v2 before the v2
/// registrar opens and resolution can follow it.
async function enableMigration(
  opts: RootRolesOptions & RootRolesSigner & MigrationControllerAddresses,
) {
  for (const target of migrationControllerTargets(opts)) {
    await setRootRoles(opts, target);
  }
}

async function verifyMigrationEnabled(
  opts: RootRolesOptions & MigrationControllerAddresses,
) {
  for (const target of migrationControllerTargets(opts)) {
    await verifyRootRoles(opts, target);
  }
}

export async function checkBatchRegistrarOwner(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  batchRegistrar?: Address;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  expectedOwner?: Address;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain);
  const batchRegistrar = resolveDeploymentAddress(
    opts.batchRegistrar,
    deploymentsDir,
    deploymentNetwork,
    "BatchRegistrar",
  );
  const owner = (await client.readContract({
    address: batchRegistrar,
    abi: Artifact_BatchRegistrar.abi,
    functionName: "owner",
  })) as Address;

  console.log(`batch registrar: ${batchRegistrar}`);
  console.log(`batch registrar owner: ${owner}`);
  if (
    opts.expectedOwner !== undefined &&
    !sameAddress(owner, opts.expectedOwner)
  ) {
    throw new Error(
      `unexpected BatchRegistrar owner: expected ${opts.expectedOwner}, got ${owner}`,
    );
  }
}

async function readBatchRegistrarOwner(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  batchRegistrar: Address;
}) {
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain);
  return (await client.readContract({
    address: opts.batchRegistrar,
    abi: Artifact_BatchRegistrar.abi,
    functionName: "owner",
  })) as Address;
}

function preMigrationSigner(account: Address): {
  privateKey?: `0x${string}`;
  account?: Address;
} {
  return sameAddress(account, DEFAULT_ANVIL_DEPLOYER)
    ? { privateKey: DEFAULT_ANVIL_KEY }
    : { account };
}

function adminSigner(account: Address): {
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
} {
  return sameAddress(account, DEFAULT_ANVIL_DEPLOYER)
    ? { privateKey: DEFAULT_ANVIL_KEY }
    : { impersonateAccount: account };
}

async function verifyV2Registrar(
  opts: RootRolesOptions & { ethRegistrar?: Address },
) {
  await verifyRootRoles(opts, v2RegistrarTarget(opts.ethRegistrar));
}

// Asserts the state a renewal through `ETHRenewerV1` actually needs, which is more
// than the controller grant: `renew()` syncs the `NameWrapper` expiry through the
// owner-gated `addController`, so the renewer has to own the v1 `BaseRegistrar` as
// well. Checking only the controller bit reports a phase that cannot renew as done.
export async function verifyV1Renewer(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  ethRenewerV1?: Address;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const ethRenewerV1 = resolveDeploymentAddress(
    opts.ethRenewerV1,
    deploymentsDir,
    deploymentNetwork,
    "ETHRenewerV1",
  );
  const baseRegistrar = requireV1Deployment(
    opts.network,
    V1_BASE_REGISTRAR_NAME,
    opts,
  );

  const authorized = (await client.readContract({
    address: baseRegistrar.address,
    abi: baseRegistrar.abi,
    functionName: "controllers",
    args: [ethRenewerV1],
  })) as boolean;
  console.log(`ETHRenewerV1 v1 registrar controller: ${authorized}`);
  if (!authorized) {
    throw new Error(
      `ETHRenewerV1 ${ethRenewerV1} is not an authorized v1 BaseRegistrar controller`,
    );
  }

  const registrarOwner = (await client.readContract({
    address: baseRegistrar.address,
    abi: baseRegistrar.abi,
    functionName: "owner",
  })) as Address;
  console.log(`v1 BaseRegistrar owner: ${registrarOwner}`);
  if (!sameAddress(registrarOwner, ethRenewerV1)) {
    throw new Error(
      `v1 BaseRegistrar is owned by ${registrarOwner}, not ETHRenewerV1 ${ethRenewerV1}; renewals would revert in syncWrapper`,
    );
  }
}

async function verifyUrp(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  topUrp?: Address;
  managedUrp?: Address;
  expectedTopImplementation?: Address;
  expectedManagedImplementation?: Address;
  // Whoever administers the managed URP can change resolution for every client
  // the top URP serves, so the admin is checked as strictly as the implementation.
  expectedManagedAdmin?: Address;
  deploymentsDir?: string;
  deploymentNetwork?: string;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain);
  const topUrp = opts.topUrp ?? DEPLOYED_UNIVERSAL_RESOLVER_PROXY;
  const managedUrp = resolveDeploymentAddress(
    opts.managedUrp,
    deploymentsDir,
    deploymentNetwork,
    "ManagedUniversalResolverProxy",
  );
  const top = getContract({
    address: topUrp,
    abi: Artifact_UpgradableUniversalResolverProxy.abi,
    client,
  });
  const managed = getContract({
    address: managedUrp,
    abi: Artifact_UpgradableUniversalResolverProxy.abi,
    client,
  });
  const topAdmin = (await top.read.admin()) as Address;
  const topImplementation = (await top.read.implementation()) as Address;
  const managedAdmin = (await managed.read.admin()) as Address;
  const managedImplementation =
    (await managed.read.implementation()) as Address;

  console.log(`top URP: ${topUrp}`);
  console.log(`top URP admin: ${topAdmin}`);
  console.log(`top URP implementation: ${topImplementation}`);
  console.log(`managed URP: ${managedUrp}`);
  console.log(`managed URP admin: ${managedAdmin}`);
  console.log(`managed URP implementation: ${managedImplementation}`);

  if (
    opts.expectedTopImplementation &&
    !sameAddress(topImplementation, opts.expectedTopImplementation)
  ) {
    throw new Error(
      `top URP implementation is ${topImplementation}, expected ${opts.expectedTopImplementation}`,
    );
  }
  if (
    opts.expectedManagedImplementation &&
    !sameAddress(managedImplementation, opts.expectedManagedImplementation)
  ) {
    throw new Error(
      `managed URP implementation is ${managedImplementation}, expected ${opts.expectedManagedImplementation}`,
    );
  }
  if (
    opts.expectedManagedAdmin &&
    !sameAddress(managedAdmin, opts.expectedManagedAdmin)
  ) {
    throw new Error(
      `managed URP admin is ${managedAdmin}, expected ${opts.expectedManagedAdmin}`,
    );
  }
}

async function switchTopUrpToManaged(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  topUrp?: Address;
  managedUrp?: Address;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
  calldataOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const topUrp = opts.topUrp ?? DEPLOYED_UNIVERSAL_RESOLVER_PROXY;
  const managedUrp = resolveDeploymentAddress(
    opts.managedUrp,
    deploymentsDir,
    deploymentNetwork,
    "ManagedUniversalResolverProxy",
  );
  // When the top URP already fronts the managed URP (the reuse flow), the switch
  // is already done — never touch the externally-administered top URP.
  const currentTopImplementation = (await client.readContract({
    address: topUrp,
    abi: Artifact_UpgradableUniversalResolverProxy.abi,
    functionName: "implementation",
  })) as Address;
  if (sameAddress(currentTopImplementation, managedUrp)) {
    console.log(`top URP already fronts managed URP: ${managedUrp}`);
    return;
  }
  const minedIn = await sendAdminWrite({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    target: {
      address: topUrp,
      abi: Artifact_UpgradableUniversalResolverProxy.abi,
    },
    functionName: "upgradeTo",
    args: [managedUrp],
    calldataLabel: "switch UniversalResolverProxy to managed URP",
    receiptLabel: "switch top URP to managed URP",
    privateKey: opts.privateKey,
    impersonateAccount: opts.impersonateAccount,
    calldataOnly: opts.calldataOnly,
  });
  if (opts.calldataOnly) return;
  const actualImplementation = await readContractAtBlock<Address>(
    client,
    {
      address: topUrp,
      abi: Artifact_UpgradableUniversalResolverProxy.abi,
      functionName: "implementation",
    },
    minedIn,
  );
  if (!sameAddress(actualImplementation, managedUrp)) {
    throw new Error(`top URP implementation mismatch: ${actualImplementation}`);
  }
  console.log(`top URP implementation: ${actualImplementation}`);
}

async function upgradeManagedUrp(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  managedUrp?: Address;
  implementation?: Address;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
  calldataOnly?: boolean;
}) {
  const deploymentNetwork = opts.deploymentNetwork ?? opts.network;
  const deploymentsDir = opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const chain = migrationChain(opts);
  const client = publicClient(opts.rpcUrl, chain, opts.provider);
  const managedUrp = resolveDeploymentAddress(
    opts.managedUrp,
    deploymentsDir,
    deploymentNetwork,
    "ManagedUniversalResolverProxy",
  );
  const implementation = resolveDeploymentAddress(
    opts.implementation,
    deploymentsDir,
    deploymentNetwork,
    "UniversalResolverV2",
  );
  // When reusing an existing managed URP that already fronts this implementation
  // (e.g. a deterministic redeploy to the same address), the upgrade is a no-op
  // and the proxy reverts with SameImplementation; treat it as already done.
  const currentImplementation = (await client.readContract({
    address: managedUrp,
    abi: Artifact_UpgradableUniversalResolverProxy.abi,
    functionName: "implementation",
  })) as Address;
  if (sameAddress(currentImplementation, implementation)) {
    console.log(`managed URP already at implementation: ${implementation}`);
    return;
  }
  const minedIn = await sendAdminWrite({
    client,
    chain,
    rpcUrl: opts.rpcUrl,
    provider: opts.provider,
    target: {
      address: managedUrp,
      abi: Artifact_UpgradableUniversalResolverProxy.abi,
    },
    functionName: "upgradeTo",
    args: [implementation],
    calldataLabel: "upgrade managed URP",
    receiptLabel: "upgrade managed URP",
    privateKey: opts.privateKey,
    impersonateAccount: opts.impersonateAccount,
    calldataOnly: opts.calldataOnly,
  });
  if (opts.calldataOnly) return;
  const actualImplementation = await readContractAtBlock<Address>(
    client,
    {
      address: managedUrp,
      abi: Artifact_UpgradableUniversalResolverProxy.abi,
      functionName: "implementation",
    },
    minedIn,
  );
  if (!sameAddress(actualImplementation, implementation)) {
    throw new Error(
      `managed URP implementation mismatch: ${actualImplementation}`,
    );
  }
  console.log(`managed URP implementation: ${actualImplementation}`);
}

type DeployV2Options = {
  network: MigrationNetwork;
  rpcUrl?: string;
  chainId?: string;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  saveDeployments?: boolean;
  fresh?: boolean;
  tags?: readonly string[];
  tenderly?: boolean;
  includeTestnetPremigrationRegistrar?: boolean;
  deferV1OwnerTransactions?: boolean;
  deferredV1OwnerTransactionsFile?: string;
  cleanTestnet?: boolean;
  deployer?: AccountDefinition;
  deployerPrivateKey?: `0x${string}`;
  owner?: AccountDefinition;
  ownerPrivateKey?: `0x${string}`;
  urManager?: AccountDefinition;
  urManagerPrivateKey?: `0x${string}`;
  v1Owner?: AccountDefinition;
  v1OwnerPrivateKey?: `0x${string}`;
  impersonateV1Owner?: boolean;
  rpcCompatibility?: boolean;
  debugRpc?: boolean;
  provider?: RpcProvider;
  // Leave the `.eth` registry's parent where it is, for `phase set-eth-parent` to
  // move once a root registry redeploy has been checked.
  deferEthParent?: boolean;
};

type DeployV1Options = {
  network: MigrationNetwork;
  rpcUrl?: string;
  chainId?: string;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  saveDeployments?: boolean;
  tenderly?: boolean;
  deployer?: AccountDefinition;
  deployerPrivateKey?: `0x${string}`;
  owner?: AccountDefinition;
  ownerPrivateKey?: `0x${string}`;
  rpcCompatibility?: boolean;
  debugRpc?: boolean;
  provider?: RpcProvider;
};

type RunForkFullOptions = {
  network: MigrationNetwork;
  rpcUrl?: string;
  provider?: RpcProvider;
  direct?: boolean;
  chainId?: string;
  port?: string;
  csvFile: string;
  batchSize?: string;
  initialLimit?: string;
  finishLimit?: string;
  workDir?: string;
  saveDeployments?: boolean;
  deploymentsDir?: string;
  deploymentNetwork?: string;
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
  tenderly?: boolean;
  includeTestnetPremigrationRegistrar?: boolean;
  cleanTestnet?: boolean;
  rpcStateControls?: boolean;
  debugRpc?: boolean;
  keepAnvil?: boolean;
  snapshotFile?: string;
  deployer?: Address;
  deployerPrivateKey?: `0x${string}`;
  owner?: Address;
  ownerPrivateKey?: `0x${string}`;
  nameOwner?: Address;
  v1Owner?: Address;
  v1OwnerPrivateKey?: `0x${string}`;
  urManager?: Address;
  urManagerPrivateKey?: `0x${string}`;
  resumeFromPhase?: string;
  // Fail rather than silently running a reduced set of smoke checks.
  requireFullCoverage?: boolean;
  // Extra names to snapshot across the resolution cutover, comma-separated.
  resolutionNames?: string;
};

type RunCleanTestnetFullOptions = Omit<
  RunForkFullOptions,
  "csvFile" | "resumeFromPhase" | "direct" | "keepAnvil"
> & {
  csvFile?: string;
  resumeExistingDeployments?: boolean;
};

function uniqueTags(tags: readonly (string | undefined)[]): string[] {
  return [...new Set(tags.filter((tag): tag is string => Boolean(tag)))];
}

function normalizeAccountAddress(value: AccountDefinition): AccountDefinition {
  if (
    typeof value === "string" &&
    value.startsWith("0x") &&
    value.length === 42
  ) {
    return value.toLowerCase() as Address;
  }
  return value;
}

function normalizeAccountType(value: AccountType): AccountType {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, account]) => [
        key,
        normalizeAccountAddress(account as AccountDefinition),
      ]),
    ) as AccountType;
  }
  return normalizeAccountAddress(value as AccountDefinition);
}

function signerAccountDefinition(
  privateKey: `0x${string}` | undefined,
  fallback: AccountDefinition | undefined,
): AccountDefinition | undefined {
  return privateKey
    ? (`privateKey:${privateKey}` as AccountDefinition)
    : fallback;
}

function keyAddress(
  privateKey: `0x${string}` | undefined,
): Address | undefined {
  return privateKey ? privateKeyToAccount(privateKey).address : undefined;
}

function privateKeyForAddress(
  address: Address,
  keys: PrivateKeyOptions,
): `0x${string}` | undefined {
  const expected = getAddress(address);
  const entries = [
    keys.deployerPrivateKey,
    keys.ownerPrivateKey,
    keys.v1OwnerPrivateKey,
    keys.urManagerPrivateKey,
  ];
  return entries.find((privateKey) => {
    const account = keyAddress(privateKey);
    return account !== undefined && getAddress(account) === expected;
  });
}

function requirePrivateKeyForAddress(
  address: Address,
  keys: PrivateKeyOptions,
  label: string,
): `0x${string}` {
  const privateKey = privateKeyForAddress(address, keys);
  if (!privateKey) {
    throw new Error(
      `${label} ${address} is not backed by a configured private key`,
    );
  }
  return privateKey;
}

function applyAccountOverride(
  accounts: Record<string, AccountType>,
  name: string,
  value: AccountDefinition | undefined,
) {
  if (value !== undefined) {
    accounts[name] = { default: normalizeAccountAddress(value) };
  }
}

// Returns the first candidate key that controls `target`, or — when no target
// address is known — the first available key. Used so an owner/admin private
// key is only applied when it actually signs for the resolved account, keeping
// an explicit or network-default owner (e.g. the mainnet DAO) from being
// silently replaced by a fallback deployer key.
function signerKeyForAccount(
  target: Address | undefined,
  candidates: Array<`0x${string}` | undefined>,
): `0x${string}` | undefined {
  const keys = candidates.filter((key): key is `0x${string}` => Boolean(key));
  if (!target) return keys[0];
  return keys.find((key) =>
    sameAddress(privateKeyToAccount(key).address, target),
  );
}

// Resolve env-configured signer keys for the standalone rehearsal CLIs, attaching
// each key only when it controls the requested account so an env key is never used
// to sign for a different address. Used by the direct/real-RPC paths that lack the
// impersonation a local node or Tenderly fork would provide.
function envMigrationSignerKeys(accounts: {
  deployer?: Address;
  owner?: Address;
  v1Owner?: Address;
  urManager?: Address;
}): PrivateKeyOptions {
  const deployerKey = envPrivateKey("DEPLOYER_KEY");
  return {
    deployerPrivateKey: signerKeyForAccount(accounts.deployer, [deployerKey]),
    ownerPrivateKey: signerKeyForAccount(accounts.owner, [
      envPrivateKey("OWNER_KEY"),
      deployerKey,
    ]),
    v1OwnerPrivateKey: signerKeyForAccount(accounts.v1Owner, [
      envPrivateKey("SEPOLIA_V1_OWNER_KEY", "V1_OWNER_KEY"),
      deployerKey,
    ]),
    urManagerPrivateKey: signerKeyForAccount(accounts.urManager, [
      envPrivateKey("UR_MANAGER_KEY"),
      deployerKey,
    ]),
  };
}

function addressForImpersonation(
  account: AccountDefinition | undefined,
  fallback: Address,
  name: string,
): Address {
  if (account === undefined) return fallback;
  if (
    typeof account === "string" &&
    account.startsWith("0x") &&
    account.length === 42
  ) {
    return getAddress(account) as Address;
  }
  throw new Error(
    `${name} impersonation requires an address or omitted account override`,
  );
}

function chainIdOverrideProvider(
  provider: RpcProvider,
  chainId: number,
): RpcProvider {
  return {
    async request(args) {
      if (args.method === "eth_chainId") {
        return `0x${chainId.toString(16)}`;
      }
      return provider.request(args);
    },
  };
}

function buildDeployV2RockethConfig(
  opts: DeployV2Options,
  chainId: number,
  chain: Chain,
): UserConfig<any, any> {
  const network = NETWORKS[opts.network];
  const deploymentNetwork = opts.deploymentNetwork ?? network.environment;
  const baseConfig = rockethConfig as UserConfig<any, any>;
  const impersonatedV1Owner = opts.impersonateV1Owner
    ? addressForImpersonation(opts.v1Owner, network.defaultV1Owner, "v1Owner")
    : undefined;
  const signerProvider = impersonatedV1Owner
    ? impersonationProvider(opts)
    : undefined;
  const accounts = Object.fromEntries(
    Object.entries(baseConfig.accounts ?? {}).map(([name, account]) => [
      name,
      normalizeAccountType(account as AccountType),
    ]),
  ) as Record<string, AccountType>;
  applyAccountOverride(
    accounts,
    "deployer",
    signerAccountDefinition(opts.deployerPrivateKey, opts.deployer),
  );
  applyAccountOverride(
    accounts,
    "owner",
    signerAccountDefinition(opts.ownerPrivateKey, opts.owner),
  );
  applyAccountOverride(
    accounts,
    "urManager",
    signerAccountDefinition(opts.urManagerPrivateKey, opts.urManager),
  );
  applyAccountOverride(
    accounts,
    "v1Owner",
    signerAccountDefinition(opts.v1OwnerPrivateKey, opts.v1Owner),
  );
  if (impersonatedV1Owner) {
    accounts.v1Owner = {
      default: `impersonate:${impersonatedV1Owner.toLowerCase()}`,
    };
  }

  const baseEnvironments = baseConfig.environments ?? {};
  const baseEnvironment = baseEnvironments[network.environment] ?? {};
  const baseEnvironmentTags = baseEnvironment.overrides?.tags ?? [];
  const baseChainTags = [
    ...(baseConfig.chains?.[network.chain.id]?.tags ?? []),
    ...(baseConfig.chains?.[chainId]?.tags ?? []),
  ];
  const tags = uniqueTags([
    opts.network === "sepolia" ? "sepolia" : undefined,
    opts.tags?.includes("hca") ? "hca" : undefined,
    "deferV2Registrar",
    "deferMigration",
    opts.deferEthParent ? "deferEthParent" : undefined,
    opts.tenderly ? "tenderly" : undefined,
    opts.includeTestnetPremigrationRegistrar
      ? "testnet-premigration-registrar"
      : undefined,
    opts.cleanTestnet ? "clean-testnet" : undefined,
    ...network.chainTags,
    ...baseChainTags,
    ...baseEnvironmentTags,
  ]);

  return {
    ...baseConfig,
    deployments: resolve(
      opts.deploymentsDir ?? baseConfig.deployments ?? DEFAULT_DEPLOYMENTS_DIR,
    ),
    accounts,
    signerProtocols: {
      ...(baseConfig.signerProtocols ?? {}),
      ...(opts.rpcUrl
        ? { privateKey: privateKeySignerProtocol(opts.rpcUrl, chain) }
        : {}),
      ...(impersonatedV1Owner && signerProvider
        ? {
            impersonate: async (protocolString: string) => {
              const address = getAddress(
                protocolString.slice("impersonate:".length),
              ).toLowerCase() as Address;
              return {
                type: "remote",
                signer: impersonatedAccountProvider(signerProvider, address),
              };
            },
          }
        : {}),
    } as any,
    chains: {
      ...(baseConfig.chains ?? {}),
      [chainId]: {
        ...(baseConfig.chains?.[network.chain.id] ?? {}),
        ...(baseConfig.chains?.[chainId] ?? {}),
        info: chain,
        ...(opts.rpcUrl ? { rpcUrl: opts.rpcUrl } : {}),
        tags,
      },
    },
    environments: {
      ...baseEnvironments,
      [deploymentNetwork]: {
        ...baseEnvironment,
        chain: chainId,
        overrides: {
          ...baseEnvironment.overrides,
          tags,
        },
      },
    },
  };
}

function buildDeployV1RockethConfig(
  opts: DeployV1Options,
  chainId: number,
  chain: Chain,
): UserConfig<any, any> {
  const network = NETWORKS[opts.network];
  const deploymentNetwork = opts.deploymentNetwork ?? network.environment;
  const baseConfig = rockethConfig as UserConfig<any, any>;
  const accounts = Object.fromEntries(
    Object.entries(baseConfig.accounts ?? {}).map(([name, account]) => [
      name,
      normalizeAccountType(account as AccountType),
    ]),
  ) as Record<string, AccountType>;
  applyAccountOverride(
    accounts,
    "deployer",
    signerAccountDefinition(opts.deployerPrivateKey, opts.deployer),
  );
  applyAccountOverride(
    accounts,
    "owner",
    signerAccountDefinition(opts.ownerPrivateKey, opts.owner),
  );

  // `allow_unsafe` is deliberately absent: it widens the DNS suffix batches past
  // what the fixed gas cap on the TLD-enabling batch can pay for, which leaves no
  // suffix enabled. The narrow batches cost more requests but estimate their own
  // gas and check each suffix first.
  const tags = uniqueTags([
    "test",
    "legacy",
    "use_root",
    opts.tenderly ? "tenderly" : undefined,
  ]);

  return {
    ...baseConfig,
    deployments: resolve(opts.deploymentsDir ?? LOCAL_V1_DEPLOYMENTS_DIR),
    accounts,
    signerProtocols: {
      ...(baseConfig.signerProtocols ?? {}),
      ...(opts.rpcUrl
        ? { privateKey: privateKeySignerProtocol(opts.rpcUrl, chain) }
        : {}),
    },
    chains: {
      ...(baseConfig.chains ?? {}),
      [chainId]: {
        ...(baseConfig.chains?.[network.chain.id] ?? {}),
        ...(baseConfig.chains?.[chainId] ?? {}),
        info: chain,
        ...(opts.rpcUrl ? { rpcUrl: opts.rpcUrl } : {}),
        tags,
      },
    },
    environments: {
      ...(baseConfig.environments ?? {}),
      [deploymentNetwork]: {
        chain: chainId,
        // Our own v1 steps come first so they can seed a deployment the bundled
        // scripts then skip, which is how a bundled step is corrected without
        // modifying the submodule.
        scripts: ["deploy-v1", "lib/ens-contracts/deploy"],
        overrides: { tags },
      },
    },
  };
}

// Normalize the provider (RPC-compatibility shim, chain-id override) and resolve
// the chain id and chain, shared by the v1 and v2 deploy entrypoints.
//
// A deploy given only an RPC URL still hands rocketh a provider of ours. Left to
// itself, rocketh builds an `eip-1193-jsonrpc-provider`, which throws "No Result"
// for any null result. Right after sending a transaction rocketh looks it up by
// hash, and a node that has not seen it yet rightly answers null, so that provider
// stopped a live deploy after its first transaction. Ours returns null as null and
// throws only the errors a node sends.
export async function resolveDeployProviderAndChain(opts: {
  network: MigrationNetwork;
  rpcUrl?: string;
  chainId?: string;
  provider?: RpcProvider;
  rpcCompatibility?: boolean;
  debugRpc?: boolean;
}): Promise<{ provider: RpcProvider; chainId: number; chain: Chain }> {
  const network = NETWORKS[opts.network];
  if (!opts.rpcUrl && !opts.provider) {
    throw new Error("Missing rpcUrl or provider");
  }
  let provider =
    opts.provider && opts.rpcCompatibility
      ? withRpcCompatibility(opts.provider, Boolean(opts.debugRpc))
      : opts.provider;
  const chainId = opts.chainId
    ? parseNumber(opts.chainId, network.chain.id)
    : provider
      ? await getProviderChainId(provider)
      : network.chain.id;
  if (provider && opts.chainId) {
    provider = chainIdOverrideProvider(provider, chainId);
  }
  const chain = forkChain(
    opts.network,
    chainId,
    opts.rpcUrl ?? network.chain.rpcUrls.default.http[0],
  );
  return {
    provider: provider ?? httpRpcProvider(opts.rpcUrl!),
    chainId,
    chain,
  };
}

// Print each deployed contract's address, or a placeholder when the artifact is
// absent from the namespace.
function logDeployedAddresses(
  env: { get(name: string): { address: Address } },
  names: readonly string[],
  prefix = "",
): void {
  for (const name of names) {
    try {
      console.log(`${prefix}${name}: ${env.get(name).address}`);
    } catch {
      console.log(`${prefix}${name}: <not deployed>`);
    }
  }
}

async function deployV1(opts: DeployV1Options) {
  const network = NETWORKS[opts.network];
  const deploymentNetwork = opts.deploymentNetwork ?? network.environment;
  // The v1 deploy scripts refuse to deploy the batch gateway provider without a
  // gateway list. A throwaway v1 stack resolves through the local batch gateway,
  // the same one the devnet setup uses; an operator value still wins.
  process.env.BATCH_GATEWAY_URLS ??= JSON.stringify([LOCAL_BATCH_GATEWAY_URL]);
  const { provider, chainId, chain } =
    await resolveDeployProviderAndChain(opts);
  const env = await loadAndExecuteDeploymentsFromFilesWithConfig(
    {
      environment: deploymentNetwork,
      askBeforeProceeding: false,
      saveDeployments: Boolean(opts.saveDeployments),
      provider: provider as any,
    },
    buildDeployV1RockethConfig(opts, chainId, chain),
  );

  logDeployedAddresses(
    env,
    [
      "ENSRegistry",
      "Root",
      V1_BASE_REGISTRAR_NAME,
      "RegistrarSecurityController",
      "ReverseRegistrar",
      "DefaultReverseRegistrar",
      "NameWrapper",
      "PublicResolver",
      "BatchGatewayProvider",
      "UniversalResolver",
      "MigrationHelper",
    ],
    "v1 ",
  );

  return env;
}

/// Writes the address pages of a persisted deploy. A deploy into the network's
/// canonical namespace inside the canonical tree writes both of the network's
/// pages: the published one, named after the network, and the table beside its
/// records. Any other deploy — a `-fork` rehearsal, a `-clean-` run, a custom
/// `--deployment-network`, or a scratch deployments directory — writes only the
/// table beside its own records, so it never overwrites the network's published
/// addresses with throwaway ones.
async function writeDeploymentAddressPages(args: {
  opts: DeployV2Options;
  deploymentsDir: string;
  deploymentNetwork: string;
  environment: string;
  blockTimes: BlockTimeLookup;
}) {
  const { opts, deploymentsDir, deploymentNetwork, blockTimes } = args;
  if (
    deploymentsDir === resolve(DEFAULT_DEPLOYMENTS_DIR) &&
    deploymentNetwork === opts.network
  ) {
    const paths = await writeNetworkAddressPages({
      deploymentsDir,
      network: deploymentNetwork,
      blockTimes,
    });
    console.log(`address pages: ${paths.join(", ")}`);
    return;
  }
  // A clean testnet deploys its own v1 stack into a separate tree, and those
  // addresses belong in the same table: given only the v2 half, a reader
  // cannot reach the registry the migrated names actually live in. A run
  // against an existing v1 has nothing extra to record.
  const v1Namespace =
    opts.v1DeploymentNetwork ??
    (opts.deploymentNetwork ? args.environment : undefined);
  const v1Root = opts.v1DeploymentsDir
    ? resolve(opts.v1DeploymentsDir)
    : join(deploymentsDir, "v1");
  // Keyed on the run having deployed v1 itself, not on the two namespaces
  // coinciding: a canonical deploy given an explicit `--deployment-network`
  // also matches, and its v1 is the network's real one, not this run's.
  const includesFreshV1 =
    Boolean(opts.cleanTestnet) && v1Namespace !== undefined;
  const path = await writeNamespaceAddressTable({
    deploymentsDir,
    namespace: deploymentNetwork,
    blockTimes,
    extraSections: includesFreshV1
      ? [
          {
            title: "ENSv1 contracts (deployed by this testnet)",
            deploymentsDir: v1Root,
            namespace: v1Namespace,
          },
        ]
      : undefined,
  });
  console.log(
    `address pages: ${path} (namespace ${deploymentNetwork} in ${deploymentsDir} is not the canonical ${opts.network} deployment, so its published page is left alone)`,
  );
}

export async function deployV2(opts: DeployV2Options) {
  const network = NETWORKS[opts.network];
  const deploymentNetwork = opts.deploymentNetwork ?? network.environment;
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  // A fresh deployment archives any existing namespace and therefore must
  // persist the new one, so it implies saving regardless of the flag.
  const persist = Boolean(opts.saveDeployments) || Boolean(opts.fresh);
  if (opts.fresh && isHCAOnlyDeployment(opts.tags)) {
    throw new Error(
      "an HCA-only deploy requires --resume because it reuses the existing core deployments",
    );
  }
  const { provider, chainId, chain } =
    await resolveDeployProviderAndChain(opts);
  if (opts.deferV1OwnerTransactions && !opts.deferredV1OwnerTransactionsFile) {
    throw new Error(
      "deferring v1 owner transactions requires an output file; pass --deferred-v1-owner-transactions-file so the deferred calldata is persisted for execute-owner-txs",
    );
  }
  if (opts.deferredV1OwnerTransactionsFile) {
    const file = resolve(opts.deferredV1OwnerTransactionsFile);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "");
  }
  if (opts.impersonateV1Owner) {
    const v1Owner = addressForImpersonation(
      opts.v1Owner,
      network.defaultV1Owner,
      "v1Owner",
    );
    await impersonate(impersonationProvider(opts) ?? provider, v1Owner);
  }

  if (opts.fresh) {
    archiveExistingDeploymentNamespace(deploymentsDir, deploymentNetwork);
  }
  // Pinned mocks only exist on public testnets; mainnet wires real tokens.
  if (chainId === sepolia.id) {
    carryPinnedMockTokens(deploymentsDir, deploymentNetwork, chainId);
  }
  // The records' addresses before the run, to tell whether it deployed anything.
  const addressesBefore = new Map(
    [...readNamespaceRecords(deploymentsDir, deploymentNetwork)].map(
      ([name, record]) => [name, record.address?.toLowerCase()],
    ),
  );

  const env = await loadAndExecuteDeploymentsFromFilesWithConfig(
    {
      environment: deploymentNetwork,
      askBeforeProceeding: false,
      saveDeployments: persist,
      tags: opts.tags ? [...opts.tags] : [...MIGRATION_DEPLOY_TAGS],
      provider: provider as any,
      extra: {
        v1DeploymentsDir: opts.v1DeploymentsDir,
        v1DeploymentNetwork:
          opts.v1DeploymentNetwork ??
          (opts.deploymentNetwork ? network.environment : undefined),
        deferV1OwnerTransactions: opts.deferV1OwnerTransactions,
        deferredV1OwnerTransactionsFile: opts.deferredV1OwnerTransactionsFile,
      },
    },
    buildDeployV2RockethConfig(opts, chainId, chain),
  );

  if (persist) {
    const changed = [
      ...readNamespaceRecords(deploymentsDir, deploymentNetwork),
    ].some(
      ([name, record]) =>
        addressesBefore.get(name) !== record.address?.toLowerCase(),
    );
    recordDeploymentMetadata(
      deploymentsDir,
      deploymentNetwork,
      chainId,
      changed,
    );
  }

  logDeployedAddresses(env, [
    "ETHRegistry",
    "UserRegistryImpl",
    "PermissionedResolverImpl",
    "BatchRegistrar",
    "ENSV1Resolver",
    "ETHRegistrar",
    "ETHRenewerV1",
    "UnlockedMigrationController",
    "LockedMigrationController",
    "UniversalResolverV2",
    "UniversalResolverV1",
    "ManagedUniversalResolverProxy",
    "UpgradableUniversalResolverProxy",
    "ReverseRegistrarAdapter",
    "DefaultReverseRegistrarAdapter",
    "DefaultReverseRegistrarHCAAdapter",
    "MockRegistrationIntentExecutor",
    "HCAOwnerAndSessionValidator",
    "StandaloneHCAFactory",
    "HCAUpgradeSet",
    "StandaloneHCAImplementation",
  ]);

  if (persist) {
    try {
      await writeDeploymentAddressPages({
        opts,
        deploymentsDir,
        deploymentNetwork,
        environment: network.environment,
        blockTimes: rpcBlockTimes(provider),
      });
    } catch (error) {
      // Every contract is deployed and recorded by now, so a page that cannot be
      // written, such as when the RPC refuses the reads of block times, must not
      // stop the steps that follow the deploy.
      console.warn(
        `address pages: not written (${error instanceof Error ? error.message : error}); write them with \`bun run docs:addresses --network ${deploymentNetwork}\``,
      );
    }
  }

  return env;
}

// Contracts every v2 namespace describes, keyed by the field the migration code
// refers to them by.
const V2_REQUIRED_DEPLOYMENTS = {
  ethRegistry: "ETHRegistry",
  batchRegistrar: "BatchRegistrar",
  ensV1Resolver: "ENSV1Resolver",
  ethRegistrar: "ETHRegistrar",
  unlockedMigrationController: "UnlockedMigrationController",
  lockedMigrationController: "LockedMigrationController",
  migrationHelper: "MigrationHelper",
  universalResolverV2: "UniversalResolverV2",
  managedUrp: "ManagedUniversalResolverProxy",
  topUrp: "UpgradableUniversalResolverProxy",
  graveyard: "Graveyard",
} as const;

// Contracts only some networks or deploy modes carry: the mock payment tokens exist
// where no real ones are whitelisted, and the testnet helpers only on testnets.
const V2_OPTIONAL_DEPLOYMENTS = {
  ethRenewerV1: "ETHRenewerV1",
  mockUsdc: "MockUSDC",
  testnetV1PremigrationRegistrar: "TestnetV1PremigrationRegistrar",
} as const;

type V2MigrationDeployments = {
  [K in keyof typeof V2_REQUIRED_DEPLOYMENTS]: JsonDeployment;
} & {
  [K in keyof typeof V2_OPTIONAL_DEPLOYMENTS]: JsonDeployment | null;
};

// Build the deployment set from whichever pair of lookups the caller has: reading
// artifacts off disk, or querying a live deploy environment.
function mapV2MigrationDeployments(
  required: (name: string) => JsonDeployment,
  optional: (name: string) => JsonDeployment | null,
): V2MigrationDeployments {
  const deployments: Record<string, JsonDeployment | null> = {};
  for (const [field, name] of Object.entries(V2_REQUIRED_DEPLOYMENTS)) {
    deployments[field] = required(name);
  }
  for (const [field, name] of Object.entries(V2_OPTIONAL_DEPLOYMENTS)) {
    deployments[field] = optional(name);
  }
  return deployments as V2MigrationDeployments;
}

function loadV2MigrationDeployments(
  deploymentsDir: string,
  deploymentNetwork: string,
): V2MigrationDeployments {
  return mapV2MigrationDeployments(
    (name) => loadV2Deployment(deploymentsDir, deploymentNetwork, name),
    (name) => maybeLoadV2Deployment(deploymentsDir, deploymentNetwork, name),
  );
}

function collectV2MigrationDeployments(
  deployEnv: Awaited<ReturnType<typeof deployV2>>,
): V2MigrationDeployments {
  return mapV2MigrationDeployments(
    (name) => deployEnv.get(name),
    (name) => deployEnv.getOrNull(name),
  );
}

async function disableAndVerifyBatchRegistrar(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId: string;
  registry: Address;
  batchRegistrar: Address;
  deploymentsDir: string;
  deploymentNetwork: string;
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
}) {
  await disableBatchRegistrar(opts);
  await verifyBatchRegistrarDisabled(opts);
}

// The smoke checks a rehearsal reports on. Naming each once keeps the "not
// exercised" and "still exercised" lists describing the same check in the same
// words, so a reader can line the two up.
const SMOKE_CHECKS = {
  v1Registration: "live v1 registration before the phase 3 freeze",
  freezeRejection:
    "the phase 3 freeze rejecting a registration that previously succeeded",
  reservedAssertions: "the pre-migration RESERVED assertions",
  migration: "the v1 → v2 migration smoke, unwrapped and wrapped",
  preEnableMigrationRejection:
    "the migration controllers rejecting a migration before phase 6 grants them REGISTER_RESERVED",
  reservedRejection: "the phase 6 rejection of a pre-migrated reserved name",
  renewal:
    "the ETHRenewerV1 renewal smoke, and with it the v1 ↔ v2 expiry-sync invariant",
  preEnableRejection:
    "the v2 registrar rejecting a registration before phase 6 grants it REGISTRAR",
  paidRegistration:
    "every paid-registration smoke — the ETHRegistrar commit/reveal, pricing, and ERC-20 payment path",
  deployAndPreMigration:
    "the deploy, and pre-migration of the CSV names into v2 (phases 1, 2 and 5)",
  freezeAndHandoff:
    "the phase 3 freeze of the v1 registrars, and the v1 authorization handoff",
  renewerAuthorization:
    "phase 4 authorizing ETHRenewerV1 and handing it the v1 BaseRegistrar, the state a renewal needs",
  freshV2Registration:
    "a fresh v2 registration through the ETHRegistrar commit/reveal and ERC-20 payment path",
  registryHandover:
    "the registry handover, leaving the deployer no v2 authority, the owner every safe root role on both registries, the name owner the eth and reverse tokens, and both registries emancipated",
} as const;

// One condition that stopped a rehearsal from covering everything, together with
// the checks it cost and the way to exercise them. Skips are filed under their
// cause rather than listed flat: several checks usually fall to a single condition,
// and a flat list reads as several independent problems.
type CoverageGap = {
  /** Short name for the condition, also used to merge later skips into it. */
  cause: string;
  why: string[];
  checks: string[];
  remedy: string[];
};

// Renders the end-of-run coverage report: the cause first, then what it cost, then
// what still ran, then what to run instead. A reader reaching this line has just
// watched a long rehearsal report success and needs to know how much that is worth.
function reportCoverage(opts: {
  skipped: CoverageGap[];
  covered: string[];
}): void {
  console.log("");
  if (opts.skipped.length === 0) {
    console.log("coverage: all smoke checks ran");
    return;
  }
  console.log("coverage: this rehearsal ran a reduced set of smoke checks.");
  for (const gap of opts.skipped) {
    console.log("");
    console.log(`  why: ${gap.why[0]}`);
    for (const line of gap.why.slice(1)) console.log(`  ${line}`);
    console.log("");
    console.log("  not exercised:");
    for (const check of gap.checks) console.log(`    - ${check}`);
    console.log("");
    for (const line of gap.remedy) console.log(`  ${line}`);
  }
  if (opts.covered.length > 0) {
    console.log("");
    console.log("  still exercised:");
    for (const check of opts.covered) console.log(`    - ${check}`);
  }
}

// Options selecting an optional ENSv1 fixture cohort for a rehearsal. Absent
// `fixtureRoot`, the whole stage is skipped and the rehearsal is unchanged.
export type FixtureRehearsalOptions = {
  fixtureRoot?: string;
  fixtureScenarios?: string;
  fixtureTiers?: string;
  fixtureIds?: string;
  fixtureLimit?: string;
  fixtureReplicasPerVector?: string;
  fixtureActorMnemonic?: string;
  fixturePrivateKey?: string;
  fixtureOwnerKey?: string;
};

// The corpus needs an operator account and a set of actor accounts. On a
// state-controlled RPC both are generated per run and funded directly, which
// keeps a rehearsal from depending on funded keys and from inheriting the
// EIP-7702 delegations that the well-known test accounts carry on live chains.
// The generated mnemonic is written beside the run state so a resumed rehearsal
// addresses the same actors.
async function fixtureRunOptions(
  opts: RunForkFullOptions & FixtureRehearsalOptions,
  base: {
    rpcUrl: string;
    chainId: number;
    client: ReturnType<typeof publicClient>;
    deploymentsDir: string;
    deploymentNetwork: string;
    v1DeploymentsDir?: string;
    v1DeploymentNetwork?: string;
    workDir: string;
    useRpcStateControls: boolean;
    v1Owner: Address;
  },
): Promise<any | null> {
  if (!opts.fixtureRoot) return null;
  const fixtureWorkDir = join(base.workDir, "fixture");
  mkdirSync(fixtureWorkDir, { recursive: true });

  const mnemonicFile = join(fixtureWorkDir, "actor-mnemonic.txt");
  let actorMnemonic =
    opts.fixtureActorMnemonic ?? process.env.MIGRATION_FIXTURE_ACTOR_MNEMONIC;
  if (!actorMnemonic && existsSync(mnemonicFile)) {
    actorMnemonic = readFileSync(mnemonicFile, "utf8").trim();
  }
  if (!actorMnemonic) {
    if (!base.useRpcStateControls) {
      throw new Error(
        "--fixture-root on a live RPC requires --fixture-actor-mnemonic or MIGRATION_FIXTURE_ACTOR_MNEMONIC",
      );
    }
    actorMnemonic = generateMnemonic(englishWordlist);
    writeFileSync(mnemonicFile, `${actorMnemonic}\n`);
  }

  const keyFile = join(fixtureWorkDir, "operator-key.txt");
  let privateKey =
    opts.fixturePrivateKey ?? process.env.MIGRATION_FIXTURE_PRIVATE_KEY;
  if (!privateKey && existsSync(keyFile)) {
    privateKey = readFileSync(keyFile, "utf8").trim();
  }
  if (!privateKey) {
    if (!base.useRpcStateControls) {
      throw new Error(
        "--fixture-root on a live RPC requires --fixture-private-key or MIGRATION_FIXTURE_PRIVATE_KEY",
      );
    }
    privateKey = generatePrivateKey();
    writeFileSync(keyFile, `${privateKey}\n`);
  }

  if (base.useRpcStateControls) {
    const operator = privateKeyToAccount(privateKey as `0x${string}`);
    await setBalance(base.client, operator.address);
    for (let index = 0; index < ACTOR_ALIASES.length; index += 1) {
      const actor = mnemonicToAccount(actorMnemonic, { accountIndex: index });
      await setBalance(base.client, actor.address);
    }
  }

  return {
    network: opts.network,
    rpcUrl: base.rpcUrl,
    chainId: String(base.chainId),
    fixtureRoot: resolve(opts.fixtureRoot),
    workDir: fixtureWorkDir,
    deploymentsDir: base.deploymentsDir,
    deploymentNetwork: base.deploymentNetwork,
    v1DeploymentsDir: base.v1DeploymentsDir,
    v1DeploymentNetwork: base.v1DeploymentNetwork,
    fixturePrivateKey: privateKey,
    fixtureActorMnemonic: actorMnemonic,
    // Seeding registers through the v1 controller. On a chain a previous
    // migration already froze, the corpus cannot be created until that
    // controller is re-authorised, which only the v1 owner can do.
    v1Owner: base.v1Owner,
    v1OwnerKey: opts.v1OwnerPrivateKey,
    fixtureLimit: opts.fixtureLimit,
    fixtureTiers: opts.fixtureTiers,
    fixtureScenarios: opts.fixtureScenarios,
    fixtureIds: opts.fixtureIds,
    fixtureReplicasPerVector: opts.fixtureReplicasPerVector,
    rpcStateControls: base.useRpcStateControls,
    fixtureOwnerKey: opts.fixtureOwnerKey,
  };
}

export async function runForkFull(opts: RunForkFullOptions) {
  if (opts.direct || opts.debugRpc)
    installRpcCompatibility(Boolean(opts.debugRpc));
  const resumeFromPhase = parseResumeFromPhase(opts.resumeFromPhase);
  const network = NETWORKS[opts.network];
  const forkRpcUrl = requireRpcUrl(opts, opts.network);
  const port = parseNumber(opts.port, network.defaultForkPort);
  const chainId = parseNumber(opts.chainId, network.chain.id);
  const rpcUrl = opts.direct ? forkRpcUrl : `http://127.0.0.1:${port}`;
  const chain = forkChain(opts.network, chainId, rpcUrl);
  const provider = opts.provider;
  // State controls (impersonation, time travel, setBalance) are only available on
  // simulated RPCs: the local Anvil fork, other local nodes, or Tenderly forks.
  const useRpcStateControls =
    opts.rpcStateControls ?? (Boolean(opts.tenderly) || isLocalRpcUrl(rpcUrl));
  const keys: PrivateKeyOptions = {
    deployerPrivateKey: opts.deployerPrivateKey,
    ownerPrivateKey: opts.ownerPrivateKey,
    v1OwnerPrivateKey: opts.v1OwnerPrivateKey,
    urManagerPrivateKey: opts.urManagerPrivateKey,
  };
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  // A rehearsal deploys into its own namespace rather than the canonical one. The
  // live namespace describes contracts that exist on the real chain — including
  // proxies whose admin is a real account — so deploying into it makes phase 1 try
  // to adopt and upgrade them, which fails on a fork with an opaque proxy-ownership
  // error. `-fork` namespaces are already gitignored for exactly this purpose.
  const deploymentNetwork =
    opts.deploymentNetwork ?? `${network.environment}-fork`;
  // Phase 3's controller audit reads the active deployment's handoff contracts off
  // disk to tell them apart from a superseded deployment's, so a rehearsal has to
  // persist them — whichever namespace it deployed into. Gating this on the
  // automatic `-fork` namespace meant a run given `--deployment-network` wrote no
  // artifacts and then threw in phase 3 for want of them. Writing into the
  // throwaway `-fork` namespace costs nothing either: it is gitignored and
  // re-created by the next run.
  const saveDeployments = true;
  const v1Deployments = {
    v1DeploymentsDir: opts.v1DeploymentsDir,
    v1DeploymentNetwork: opts.v1DeploymentNetwork,
  };
  if (resumeFromPhase !== undefined && !opts.workDir) {
    throw new Error("--resume-from-phase requires --work-dir");
  }
  const workDir = resolve(
    opts.workDir ??
      join(tmpdir(), `enschain-${opts.network}-migration-${Date.now()}`),
  );
  mkdirSync(workDir, { recursive: true });

  const transformedCsv = join(workDir, "premigration.csv");
  if (resumeFromPhase === 2) {
    if (!existsSync(transformedCsv)) {
      throw new Error(
        `Cannot resume phase 2 without existing transformed CSV: ${transformedCsv}`,
      );
    }
    console.log(
      `resuming from phase 2 with pre-migration CSV: ${transformedCsv}`,
    );
  } else {
    const totalRows = transformCsvForPreMigration(
      resolve(opts.csvFile),
      transformedCsv,
    );
    console.log(
      `prepared pre-migration CSV with ${totalRows} labels: ${transformedCsv}`,
    );
  }

  const anvil = opts.direct
    ? null
    : Bun.spawn(
        [
          "anvil",
          "--fork-url",
          forkRpcUrl,
          "--host",
          "127.0.0.1",
          "--port",
          String(port),
          "--chain-id",
          String(chainId),
          // The forked chains verify P-256 DNSSEC signatures through a precompile
          // that Anvil leaves out unless told to run this hardfork. Without it,
          // gasless DNS names resolve to nothing on the fork.
          "--hardfork",
          "osaka",
          // A rehearsal reads far more state than a provider plan is sized for, in
          // bursts. Anvil's default retry budget turns the first sustained rate
          // limit into a failed read and kills the run, so it waits instead.
          "--retries",
          String(FORK_UPSTREAM_RETRIES),
          "--fork-retry-backoff",
          String(FORK_UPSTREAM_RETRY_BACKOFF_MS),
        ],
        { stdout: "ignore", stderr: "inherit" },
      );

  try {
    await waitForRpc(rpcUrl, chain);
    const client = publicClient(rpcUrl, chain, provider);
    if (opts.snapshotFile !== undefined) {
      const snapshotId = await createRpcSnapshot(client);
      saveRpcSnapshotFile(
        opts.snapshotFile,
        snapshotId,
        opts.direct ? network.environment : `${network.environment}-fork`,
      );
      console.log(`pre-rehearsal snapshot: ${snapshotId}`);
      console.log(`snapshot file: ${opts.snapshotFile}`);
    }
    const deployer =
      opts.deployer ?? (opts.direct ? undefined : DEFAULT_ANVIL_DEPLOYER);
    const owner =
      opts.owner ??
      (opts.direct && opts.network === "sepolia"
        ? undefined
        : network.defaultOwner);
    const urManager =
      opts.urManager ?? (opts.direct ? undefined : DEFAULT_ANVIL_DEPLOYER);
    if (deployer === undefined) {
      throw new Error(
        "--direct requires --deployer; use the Hardhat fork-full task to derive it from keystore",
      );
    }
    if (owner === undefined) {
      throw new Error(
        "--direct on sepolia requires --owner; use the Hardhat fork-full task to derive it from keystore",
      );
    }
    if (urManager === undefined) {
      throw new Error(
        "--direct requires --ur-manager; use the Hardhat fork-full task to derive it from keystore",
      );
    }
    if (!useRpcStateControls && !opts.deployerPrivateKey) {
      throw new Error(
        "direct migration without RPC state controls requires a deployer private key",
      );
    }
    const v1Owner = opts.v1Owner ?? network.defaultV1Owner;
    const nameOwner = opts.nameOwner ?? network.defaultNameOwner ?? owner;
    if (useRpcStateControls) {
      await setBalance(client, DEFAULT_ANVIL_DEPLOYER);
      await setBalance(client, deployer);
      await setBalance(client, owner);
      await setBalance(client, v1Owner);
      await setBalance(client, urManager);
      await clearAccountDelegations(client, [
        { address: DEFAULT_ANVIL_DEPLOYER, label: "default deployer" },
        { address: deployer, label: "deployer" },
        { address: owner, label: "owner" },
        { address: v1Owner, label: "v1 owner" },
        { address: nameOwner, label: "nameOwner" },
      ]);
    }
    const generatedSmokePrivateKey = useRpcStateControls
      ? generatePrivateKey()
      : undefined;
    const smokeAccount = generatedSmokePrivateKey
      ? privateKeyToAccount(generatedSmokePrivateKey)
      : { address: deployer };
    const smokePrivateKey =
      generatedSmokePrivateKey ??
      privateKeyForAddress(smokeAccount.address, keys);
    const smokeSignerPrivateKey =
      smokePrivateKey ??
      (() => {
        throw new Error(
          `smoke account ${smokeAccount.address} is not backed by a configured private key`,
        );
      })();
    if (useRpcStateControls) {
      await setBalance(client, smokeAccount.address);
    }
    if (opts.direct && useRpcStateControls) {
      await impersonate(client, DEFAULT_ANVIL_DEPLOYER);
      await impersonate(client, deployer);
      await impersonate(client, owner);
      await impersonate(client, v1Owner);
      await impersonate(client, urManager);
    } else if (
      useRpcStateControls &&
      !sameAddress(deployer, DEFAULT_ANVIL_DEPLOYER)
    ) {
      await impersonate(client, deployer);
    }

    const v1BaseRegistrar = requireV1Deployment(
      opts.network,
      V1_BASE_REGISTRAR_NAME,
      v1Deployments,
    );
    const v1RegistrarOwner = (await client.readContract({
      address: v1BaseRegistrar.address,
      abi: v1BaseRegistrar.abi,
      functionName: "owner",
    })) as Address;
    if (useRpcStateControls) await impersonate(client, v1RegistrarOwner);

    // A chain that has already completed the v1 hand-off (phase 3 disabled the
    // v1 registrar controllers) cannot perform a fresh v1 registration, so the
    // live-v1 smokes must be skipped. Detect that from the controller state: a
    // pristine chain (mainnet today) still exercises them while an
    // already-migrated chain (sepolia, or a repeat mainnet run) does not.
    //
    // Every known registration controller is checked, not just the bundled
    // `ETHRegistrarController`. If ENS rotates that one, reading it alone reports a
    // pristine chain as already migrated, which silently drops most of the
    // rehearsal's assertions while it still reports success.
    const v1RegistrationControllers: Array<{
      name: string;
      deployment: JsonDeployment;
    }> = [];
    for (const name of V1_REGISTRATION_CONTROLLER_NAMES) {
      const deployment = loadV1Deployment(opts.network, name, v1Deployments);
      if (deployment) v1RegistrationControllers.push({ name, deployment });
    }
    if (v1RegistrationControllers.length === 0) {
      throw new Error(
        "no v1 registration controller artifacts found: cannot tell a pristine chain from an already-migrated one",
      );
    }
    const enabledV1Controllers: string[] = [];
    for (const entry of v1RegistrationControllers) {
      const enabled = (await client.readContract({
        address: v1BaseRegistrar.address,
        abi: v1BaseRegistrar.abi,
        functionName: "controllers",
        args: [entry.deployment.address],
      })) as boolean;
      if (enabled) enabledV1Controllers.push(entry.name);
    }
    const postMigration = enabledV1Controllers.length === 0;

    // Records what a run did and did not cover, so a rehearsal cannot report success
    // while silently having proven far less than it appears to.
    const skippedCoverage: CoverageGap[] = [];
    const coveredChecks: string[] = [];
    const recordSkipped = (gap: CoverageGap) => {
      const existing = skippedCoverage.find(
        (entry) => entry.cause === gap.cause,
      );
      if (existing) existing.checks.push(...gap.checks);
      else skippedCoverage.push(gap);
    };
    // The paid smokes and the renewal smoke share this condition, so they share one
    // entry rather than appearing as two unrelated problems.
    const noPaymentTokenGap = (checks: string[]): CoverageGap => ({
      cause: "no mintable payment token",
      why: [
        `no free-mint mock token is deployed on ${opts.network} and real USDC could not be`,
        "funded on this fork, so nothing can pay the v2 registrar. This is not expected on a",
        "fork with state controls, which writes a USDC balance for the smoke account directly.",
      ],
      checks,
      remedy: [
        "to exercise these, re-run against a local Anvil fork or a Tenderly virtual testnet, or",
        "add --require-full-coverage to make a run that cannot fund the token fail outright.",
      ],
    });
    if (postMigration) {
      console.log(
        `post-migration mode: no v1 registration controller is authorized (checked ${v1RegistrationControllers
          .map((entry) => entry.name)
          .join(", ")}); skipping live v1 registration smokes`,
      );
      recordSkipped({
        cause: "post-migration mode",
        why: [
          `${opts.network} has already completed the v1 → v2 migration, so the fork starts from a`,
          "chain where no v1 registration controller is authorized on the v1 BaseRegistrar.",
          `Checked: ${v1RegistrationControllers.map((entry) => entry.name).join(", ")}.`,
          "Nothing can register a v1 name, so every check that needs one was skipped. This is",
          `expected on ${opts.network} and is not a failure; the code calls it post-migration mode.`,
        ],
        checks: [
          SMOKE_CHECKS.v1Registration,
          SMOKE_CHECKS.freezeRejection,
          SMOKE_CHECKS.reservedAssertions,
          SMOKE_CHECKS.migration,
          SMOKE_CHECKS.preEnableMigrationRejection,
          SMOKE_CHECKS.reservedRejection,
          SMOKE_CHECKS.renewal,
        ],
        remedy: [
          "to exercise these, rehearse against a chain whose v1 is still live:",
          "  bun run migration -- fork full --network mainnet --csv-file <csv>",
          "  bun run migration -- clean-testnet --network sepolia --rpc-url <url> --deployer <addr>",
        ],
      });
      if (opts.requireFullCoverage) {
        throw new Error(
          "post-migration mode detected but --require-full-coverage was set: the rehearsal would skip the live v1 registration, freeze, and migration smokes",
        );
      }
    } else {
      console.log(
        `pristine chain: v1 registration controllers still authorized (${enabledV1Controllers.join(", ")})`,
      );
    }

    // Re-running against an already-migrated chain leaves the v1 BaseRegistrar
    // owned by the prior deployment's ETHRenewerV1, so every v1-owner-signed
    // write to it reverts. Reclaim ownership before the first such write, which
    // is phase 1's repointing of the v1 `.eth` resolver at ENSV2Resolver — not
    // the phase 3 freeze. (No-op on a pristine chain. Live re-migrations use the
    // standalone `phase reclaim-v1-registrar-ownership` command beforehand.)
    //
    // The superseded deployment's registrars and migration controllers then lose
    // their roles on its registries, as a live re-migration does next.
    if (useRpcStateControls) {
      const priorRenewer = await reclaimV1RegistrarOwnership({
        network: opts.network,
        rpcUrl,
        chainId: String(chainId),
        provider,
        ...v1Deployments,
        v1Owner,
        impersonateOwner: true,
      });
      const superseded = network.environment;
      const supersededRenewer = maybeLoadV2Deployment(
        DEFAULT_DEPLOYMENTS_DIR,
        superseded,
        "ETHRenewerV1",
      );
      if (
        priorRenewer &&
        supersededRenewer &&
        sameAddress(supersededRenewer.address, priorRenewer)
      ) {
        await retirePreviousV2Roles({
          network: opts.network,
          rpcUrl,
          chainId: String(chainId),
          namespaces: [superseded],
          active: { deploymentsDir, namespace: deploymentNetwork },
          impersonateCandidates: [
            deploymentOwner(DEFAULT_DEPLOYMENTS_DIR, superseded),
            namespaceDeployer(DEFAULT_DEPLOYMENTS_DIR, superseded),
          ].filter((address): address is Address => address !== undefined),
        });
      }
    }

    let v2Deployments: V2MigrationDeployments;

    if (resumeFromPhase === 2) {
      console.log("phase 1: skipped; loading saved v2 deployments");
      v2Deployments = loadV2MigrationDeployments(
        deploymentsDir,
        deploymentNetwork,
      );
    } else {
      // The automatic rehearsal namespace describes contracts on a fork that no
      // longer exists. Deploying over it makes rocketh adopt those addresses as
      // live deployments to reuse or upgrade, so it starts empty on every run.
      if (opts.deploymentNetwork === undefined) {
        rmSync(join(deploymentsDir, deploymentNetwork), {
          recursive: true,
          force: true,
        });
      }
      console.log(
        `phase 1: deploy v2 contracts against ${opts.v1DeploymentNetwork ?? network.environment} v1 references`,
      );
      const deployEnv = await deployV2({
        network: opts.network,
        rpcUrl,
        provider,
        rpcCompatibility: Boolean(provider),
        chainId: String(chainId),
        deploymentsDir,
        deploymentNetwork,
        ...v1Deployments,
        saveDeployments,
        tenderly: opts.tenderly,
        includeTestnetPremigrationRegistrar:
          opts.includeTestnetPremigrationRegistrar,
        cleanTestnet: opts.cleanTestnet,
        deployer,
        deployerPrivateKey: opts.deployerPrivateKey,
        owner,
        ownerPrivateKey: opts.ownerPrivateKey,
        v1Owner,
        v1OwnerPrivateKey: opts.v1OwnerPrivateKey,
        // When the v1 owner is not backed by a private key, the deploy must
        // impersonate it so writes signed as the v1 owner (e.g. repointing the
        // .eth resolver) have an unlocked signer on the fork.
        impersonateV1Owner: useRpcStateControls && !opts.v1OwnerPrivateKey,
        urManager,
        urManagerPrivateKey: opts.urManagerPrivateKey,
      });
      if (saveDeployments) {
        console.log(
          `deployment files: ${join(deploymentsDir, deploymentNetwork)}`,
        );
      }

      v2Deployments = collectV2MigrationDeployments(deployEnv);
    }
    const {
      ethRegistry,
      batchRegistrar,
      ensV1Resolver,
      ethRegistrar,
      ethRenewerV1,
      mockUsdc: deployedMockUsdc,
      unlockedMigrationController,
      lockedMigrationController,
      universalResolverV2,
      managedUrp,
      topUrp,
      graveyard,
      testnetV1PremigrationRegistrar,
    } = v2Deployments;

    // Where no free-mint mock exists — mainnet, which whitelists real USDC/DAI — the
    // real token stands in, funded directly on the fork. Without this every
    // paid-registration and renewal smoke is skipped on the network they matter most
    // for, and the ETHRegistrar payment path is never executed anywhere.
    let mockUsdc = deployedMockUsdc;
    let paymentTokenPreFunded = false;
    if (!mockUsdc && useRpcStateControls) {
      try {
        await setErc20Balance({
          client,
          token: MAINNET_USDC,
          account: privateKeyToAccount(smokeSignerPrivateKey).address,
          amount: 10n ** 12n,
          tenderly: isTenderlyVirtualRpc(rpcUrl),
        });
        mockUsdc = { address: MAINNET_USDC, abi: Artifact_MockERC20.abi };
        paymentTokenPreFunded = true;
        console.log(
          `funded ${smokeAccount.address} with real USDC on the fork; paid smokes will run`,
        );
      } catch (error) {
        console.log(
          `could not fund a real payment token on this fork (${errorMessageChain(error)[0]}); paid smokes will be skipped`,
        );
      }
    }

    const batchRegistrarOwner = await readBatchRegistrarOwner({
      network: opts.network,
      rpcUrl,
      chainId: String(chainId),
      batchRegistrar: batchRegistrar.address,
    });
    console.log(`batch registrar owner: ${batchRegistrarOwner}`);
    if (
      useRpcStateControls &&
      !sameAddress(batchRegistrarOwner, DEFAULT_ANVIL_DEPLOYER)
    ) {
      await impersonate(client, batchRegistrarOwner);
    }
    const batchRegistrarSigner = useRpcStateControls
      ? preMigrationSigner(batchRegistrarOwner)
      : {
          privateKey: requirePrivateKeyForAddress(
            batchRegistrarOwner,
            keys,
            "BatchRegistrar owner",
          ),
        };
    const deploymentAdminSigner = useRpcStateControls
      ? adminSigner(batchRegistrarOwner)
      : {
          privateKey: requirePrivateKeyForAddress(
            batchRegistrarOwner,
            keys,
            "deployment admin",
          ),
        };
    // Signer for the v1-owner-gated controller changes (disable registrars,
    // authorize the renewer, hand off ownership). On a fork we impersonate the
    // owner; for a live run we require the key that controls it.
    const v1OwnerSigner:
      | { impersonateOwner: true }
      | { privateKey: `0x${string}` } = useRpcStateControls
      ? { impersonateOwner: true }
      : { privateKey: requirePrivateKeyForAddress(v1Owner, keys, "v1 owner") };

    // Every phase command takes the same description of where it is running and
    // which artifacts describe it. Named once, so a call site below shows only what
    // is particular to that phase.
    const phaseCtx = {
      network: opts.network,
      rpcUrl,
      chainId: String(chainId),
      provider,
      deploymentsDir,
      deploymentNetwork,
    };
    const phaseV1Ctx = { ...phaseCtx, ...v1Deployments };

    // The migration wraps whatever the canonical top proxy currently serves.
    // When reusing a long-lived intermediate URP, the top proxy already fronts
    // it and the intermediate URP serves its own implementation (about to be
    // upgraded). Otherwise the freshly deployed managed proxy is seeded to the
    // top proxy's implementation, so both must report it before the switch.
    const baselineImplementation = (await client.readContract({
      address: topUrp.address,
      abi: Artifact_UpgradableUniversalResolverProxy.abi,
      functionName: "implementation",
    })) as Address;
    const topAlreadyFrontsManaged = sameAddress(
      baselineImplementation,
      managedUrp.address,
    );
    await verifyUrp({
      network: opts.network,
      rpcUrl,
      chainId: String(chainId),
      topUrp: topUrp.address,
      managedUrp: managedUrp.address,
      expectedTopImplementation: baselineImplementation,
      ...(topAlreadyFrontsManaged
        ? {}
        : { expectedManagedImplementation: baselineImplementation }),
    });

    const smokePrefix = `${opts.network === "mainnet" ? "mf" : "sf"}${Date.now().toString(36)}`;
    // Only the reserved names have to survive a resume: they were registered on v1
    // and seeded onto v2 by the interrupted run, so a replacement would be a name v1
    // never knew. The rest are chosen fresh each run because their assertions need
    // names the chain has never seen, which a replayed run would no longer offer.
    const reservedSmokeFile = join(workDir, "smoke-labels.json");
    const reservedSmoke =
      resumeFromPhase === 2
        ? readReservedSmokeLabels(reservedSmokeFile)
        : {
            migrate: `${smokePrefix}mig`,
            reservedOnly: `${smokePrefix}res`,
            migrateWrapped: `${smokePrefix}wrap`,
          };
    if (resumeFromPhase === 2) {
      console.log(
        `resumed smoke labels: ${reservedSmoke.migrate}.eth, ${reservedSmoke.reservedOnly}.eth, ${reservedSmoke.migrateWrapped}.eth`,
      );
    } else {
      writeFileSync(
        reservedSmokeFile,
        `${JSON.stringify(reservedSmoke, null, 2)}\n`,
      );
    }
    const smokeLabels = {
      v1BeforeDisable: `${smokePrefix}pre`,
      v1AfterDisable: `${smokePrefix}block`,
      v2BeforeEnable: `${smokePrefix}v2block`,
      v2AfterEnable: `${smokePrefix}v2ok`,
      ...reservedSmoke,
    };

    let smokeMigrationOwner = smokeAccount.address;
    let smokeMigrationPrivateKey: `0x${string}` | undefined = smokePrivateKey;

    const sharedSmokeV1 = {
      network: opts.network,
      rpcUrl,
      chain,
      provider,
      ...v1Deployments,
    };
    const registerSmokeV1 = (label: string) =>
      registerViaV1Controller({
        ...sharedSmokeV1,
        label,
        owner: smokeAccount.address,
        privateKey: smokePrivateKey,
        account: smokePrivateKey ? undefined : smokeAccount.address,
        useRpcStateControls,
      });
    const assertSmokeV1Owner = (label: string) =>
      assertV1Owner({ ...sharedSmokeV1, label, owner: smokeAccount.address });
    if (resumeFromPhase === 2) {
      smokeMigrationOwner = await readV1Owner({
        network: opts.network,
        rpcUrl,
        chain,
        provider,
        ...v1Deployments,
        label: smokeLabels.migrate,
      });
      smokeMigrationPrivateKey = undefined;
      if (useRpcStateControls) await impersonate(client, smokeMigrationOwner);
      console.log(`resumed smoke migration owner: ${smokeMigrationOwner}`);
    } else if (!postMigration) {
      console.log(
        "smoke: v1 registration succeeds before registrar disablement",
      );
      await registerSmokeV1(smokeLabels.v1BeforeDisable);
      await assertSmokeV1Owner(smokeLabels.v1BeforeDisable);
      await registerSmokeV1(smokeLabels.migrate);
      await assertSmokeV1Owner(smokeLabels.migrate);
      await registerSmokeV1(smokeLabels.reservedOnly);
      await assertSmokeV1Owner(smokeLabels.reservedOnly);
      // A wrapped name travels a different migration path than an unwrapped one, so
      // the rehearsal needs one of each.
      await registerSmokeV1(smokeLabels.migrateWrapped);
      await assertSmokeV1Owner(smokeLabels.migrateWrapped);
      // Every name the rehearsal registers on v1 is a live name pre-migration has to
      // reserve, the one that only proves registration works included; leaving it
      // out would stage a migration a chain-wide reconciliation rejects.
      prependCsvLabels(transformedCsv, [
        smokeLabels.v1BeforeDisable,
        smokeLabels.migrate,
        smokeLabels.reservedOnly,
        smokeLabels.migrateWrapped,
      ]);
      console.log(
        `v1 registration succeeded before registrar disablement: ${smokeLabels.v1BeforeDisable}.eth`,
      );
      coveredChecks.push(SMOKE_CHECKS.v1Registration);
    }

    // The corpus is seeded here rather than before phase 1: a third of it
    // approves MigrationHelper while shaping its V1 state, which needs the V2
    // deployment phase 1 produces. It still lands before phase 3 closes V1
    // registration, and before pre-migration, which reserves the subset of its
    // labels that model a name already reserved on V2.
    const fixtureOptions = await fixtureRunOptions(opts, {
      rpcUrl,
      chainId,
      client,
      deploymentsDir,
      deploymentNetwork,
      ...v1Deployments,
      workDir,
      useRpcStateControls,
      v1Owner,
    });
    let fixtureLabels: string[] = [];
    if (fixtureOptions && resumeFromPhase !== 2) {
      const { labels } = await runFixtureSeedStage(fixtureOptions);
      fixtureLabels = labels;
      prependCsvLabels(transformedCsv, labels);
      console.log(
        `fixture: added ${labels.length} labels to the pre-migration CSV`,
      );
    }

    console.log("phase 2: initial pre-migration");
    await runRehearsalPreMigration(
      {
        network: opts.network,
        rpcUrl,
        mainnetRpcUrl: rpcUrl,
        chainId: String(chainId),
        ...v1Deployments,
        deploymentsDir,
        deploymentNetwork,
        registry: ethRegistry.address,
        batchRegistrar: batchRegistrar.address,
        ...batchRegistrarSigner,
        csvFile: transformedCsv,
        v1Resolver: ensV1Resolver.address,
        v1BaseRegistrar: v1BaseRegistrar.address,
        batchSize: opts.batchSize,
        limit: opts.initialLimit,
        workDir,
        metadataLabel: "initial",
        persistMetadata: Boolean(opts.saveDeployments),
      },
      resumeFromPhase === 2,
    );
    // The sign-off phase 3 refuses to freeze v1 without, run over the rows the
    // pre-migration passes were given.
    const reconcileRehearsal = (stage: string, limit: string | undefined) =>
      reconcileRehearsalPreMigration({
        network: opts.network,
        rpcUrl,
        chainId: String(chainId),
        client,
        csvFile: transformedCsv,
        limit,
        workDir: join(workDir, `reconcile-${stage}`),
        deploymentsDir,
        deploymentNetwork,
        v1BaseRegistrar: v1BaseRegistrar.address,
        ...v1Deployments,
      });
    console.log("phase 2: reconcile pre-migration");
    await reconcileRehearsal("initial", opts.initialLimit);
    if (!postMigration) {
      await assertV2State({
        rpcUrl,
        chain,
        ethRegistry,
        label: smokeLabels.migrate,
        status: STATUS.RESERVED,
      });
      console.log(`smoke pre-migration reserved ${smokeLabels.migrate}.eth`);
      coveredChecks.push(SMOKE_CHECKS.reservedAssertions);
    }

    console.log("phase 3: disable v1 registrars");
    await disableV1Registrars({
      ...phaseCtx,
      ...v1Deployments,
      ...v1OwnerSigner,
    });
    if (!postMigration) {
      await assertRejected(
        registerSmokeV1(smokeLabels.v1AfterDisable),
        `v1 registration rejected after registrar disablement: ${smokeLabels.v1AfterDisable}.eth`,
        // The disabled controller can no longer mint on the BaseRegistrar, so the
        // registration must fail with a revert (at simulation or in the receipt).
        /revert/i,
      );
      coveredChecks.push(SMOKE_CHECKS.freezeRejection);
    }

    console.log(
      "phase 4: authorize ETHRenewerV1 and hand the v1 registrar over so unmigrated names stay renewable",
    );
    if (!ethRenewerV1) {
      throw new Error("missing ETHRenewerV1 deployment for phase 4");
    }
    await authorizeV1Renewer({
      ...phaseV1Ctx,
      ethRenewerV1: ethRenewerV1.address,
      ...v1OwnerSigner,
    });

    // Every remaining v1 authorization is granted here, while the v1 owner still
    // holds the registrar. The ownership transfer below is what makes renewals
    // work, and it is also the point after which the v1 owner can no longer manage
    // controllers — so nothing that needs a grant may come after it.
    if (testnetV1PremigrationRegistrar) {
      console.log(
        `testnet premigration registrar remains enabled: ${testnetV1PremigrationRegistrar.address}`,
      );
    }
    await activateV1HandoffControllers({
      ...phaseV1Ctx,
      graveyard: graveyard.address,
      testnetV1PremigrationRegistrar: testnetV1PremigrationRegistrar?.address,
      ...v1OwnerSigner,
    });

    // Lock down the v1 BaseRegistrar by handing its ownership to ETHRenewerV1.
    // A renewal calls `syncWrapper()`, which calls the owner-gated `addController`
    // on the registrar, so the controller grant above does not make a name
    // renewable on its own — this does.
    await activateV1RenewerAndTransferOwnership({
      ...phaseV1Ctx,
      ethRenewerV1: ethRenewerV1.address,
      ...v1OwnerSigner,
    });
    await verifyV1Renewer({
      ...phaseV1Ctx,
      ethRenewerV1: ethRenewerV1.address,
    });
    coveredChecks.push(SMOKE_CHECKS.renewerAuthorization);

    // These are the last writes to touch v1 authorizations, so assert the resulting
    // set here, in both directions: only the active deployment's contracts may hold
    // a v1 grant, and every grant it depends on must be in place. The first catches
    // a superseded deployment's controller surviving the freeze, which the phase 3
    // registration smoke cannot see; the second catches an adapter or handoff
    // contract that was never granted or was revoked, which otherwise reads as
    // "disabled" and passes.
    await verifyV1RegistrarsDisabled({
      ...phaseV1Ctx,
      requireActiveGrants: true,
    });
    coveredChecks.push(SMOKE_CHECKS.freezeAndHandoff);
    await verifyReverseAdapters({
      ...phaseV1Ctx,
    });

    // Being authorized does not prove a renewal works. Renewal is the only action a
    // name owner has while a name is still unmigrated, and it must extend the v1
    // registration, the v2 reservation, and the NameWrapper's copy of the expiry
    // together — so actually perform one, here, where the phase claims it works.
    if (!postMigration && mockUsdc) {
      await renewViaEthRenewerV1({
        rpcUrl,
        chain,
        label: smokeLabels.reservedOnly,
        privateKey: smokeSignerPrivateKey,
        ethRenewerV1,
        ethRegistry,
        v1BaseRegistrar,
        nameWrapper: loadV1Deployment(
          opts.network,
          "NameWrapper",
          v1Deployments,
        ),
        mockUsdc,
        preFunded: paymentTokenPreFunded,
      });
      coveredChecks.push(SMOKE_CHECKS.renewal);
    } else if (!postMigration) {
      // Post-migration mode already accounts for this skip: the renewal needs the
      // v1 name that mode could not register. Recording it again would name the
      // same loss under a cause that is not the one that stopped it.
      recordSkipped(noPaymentTokenGap([SMOKE_CHECKS.renewal]));
    }

    console.log("phase 5: sync remaining names and finish pre-migration");
    const finalSyncWorkDir = join(workDir, "final-sync");
    await runRehearsalPreMigration(
      {
        network: opts.network,
        rpcUrl,
        mainnetRpcUrl: rpcUrl,
        chainId: String(chainId),
        ...v1Deployments,
        deploymentsDir,
        deploymentNetwork,
        registry: ethRegistry.address,
        batchRegistrar: batchRegistrar.address,
        ...batchRegistrarSigner,
        csvFile: transformedCsv,
        v1Resolver: ensV1Resolver.address,
        v1BaseRegistrar: v1BaseRegistrar.address,
        batchSize: opts.batchSize,
        limit: opts.finishLimit,
        workDir: finalSyncWorkDir,
        metadataLabel: "final-sync",
        persistMetadata: Boolean(opts.saveDeployments),
      },
      existsSync(join(finalSyncWorkDir, CHECKPOINT_FILE)),
    );
    coveredChecks.push(SMOKE_CHECKS.deployAndPreMigration);
    // Reconciled before any smoke migrates a name, while every seeded name is still
    // expected to be reserved.
    console.log("phase 5: reconcile pre-migration");
    const finalReconciliation = await reconcileRehearsal(
      "final-sync",
      widestRowCap(opts.initialLimit, opts.finishLimit),
    );
    coveredChecks.push(
      `pre-migration reconciled in both directions after phases 2 and 5, gating the phase 3 freeze — over the ${finalReconciliation.claimable} claimable name(s) the rehearsal pre-migrated, not every name on ${opts.network}`,
    );
    if (!postMigration) {
      await assertV2State({
        rpcUrl,
        chain,
        ethRegistry,
        label: smokeLabels.reservedOnly,
        status: STATUS.RESERVED,
      });
      console.log(
        `smoke pre-migration reserved ${smokeLabels.reservedOnly}.eth for registrar rejection`,
      );
    }

    console.log(
      "phase 6: enable the v2 controller (disable batch registrar, enable v2 ETHRegistrar)",
    );
    await disableAndVerifyBatchRegistrar({
      network: opts.network,
      rpcUrl,
      chainId: String(chainId),
      registry: ethRegistry.address,
      batchRegistrar: batchRegistrar.address,
      deploymentsDir,
      deploymentNetwork,
      ...deploymentAdminSigner,
    });

    const beforeEnabled = await client.readContract({
      address: ethRegistry.address,
      abi: ethRegistry.abi,
      functionName: "hasRootRoles",
      args: [REGISTRAR_ROLES, ethRegistrar.address],
    });
    if (beforeEnabled) {
      throw new Error("v2 registrar was enabled before the final phase");
    }
    // The paid-registration smokes need a mintable payment token, which only
    // exists on networks that deploy the mock tokens (mainnet whitelists real
    // USDC/DAI instead). Where there is no mock, still verify the role grant
    // directly and skip the paid registrations.
    if (mockUsdc) {
      await assertRejected(
        registerViaV2Registrar({
          rpcUrl,
          chain,
          label: smokeLabels.v2BeforeEnable,
          owner: smokeAccount.address,
          privateKey: smokeSignerPrivateKey,
          ethRegistrar,
          mockUsdc,
          useRpcStateControls,
          preFunded: paymentTokenPreFunded,
        }),
        `v2 registrar rejected registration before enablement: ${smokeLabels.v2BeforeEnable}.eth`,
        // Assert the specific cause. Matching any revert would let a wrong price,
        // an insufficient balance, or a bad nonce pass as proof the grant is absent.
        // The registry raises this when the registrar lacks REGISTRAR at root.
        /EACUnauthorizedAccountRoles/i,
      );
      coveredChecks.push(SMOKE_CHECKS.preEnableRejection);
    }
    await enableV2Registrar({
      network: opts.network,
      rpcUrl,
      chainId: String(chainId),
      registry: ethRegistry.address,
      ethRegistrar: ethRegistrar.address,
      deploymentsDir,
      deploymentNetwork,
      ...deploymentAdminSigner,
    });

    // Both smoke migrations move a name the smoke owner holds through the unlocked
    // controller, which takes wrapped names that are not locked as well.
    const smokeMigration = {
      network: opts.network,
      rpcUrl,
      chain,
      provider,
      ...v1Deployments,
      owner: smokeMigrationOwner,
      privateKey: smokeMigrationPrivateKey,
      ...(smokeMigrationPrivateKey === undefined
        ? useRpcStateControls
          ? { impersonateAccount: smokeMigrationOwner }
          : { account: smokeMigrationOwner }
        : {}),
      migrationController: unlockedMigrationController,
    };
    // Migration opens together with the v2 registrar. A migration attempted before
    // then must fail on the registry's role check, not on anything the name or its
    // owner got wrong.
    if (!postMigration) {
      await assertRejected(
        migrateUnwrappedV1Name({
          ...smokeMigration,
          label: smokeLabels.migrate,
        }),
        `migration rejected before phase 6 opens it: ${smokeLabels.migrate}.eth`,
        // The registry raises this when the controller lacks REGISTER_RESERVED. The
        // v1 registrar's ABI cannot decode it, so it may surface as its selector.
        /EACUnauthorizedAccountRoles|0x4b27a133/i,
      );
      coveredChecks.push(SMOKE_CHECKS.preEnableMigrationRejection);
    }
    await enableMigration({
      network: opts.network,
      rpcUrl,
      chainId: String(chainId),
      registry: ethRegistry.address,
      unlockedMigrationController: unlockedMigrationController.address,
      lockedMigrationController: lockedMigrationController.address,
      deploymentsDir,
      deploymentNetwork,
      ...deploymentAdminSigner,
    });
    if (!postMigration) {
      console.log("smoke: migrate a pre-migrated v1 name to v2");
      await migrateUnwrappedV1Name({
        ...smokeMigration,
        label: smokeLabels.migrate,
      });
      await assertV2State({
        rpcUrl,
        chain,
        ethRegistry,
        label: smokeLabels.migrate,
        status: STATUS.REGISTERED,
        owner: smokeMigrationOwner,
      });
      console.log(
        `smoke migration registered ${smokeLabels.migrate}.eth on v2`,
      );

      // The wrapped path: the token is a NameWrapper 1155 keyed by namehash, not a
      // registrar 721 keyed by labelhash, and it is what most `.eth` names actually
      // hold. Nothing else in the rehearsal touches it.
      console.log("smoke: migrate a wrapped v1 name to v2");
      await migrateWrappedV1Name({
        ...smokeMigration,
        label: smokeLabels.migrateWrapped,
      });
      await assertV2State({
        rpcUrl,
        chain,
        ethRegistry,
        label: smokeLabels.migrateWrapped,
        status: STATUS.REGISTERED,
        owner: smokeMigrationOwner,
      });
      console.log(
        `smoke migration registered wrapped ${smokeLabels.migrateWrapped}.eth on v2`,
      );
      coveredChecks.push(SMOKE_CHECKS.migration);
    }
    if (mockUsdc) {
      if (!postMigration) {
        await assertRejected(
          registerViaV2Registrar({
            rpcUrl,
            chain,
            label: smokeLabels.reservedOnly,
            owner: smokeAccount.address,
            privateKey: smokeSignerPrivateKey,
            ethRegistrar,
            mockUsdc,
            useRpcStateControls,
            preFunded: paymentTokenPreFunded,
          }),
          `v2 registrar rejected pre-migrated reserved name after enablement: ${smokeLabels.reservedOnly}.eth`,
          // Pin the rejection to an availability failure rather than accepting any
          // revert, which a payment or nonce problem would also satisfy. The
          // registrar rejects a pre-migrated name in its own availability check, so
          // the registry's reservation error is never reached; that the name is
          // RESERVED rather than merely taken is asserted separately above.
          /NameNotAvailable/i,
        );
        coveredChecks.push(SMOKE_CHECKS.reservedRejection);
      }
      await registerViaV2Registrar({
        rpcUrl,
        chain,
        label: smokeLabels.v2AfterEnable,
        owner: smokeAccount.address,
        privateKey: smokeSignerPrivateKey,
        ethRegistrar,
        mockUsdc,
        useRpcStateControls,
        preFunded: paymentTokenPreFunded,
      });
      await assertV2State({
        rpcUrl,
        chain,
        ethRegistry,
        label: smokeLabels.v2AfterEnable,
        status: STATUS.REGISTERED,
        owner: smokeAccount.address,
      });
      console.log(
        `v2 registrar registered ${smokeLabels.v2AfterEnable}.eth after enablement`,
      );
      coveredChecks.push(SMOKE_CHECKS.freshV2Registration);
    } else {
      const afterEnabled = await client.readContract({
        address: ethRegistry.address,
        abi: ethRegistry.abi,
        functionName: "hasRootRoles",
        args: [REGISTRAR_ROLES, ethRegistrar.address],
      });
      if (!afterEnabled) {
        throw new Error("v2 registrar was not enabled in phase 6");
      }
      console.log(
        "v2 registrar enabled (paid-registration smoke skipped: no mintable payment token on this network)",
      );
      recordSkipped(
        noPaymentTokenGap([
          SMOKE_CHECKS.paidRegistration,
          SMOKE_CHECKS.preEnableRejection,
        ]),
      );
    }

    // Being enabled is not the same as being able to take money. Reported rather
    // than enforced here: a rehearsal may run against a network whose real payment
    // tokens are not funded on the fork.
    await verifyRegistrarEconomics({
      ...phaseCtx,
      reportOnly: true,
    });

    // Every later check trusts these records to name the right contracts, so confirm
    // the code at each address is what the namespace claims before relying on them.
    await verifyDeployment({
      ...phaseCtx,
      reportOnly: true,
    });

    // Phase 6 is the last step to change v2 authority, so audit the whole role
    // matrix here rather than spot-checking one address. Extra grants are reported,
    // not enforced: a rehearsal runs against fixtures that legitimately hold them,
    // and failing on those would make the check something operators route around.
    console.log("phase 6: v2 role matrix");
    const roleFindings = await verifyV2Roles({
      ...phaseCtx,
      deployer,
      owner,
      nameOwner,
      reportOnly: true,
    });
    // An extra grant can be the fixtures' doing, but a grant the deployment set out
    // to make and does not hold is a broken deploy whatever the chain.
    const missingRoles = roleFindings.filter(
      (finding) => finding.kind === "missing",
    );
    if (missingRoles.length > 0) {
      throw new Error(
        `role audit: ${missingRoles.length} grant(s) the deployment intended are missing`,
      );
    }

    console.log(
      "phase 7: switch the Universal Resolver to v2 (resolution cutover)",
    );

    // Capture how the sampled names resolve *before* the cutover. Phase 7 otherwise
    // proves only that the proxy points somewhere new — nothing about whether names
    // still resolve, or resolve to the same answers.
    // The bare `eth` TLD is deliberately registered in the v2 root with no
    // resolver, so it stops resolving at the cutover while every name under it
    // is unaffected. Sampling it would report that accepted difference on every
    // run, which trains readers to ignore an output whose whole purpose is to
    // surface real regressions. Names are what the cutover has to preserve.
    //
    // The smoke names alone cannot carry the comparison: they are registered with no
    // resolver, so every lookup reverts on both sides and the diff is empty however
    // the cutover behaves. Names from the operator's CSV already existed on the
    // forked chain with real records, which is precisely what the cutover must
    // preserve. The source is the operator's CSV, not the transformed one, because
    // phase 3 prepends the generated smoke labels to the latter.
    //
    // Seeded fixture names are sampled too, as a pool of their own. They carry the
    // shaped v1 records and stay reserved rather than migrated, so the cutover must
    // leave their answers untouched — and a run without an operator CSV, such as a
    // clean testnet, has no other names that resolve anything.

    // Chain time, for the same reason pre-migration uses it: on a fork the wall
    // clock disagrees, and the two must judge claimability alike or the sample
    // includes exactly the names pre-migration will drop.
    const v1Now = BigInt((await client.getBlock()).timestamp);
    const sampleResolvableNames = (labels: string[]) =>
      selectResolvableNames({
        client,
        universalResolver: topUrp.address,
        candidates: labels
          .slice(0, RESOLUTION_CANDIDATE_POOL)
          .map((label) => `${label}.eth`),
        limit: RESOLUTION_SAMPLE_SIZE,
        v1Client: client,
        v1BaseRegistrar,
        v1Now,
      });
    const resolvableSampledNames = [
      ...(await sampleResolvableNames(
        readLabelsFromCsv(resolve(opts.csvFile), RESOLUTION_CANDIDATE_POOL),
      )),
      ...(await sampleResolvableNames(fixtureLabels)),
    ];
    const resolutionNames = [
      ...new Set(
        [
          smokeLabels.migrate && `${smokeLabels.migrate}.eth`,
          smokeLabels.v2AfterEnable && `${smokeLabels.v2AfterEnable}.eth`,
          ...resolvableSampledNames,
          ...(opts.resolutionNames?.split(",").map((name) => name.trim()) ??
            []),
        ].filter((name): name is string => Boolean(name)),
      ),
    ];
    const resolutionBefore = await captureResolutionSnapshot({
      client,
      universalResolver: topUrp.address,
      names: resolutionNames,
    });
    console.log(
      `captured pre-cutover resolution for ${resolutionBefore.names.length} name(s), ${resolvableSampledNames.length} of them carrying records before the switch`,
    );

    // Reuse flow: the top URP already fronts the intermediate URP, so the switch
    // is skipped and only the intermediate URP is upgraded below. Bootstrap flow:
    // point the top URP at the freshly deployed managed URP first.
    if (topAlreadyFrontsManaged) {
      console.log(
        `top URP already fronts managed URP: ${managedUrp.address}; skipping switch`,
      );
    } else {
      const topUrpAdmin = (await client.readContract({
        address: topUrp.address,
        abi: Artifact_UpgradableUniversalResolverProxy.abi,
        functionName: "admin",
      })) as Address;
      if (sameAddress(topUrpAdmin, zeroAddress)) {
        throw new Error(
          "top URP admin is address(0); cannot impersonate admin for fork switch",
        );
      }
      console.log(`top URP admin: ${topUrpAdmin}`);
      await switchTopUrpToManaged({
        network: opts.network,
        rpcUrl,
        chainId: String(chainId),
        provider,
        topUrp: topUrp.address,
        managedUrp: managedUrp.address,
        ...(useRpcStateControls
          ? { impersonateAccount: topUrpAdmin }
          : {
              privateKey: requirePrivateKeyForAddress(
                topUrpAdmin,
                keys,
                "top URP admin",
              ),
            }),
      });
      console.log(`top URP switched to managed URP: ${managedUrp.address}`);
    }

    // On a reuse network the managed URP is adopted by address and its admin is a
    // real account, not the rehearsal's deployer. Read the admin and impersonate it
    // rather than requiring the operator to pass it: getting it wrong fails right at
    // the end of a long run, with `CallerNotAdmin` and nothing pointing at the cause.
    const managedUrpAdmin = (await client.readContract({
      address: managedUrp.address,
      abi: Artifact_UpgradableUniversalResolverProxy.abi,
      functionName: "admin",
    })) as Address;
    const urManagerIsAdmin = sameAddress(managedUrpAdmin, urManager);
    if (!urManagerIsAdmin) {
      console.log(
        `managed URP admin is ${managedUrpAdmin}, not the configured ur-manager ${urManager}`,
      );
      if (!useRpcStateControls) {
        throw new Error(
          `managed URP admin is ${managedUrpAdmin}; pass --ur-manager with that address and a matching key`,
        );
      }
      await setBalance(client, managedUrpAdmin);
      await impersonate(client, managedUrpAdmin);
    }
    await upgradeManagedUrp({
      network: opts.network,
      rpcUrl,
      chainId: String(chainId),
      provider,
      managedUrp: managedUrp.address,
      implementation: universalResolverV2.address,
      ...(!useRpcStateControls
        ? {
            privateKey: requirePrivateKeyForAddress(
              urManager,
              keys,
              "managed URP admin",
            ),
          }
        : !urManagerIsAdmin
          ? { impersonateAccount: managedUrpAdmin }
          : urManager === DEFAULT_ANVIL_DEPLOYER
            ? { privateKey: DEFAULT_ANVIL_KEY }
            : { impersonateAccount: urManager }),
    });
    console.log(`managed URP upgraded to: ${universalResolverV2.address}`);

    // The cutover is only correct if the same questions still get the same answers.
    // Reported rather than enforced: a rehearsal's smoke names are created during
    // the run, so some legitimately change as the migration proceeds.
    const resolutionAfter = await captureResolutionSnapshot({
      client,
      universalResolver: topUrp.address,
      names: resolutionNames,
    });
    const resolutionDifferences = diffResolutionSnapshots(
      resolutionBefore,
      resolutionAfter,
    );
    // A sample that carried nothing on either side compares nothing and still
    // reports success. Say that rather than letting a vacuous pass read like a
    // verified cutover.
    const resolvedAnything = [resolutionBefore, resolutionAfter].some(
      snapshotCarriesRecords,
    );
    if (!resolvedAnything) {
      console.log(
        `resolution across the cutover was not verified: none of the ${resolutionNames.length} sampled name(s) resolved any record before or after, so there was nothing to compare — pass --resolution-names with a name that has records`,
      );
      console.log(`  sampled: ${resolutionNames.join(", ")}`);
      coveredChecks.push(
        "the phase 7 URP cutover, though resolution across it was not verified",
      );
    } else if (resolutionDifferences.length === 0) {
      console.log(
        `resolution unchanged across the cutover for ${resolutionNames.length} name(s)`,
      );
      coveredChecks.push(
        `the phase 7 URP cutover, with resolution unchanged across it for ${resolutionNames.length} name(s)`,
      );
    } else {
      const regressions = resolutionDifferences.filter(isRegression);
      const gained = resolutionDifferences.length - regressions.length;
      console.log(
        `resolution across the cutover: ${regressions.length} record(s) stopped resolving or changed, ${gained} started resolving`,
      );
      for (const difference of regressions) {
        console.log(`  ${describeDifference(difference)}`);
      }
      coveredChecks.push(
        `the phase 7 URP cutover, with ${regressions.length} record(s) reported as stopped or changed and ${gained} as newly resolving across it`,
      );
    }

    // The deployer hands the registries to the owner, which later drops its root
    // registry roles, as a live run does after the cutover and a probation period.
    // Audited after each, failing on a grant the stage intends and does not hold.
    const auditRolesAt = async (stage: RoleAuditStage) => {
      const findings = await verifyV2Roles({
        ...phaseCtx,
        deployer,
        owner,
        nameOwner,
        stage,
        reportOnly: true,
      });
      const missing = findings.filter((finding) => finding.kind === "missing");
      if (missing.length > 0) {
        throw new Error(
          `role audit (${stage}): ${missing.length} grant(s) the stage intends are missing`,
        );
      }
    };
    if (sameAddress(owner, deployer)) {
      console.log(
        `registry handover: skipped, the owner is the deployer (${owner})`,
      );
      recordSkipped({
        cause: "owner is the deployer",
        why: [
          `the run's owner and deployer are both ${owner}, so there is no one to hand`,
          "the v2 registries to. This is expected on a sepolia run with the real deployer.",
        ],
        checks: [SMOKE_CHECKS.registryHandover],
        remedy: [
          "pass an --owner that differs from --deployer to exercise the handover.",
        ],
      });
    } else {
      const deployerSigner = useRpcStateControls
        ? adminSigner(deployer)
        : {
            privateKey: requirePrivateKeyForAddress(deployer, keys, "deployer"),
          };
      if (directRegistrations(opts.network).length > 0) {
        console.log(
          "direct registrations: the deployer registers the network's listed names to their owners",
        );
        await registerDirectNames({
          ...phaseV1Ctx,
          deployer,
          ...deployerSigner,
        });
      }
      console.log(
        "registry handover: the deployer hands the v2 registries to the owner and the eth and reverse tokens to the name owner",
      );
      await handOverRegistryAdmin({
        ...phaseV1Ctx,
        deployer,
        owner,
        nameOwner,
        ...deployerSigner,
      });
      await auditRolesAt("post-registry-handover");
      coveredChecks.push(SMOKE_CHECKS.registryHandover);
    }

    if (opts.network === "mainnet") {
      console.log(
        `mainnet DAO simulation used owner/v1Owner impersonation: ${owner}`,
      );
    }

    // A rehearsal that quietly covered less than it appears to is worse than one
    // that fails, so what was not exercised is stated at the end rather than left in
    // scrollback thousands of lines up.
    reportCoverage({ skipped: skippedCoverage, covered: coveredChecks });
    console.log("");
    console.log(`rehearsal work dir: ${workDir}`);
    // Post-migration mode fails early, before the rehearsal runs. The conditions
    // detected mid-run — a payment token that could not be funded — reach here
    // instead, and the flag has to fail on those too or it enforces only the case
    // that was already caught.
    if (opts.requireFullCoverage && skippedCoverage.length > 0) {
      throw new Error(
        `--require-full-coverage was set but the rehearsal ran a reduced set of smoke checks: ${skippedCoverage
          .map((gap) => gap.cause)
          .join("; ")}`,
      );
    }
  } finally {
    if (anvil && !opts.keepAnvil) {
      anvil.kill();
    }
  }
}

export async function runCleanTestnetFull(opts: RunCleanTestnetFullOptions) {
  // Clean testnet deploys always run directly against the configured RPC; no local
  // Anvil fork is ever spawned.
  installRpcCompatibility(Boolean(opts.debugRpc));
  if (opts.network !== "sepolia") {
    throw new Error(
      "clean testnet full deploy currently supports sepolia only",
    );
  }

  const network = NETWORKS[opts.network];
  const forkRpcUrl = requireRpcUrl(opts, opts.network);
  const useRpcStateControls = opts.tenderly || hasRpcStateControls(forkRpcUrl);
  if (!useRpcStateControls && !opts.deployerPrivateKey) {
    throw new Error(
      "clean testnet full deploy requires a configured deployer private key",
    );
  }
  const chainId = parseNumber(opts.chainId, network.chain.id);
  const chain = forkChain(opts.network, chainId, forkRpcUrl);
  const client = publicClient(forkRpcUrl, chain, opts.provider);
  await waitForRpc(forkRpcUrl, chain);

  const deploymentNetwork =
    opts.deploymentNetwork ??
    `${network.environment}-clean-${Date.now().toString(36)}`;
  const v1DeploymentNetwork = opts.v1DeploymentNetwork ?? deploymentNetwork;
  const v1DeploymentsDir = resolve(
    opts.v1DeploymentsDir ?? LOCAL_V1_DEPLOYMENTS_DIR,
  );
  const deploymentsDir = resolve(
    opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
  );
  if (!opts.resumeExistingDeployments) {
    assertCleanDeploymentNamespace(
      deploymentsDir,
      deploymentNetwork,
      network.environment,
      "v2",
    );
    assertCleanDeploymentNamespace(
      v1DeploymentsDir,
      v1DeploymentNetwork,
      network.environment,
      "v1",
    );
  }
  const workDir = resolve(
    opts.workDir ??
      join(tmpdir(), `enschain-${deploymentNetwork}-clean-${Date.now()}`),
  );
  mkdirSync(workDir, { recursive: true });

  const deployer = opts.deployer;
  if (deployer === undefined) {
    throw new Error("clean testnet full deploy requires --deployer");
  }
  const owner = opts.owner ?? deployer;
  const v1Owner = opts.v1Owner ?? owner;
  const urManager = opts.urManager ?? deployer;

  if (useRpcStateControls) {
    await setBalance(client, deployer);
    await setBalance(client, owner);
    await setBalance(client, v1Owner);
    await setBalance(client, urManager);
    await clearAccountDelegations(client, [
      { address: deployer, label: "deployer" },
      { address: owner, label: "owner" },
      { address: v1Owner, label: "v1 owner" },
    ]);
    await impersonate(client, deployer);
    await impersonate(client, owner);
    await impersonate(client, v1Owner);
    await impersonate(client, urManager);
  }

  console.log(`clean deployment namespace: ${deploymentNetwork}`);
  console.log(
    `v1 deployment files: ${join(v1DeploymentsDir, v1DeploymentNetwork)}`,
  );
  console.log(
    `v2 deployment files: ${join(deploymentsDir, deploymentNetwork)}`,
  );

  const v1DeploymentPath = join(v1DeploymentsDir, v1DeploymentNetwork);
  const hasExistingV1Deployments =
    existsSync(v1DeploymentPath) &&
    readdirSync(v1DeploymentPath).some((file) => file.endsWith(".json"));
  if (opts.resumeExistingDeployments && hasExistingV1Deployments) {
    console.log("clean phase 0: skipped; using existing fresh v1 deployments");
  } else {
    console.log("clean phase 0: deploy fresh v1 contracts");
    await deployV1({
      network: opts.network,
      rpcUrl: forkRpcUrl,
      provider: opts.provider,
      chainId: String(chainId),
      deploymentsDir: v1DeploymentsDir,
      deploymentNetwork: v1DeploymentNetwork,
      saveDeployments: true,
      tenderly: opts.tenderly,
      deployer,
      deployerPrivateKey: opts.deployerPrivateKey,
      owner: v1Owner,
      // Only attach a key that actually controls v1Owner; otherwise leave it unset
      // so the fresh v1 stack is owned by the impersonated v1Owner rather than the
      // deployer (whose key would otherwise be used as a blanket fallback and make
      // later v1Owner-impersonated writes revert).
      ownerPrivateKey: signerKeyForAccount(v1Owner, [
        opts.v1OwnerPrivateKey,
        opts.ownerPrivateKey,
        opts.deployerPrivateKey,
      ]),
    });
  }

  const csvFile = opts.csvFile
    ? resolve(opts.csvFile)
    : join(workDir, "clean-premigration-source.csv");
  if (!opts.csvFile) {
    writeFileSync(csvFile, "labelName\n");
  }

  await runForkFull({
    ...opts,
    direct: true,
    rpcUrl: forkRpcUrl,
    provider: opts.provider,
    chainId: String(chainId),
    csvFile,
    workDir,
    deploymentsDir: opts.deploymentsDir,
    deploymentNetwork,
    v1DeploymentsDir,
    v1DeploymentNetwork,
    saveDeployments: true,
    tenderly: opts.tenderly,
    rpcStateControls: useRpcStateControls,
    includeTestnetPremigrationRegistrar: true,
    cleanTestnet: true,
    deployer,
    deployerPrivateKey: opts.deployerPrivateKey,
    owner,
    // Only attach a key that controls the resolved account so an explicit
    // --owner/--ur-manager/--v1-owner is not silently signed for by the
    // deployer key; unmatched accounts fall back to fork impersonation.
    ownerPrivateKey: signerKeyForAccount(owner, [
      opts.ownerPrivateKey,
      opts.deployerPrivateKey,
    ]),
    v1Owner,
    v1OwnerPrivateKey: signerKeyForAccount(v1Owner, [
      opts.v1OwnerPrivateKey,
      opts.ownerPrivateKey,
      opts.deployerPrivateKey,
    ]),
    urManager,
    urManagerPrivateKey: signerKeyForAccount(urManager, [
      opts.urManagerPrivateKey,
      opts.deployerPrivateKey,
    ]),
    resumeFromPhase: undefined,
  });
}

/// The fixture-corpus options a rehearsal accepts.
///
/// Defined once because `fork full` and `clean-testnet` take the same set. Two
/// hand-kept copies drift, and an option that reaches only one of them is
/// unusable on the other without anyone noticing. The `--fixture-` prefix
/// stays: a rehearsal has its own `--limit` and its own several keys, so an
/// unprefixed `--limit` or `--private-key` here would not say which it meant.
function addFixtureRehearsalOptions(
  command: Command,
  wording: { stage: string; generated: string },
): Command {
  return command
    .option(
      "--fixture-root <path>",
      `Seed the ENSv1 fixture corpus from this bundle as part of the ${wording.stage}`,
    )
    .option(
      "--fixture-scenarios <list>",
      "Fixture execution scenarios to include, e.g. live_now",
    )
    .option("--fixture-tiers <list>", "Fixture popularity tiers to include")
    .option("--fixture-ids <list>", "Explicit fixture IDs to include")
    .option("--fixture-limit <count>", "Cap the number of fixture names")
    .option(
      "--fixture-replicas-per-vector <count>",
      "Keep at most N replicas of each fixture scenario",
    )
    .option(
      "--fixture-actor-mnemonic <mnemonic>",
      `Dedicated fixture actor mnemonic (generated per run ${wording.generated})`,
    )
    .option(
      "--fixture-private-key <key>",
      `Fixture operator key (generated per run ${wording.generated})`,
    )
    .option(
      "--fixture-owner-key <key>",
      "Private key of the wallet that should own every seeded fixture name",
    );
}

function addNetworkOptions(command: Command): Command {
  return command
    .requiredOption("--network <network>", "Network: sepolia or mainnet")
    .option("--rpc-url <url>", "Network RPC URL")
    .option("--chain-id <id>", "Chain id override");
}

function addDeploymentOptions(command: Command): Command {
  return command
    .option("--deployment-network <name>", "Deployment directory network name")
    .option(
      "--deployments-dir <path>",
      "Root directory for v2 deployments",
      DEFAULT_DEPLOYMENTS_DIR,
    );
}

// The Graveyard set the pre-migration commands apply. See `deploymentGraveyards`.
function addGraveyardOptions(command: Command): Command {
  return command.option(
    "--graveyards <addresses>",
    "Comma-separated Graveyard addresses whose v1 names are not claimable; defaults to every Graveyard the deployments dir records for this chain",
    parseGraveyardAddresses,
  );
}

function addV1DeploymentOptions(command: Command): Command {
  return command
    .option("--v1-deployments-dir <path>", "Root directory for v1 deployments")
    .option(
      "--v1-deployment-network <name>",
      "V1 deployment directory network name",
    );
}

// Preparing an owner-gated write for a multisig or the DAO instead of sending it,
// optionally recording each prepared call for `phase build-dao-proposal`.
function addCalldataOnlyOptions(command: Command): Command {
  return command
    .option("--calldata-only", "Print transaction target and calldata", false)
    .option(
      "--calldata-out <path>",
      "With --calldata-only, also append each prepared call to this JSONL file",
    );
}

// The signer options shared by every v1-owner-gated write command: a key, fork
// impersonation, or calldata-only preparation for a multisig.
function addV1OwnerWriteOptions(command: Command): Command {
  return addCalldataOnlyOptions(
    command
      .option("--private-key <key>", "V1 owner private key")
      .option("--impersonate-owner", "Impersonate owner on a fork", false),
  );
}

function assertCleanDeploymentNamespace(
  root: string,
  environment: string,
  canonicalEnvironment: string,
  label: string,
) {
  if (environment === canonicalEnvironment) {
    throw new Error(
      `clean testnet deploy refuses to use canonical ${label} namespace: ${environment}`,
    );
  }
  const path = join(root, environment);
  if (!existsSync(path)) return;
  const deploymentFiles = readdirSync(path).filter((file) =>
    file.endsWith(".json"),
  );
  if (deploymentFiles.length > 0) {
    throw new Error(
      `clean testnet deploy refuses to reuse populated ${label} namespace: ${path}`,
    );
  }
}

const DEPLOYMENT_METADATA_FILE = ".deployment.json";

// Records when a namespace was first deployed and when a deploy last changed it.
// rocketh ignores dotfiles other than `.migrations.json`, so this metadata never
// interferes with artifact loading. The first-deploy time is written once and
// survives re-runs; the fresh-deploy archiver reads it back to name the archived
// folder. The update time moves only when a run deployed or replaced a contract,
// so an idempotent re-run leaves it alone.
function recordDeploymentMetadata(
  root: string,
  environment: string,
  chainId: number,
  changed: boolean,
) {
  const dir = join(root, environment);
  if (!existsSync(dir)) return;
  const metadataPath = join(dir, DEPLOYMENT_METADATA_FILE);
  const now = new Date().toISOString();
  let metadata: Record<string, unknown> | undefined;
  if (existsSync(metadataPath)) {
    if (!changed) return;
    try {
      metadata = JSON.parse(readFileSync(metadataPath, "utf-8"));
    } catch {}
  }
  writeFileSync(
    metadataPath,
    `${JSON.stringify(
      metadata
        ? { ...metadata, updatedAt: now }
        : { environment, chainId, deployedAt: now, updatedAt: now },
      null,
      2,
    )}\n`,
  );
}

const PREMIGRATION_METADATA_FILE = ".premigration.json";

// One summary entry per logical pre-migration run (initial, final-sync, or a
// standalone run). Counts only — never label strings.
interface PreMigrationRunSummary {
  label: string;
  finishedAt: string;
  totalExpected: number;
  totalProcessed: number;
  reserved: number;
  renewed: number;
  skippedNeverRegistered: number;
  skippedExpiredPastGrace: number;
  /// Names left unreserved because a Graveyard is their v1 registrant.
  skippedGraveyard: number;
  invalidLabels: number;
  alreadyOnV2: number;
  /// Reservations already carrying an expiry at least as long as this run would set,
  /// so nothing was submitted for them. They are pre-migrated all the same.
  upToDate: number;
  failed: number;
}

interface PreMigrationMetadata {
  network: string;
  deploymentNetwork: string;
  chainId?: number;
  updatedAt: string;
  resolved: {
    finishedAt: string;
    totalNames: number;
    namesPreMigrated: number;
    newReservations: number;
    expiryResyncs: number;
    alreadyCurrent: number;
    skippedNeverRegistered: number;
    skippedExpiredPastGrace: number;
    skippedGraveyard: number;
    invalidLabels: number;
    alreadyOnV2: number;
    failed: number;
  };
  runs: PreMigrationRunSummary[];
}

function checkpointToRunSummary(
  label: string,
  checkpoint: Checkpoint,
): PreMigrationRunSummary {
  return {
    label,
    finishedAt: checkpoint.timestamp,
    totalExpected: checkpoint.totalExpected,
    totalProcessed: checkpoint.totalProcessed,
    reserved: checkpoint.successCount,
    renewed: checkpoint.renewedCount,
    skippedNeverRegistered: checkpoint.skippedNeverRegisteredCount,
    skippedExpiredPastGrace: checkpoint.skippedPastGraceCount,
    skippedGraveyard: checkpoint.skippedGraveyardCount,
    invalidLabels: checkpoint.invalidLabelCount,
    alreadyOnV2: checkpoint.alreadyRegisteredCount,
    upToDate: checkpoint.upToDateCount,
    failed: checkpoint.failedLines.length,
  };
}

// The resolved roll-up reflects the run that finished most recently, which in
// the phased flow is the final-sync pass that re-scans the whole corpus and so
// represents the end state. `namesPreMigrated` = names currently reserved on v2:
// newly reserved this run, already-reserved names whose expiry was re-synced, and
// already-reserved names that needed no change. The last group is most of the corpus
// by the final sync, and leaving it out made the published figure describe only what
// the last run happened to touch rather than what is on v2.
function resolveFromRuns(
  runs: PreMigrationRunSummary[],
): PreMigrationMetadata["resolved"] {
  const latest = runs.reduce((a, b) => (b.finishedAt >= a.finishedAt ? b : a));
  return {
    finishedAt: latest.finishedAt,
    totalNames: latest.totalExpected,
    namesPreMigrated: latest.reserved + latest.renewed + latest.upToDate,
    newReservations: latest.reserved,
    expiryResyncs: latest.renewed,
    alreadyCurrent: latest.upToDate,
    skippedNeverRegistered: latest.skippedNeverRegistered,
    skippedExpiredPastGrace: latest.skippedExpiredPastGrace,
    skippedGraveyard: latest.skippedGraveyard,
    invalidLabels: latest.invalidLabels,
    alreadyOnV2: latest.alreadyOnV2,
    failed: latest.failed,
  };
}

// Persists a compact pre-migration counts sidecar into the deployment
// namespace, alongside `.deployment.json`. A dotfile so rocketh's loader ignores
// it (it only reads `.migrations.json` + non-dot `*.json` artifacts). Each run
// is upserted by `label` so a resume that re-writes its accumulated checkpoint
// updates its own entry in place instead of appending a duplicate.
function recordPreMigrationMetadata(opts: {
  deploymentsDir: string;
  deploymentNetwork: string;
  network: MigrationNetwork;
  label: string;
  checkpoint: Checkpoint;
}) {
  const dir = join(opts.deploymentsDir, opts.deploymentNetwork);
  if (!existsSync(dir)) return;
  const metadataPath = join(dir, PREMIGRATION_METADATA_FILE);

  let existing: PreMigrationMetadata | undefined;
  if (existsSync(metadataPath)) {
    try {
      existing = JSON.parse(readFileSync(metadataPath, "utf-8"));
    } catch {
      existing = undefined;
    }
  }

  const runs = (existing?.runs ?? []).filter((run) => run.label !== opts.label);
  runs.push(checkpointToRunSummary(opts.label, opts.checkpoint));

  const metadata: PreMigrationMetadata = {
    network: opts.network,
    deploymentNetwork: opts.deploymentNetwork,
    chainId: NETWORKS[opts.network].chain.id,
    updatedAt: new Date().toISOString(),
    resolved: resolveFromRuns(runs),
    runs,
  };

  writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);
}

// Resolves a namespace's deploy time, preferring the recorded metadata and
// falling back to the latest `.migrations.json` entry (unix-epoch seconds).
function readDeploymentDeployedAt(path: string): string | undefined {
  const metadataPath = join(path, DEPLOYMENT_METADATA_FILE);
  if (existsSync(metadataPath)) {
    try {
      const { deployedAt } = JSON.parse(readFileSync(metadataPath, "utf-8"));
      if (typeof deployedAt === "string") return deployedAt;
    } catch {}
  }
  const migrationsPath = join(path, ".migrations.json");
  if (existsSync(migrationsPath)) {
    try {
      const migrations = JSON.parse(
        readFileSync(migrationsPath, "utf-8"),
      ) as Record<string, number>;
      const timestamps = Object.values(migrations).filter(
        (value) => typeof value === "number" && Number.isFinite(value),
      );
      if (timestamps.length > 0) {
        return new Date(Math.max(...timestamps) * 1000).toISOString();
      }
    } catch {}
  }
  return undefined;
}

// Moves an existing deployment namespace aside so a fresh deployment can take
// its place. The archive is suffixed with the archived deployment's date and an
// auto-incrementing revision, e.g. `sepolia-20260525-r1`.
// A namespace that holds nothing but carried-over pinned mocks is not a
// deployment, so it stays in place for the new run to reuse.
export function archiveExistingDeploymentNamespace(
  root: string,
  environment: string,
) {
  const path = join(root, environment);
  if (!existsSync(path)) return;
  const pinned = new Set(PINNED_MOCK_TOKENS.map(({ name }) => `${name}.json`));
  const hasArtifacts = readdirSync(path).some(
    (file) => file.endsWith(".json") && !pinned.has(file),
  );
  if (!hasArtifacts) return;
  const deployedAt = readDeploymentDeployedAt(path) ?? new Date().toISOString();
  const stamp = deployedAt.slice(0, 10).replace(/-/g, "");
  let revision = 1;
  let archive = `${environment}-${stamp}-r${revision}`;
  while (existsSync(join(root, archive))) {
    revision += 1;
    archive = `${environment}-${stamp}-r${revision}`;
  }
  renameSync(path, join(root, archive));
  console.log(`archived existing ${environment} deployment to ${archive}`);
  // Ad-hoc records describe the namespace being archived, so they move with it.
  const adhoc = adhocNamespace(environment);
  if (existsSync(join(root, adhoc))) {
    const archivedAdhoc = adhocNamespace(archive);
    renameSync(join(root, adhoc), join(root, archivedAdhoc));
    console.log(`archived existing ${adhoc} records to ${archivedAdhoc}`);
  }
}

/// The dated archives of a namespace on the given chain, newest first.
function datedArchives(
  root: string,
  environment: string,
  chainId: number,
): string[] {
  if (!existsSync(root)) return [];
  const pattern = new RegExp(
    `^${environment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{8})-r(\\d+)$`,
  );
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const match = pattern.exec(entry.name);
      if (!match) return [];
      const recorded = readDeploymentChainId(join(root, entry.name));
      if (recorded !== undefined && recorded !== chainId) return [];
      return [
        { name: entry.name, stamp: match[1], revision: Number(match[2]) },
      ];
    })
    .sort((a, b) =>
      a.stamp === b.stamp
        ? b.revision - a.revision
        : b.stamp.localeCompare(a.stamp),
    )
    .map(({ name }) => name);
}

/// Copies each pinned mock that the namespace lacks from its newest dated archive
/// that holds one. The deploy step decides whether the copied record is kept.
/// Returns the names copied.
export function carryPinnedMockTokens(
  root: string,
  environment: string,
  chainId: number,
): string[] {
  const target = join(root, environment);
  const archives = datedArchives(root, environment, chainId);
  const carried: string[] = [];
  for (const { name } of PINNED_MOCK_TOKENS) {
    if (existsSync(join(target, `${name}.json`))) continue;
    const archive = archives.find((candidate) =>
      existsSync(join(root, candidate, `${name}.json`)),
    );
    if (!archive) continue;
    const contents = readFileSync(join(root, archive, `${name}.json`), "utf-8");
    let previous: { address?: string; buildInfoId?: string };
    try {
      previous = JSON.parse(contents) as typeof previous;
    } catch {
      continue;
    }
    if (!previous.address) continue;
    mkdirSync(target, { recursive: true });
    // rocketh won't load a populated namespace without `.chain`.
    const chainFile = join(target, ".chain");
    if (!existsSync(chainFile)) {
      const archivedChainFile = join(root, archive, ".chain");
      writeFileSync(
        chainFile,
        existsSync(archivedChainFile)
          ? readFileSync(archivedChainFile)
          : JSON.stringify({ chainId: String(chainId) }),
      );
    }
    writeFileSync(join(target, `${name}.json`), contents);
    if (previous.buildInfoId) {
      const buildInfo = join(
        root,
        archive,
        "build-info",
        `${previous.buildInfoId}.json`,
      );
      if (existsSync(buildInfo)) {
        mkdirSync(join(target, "build-info"), { recursive: true });
        writeFileSync(
          join(target, "build-info", `${previous.buildInfoId}.json`),
          readFileSync(buildInfo),
        );
      }
    }
    carried.push(name);
    console.log(`carried ${name} at ${previous.address} over from ${archive}`);
  }
  return carried;
}

// Minimal CLI option shapes. Commander hands us plain strings; the address and
// private-key fields below are boundary assertions for downstream signatures.
type NetworkCliOptions = {
  network: string;
  rpcUrl?: string;
  chainId?: string;
};

type DeploymentCliOptions = {
  deploymentNetwork?: string;
  deploymentsDir?: string;
};

// Phase commands that broadcast (or print calldata) as the v1 owner.
type V1OwnerWriteCliOptions = {
  privateKey?: `0x${string}`;
  impersonateOwner?: boolean;
  calldataOnly?: boolean;
};

// Phase commands that broadcast as a registry/proxy admin account.
type AdminSignerCliOptions = {
  privateKey?: `0x${string}`;
  impersonateAccount?: Address;
};

/// The key a signing command sends with: `--private-key` when given, none when it
/// impersonates an account on a fork or only writes calldata, else the first of the
/// named environment keys that is set. An impersonated account never falls back to an
/// environment key, which would sign as whichever account that key controls.
function signerPrivateKey(
  opts: AdminSignerCliOptions & { calldataOnly?: boolean },
  ...envKeys: string[]
): `0x${string}` | undefined {
  if (opts.privateKey) return opts.privateKey;
  if (opts.impersonateAccount || opts.calldataOnly) return undefined;
  return envPrivateKey(...envKeys);
}

type PremigrationRunCliOptions = NetworkCliOptions &
  DeploymentCliOptions &
  V1DeploymentOptions & {
    privateKey?: `0x${string}`;
    impersonateAccount?: Address;
    csvFile: string;
    mainnetRpcUrl?: string;
    registry?: Address;
    batchRegistrar?: Address;
    v1Resolver?: Address;
    v1BaseRegistrar?: Address;
    graveyards?: Address[];
    batchSize?: string;
    limit?: string;
    bonusPeriodDays?: string;
    maxGasPrice?: string;
    workDir?: string;
    dryRun?: boolean;
  };

type PremigrationVerifyCliOptions = NetworkCliOptions &
  DeploymentCliOptions &
  V1DeploymentOptions & {
    csvFile: string;
    mainnetRpcUrl?: string;
    registry?: Address;
    v1Resolver?: Address;
    v1BaseRegistrar?: Address;
    graveyards?: Address[];
    limit?: string;
    expectedStatus?: "reserved" | "registered" | "reserved-or-registered";
    bonusPeriodDays?: string;
  };

/// Phase 1 sends the owner's and the v1 owner's writes as it reaches them. On a real
/// chain, when either is an account other than the deployer, a missing key or a v1
/// registrar the v1 owner does not yet control stops the run part-way, so those
/// writes must be deferred and replayed afterwards with each account's own key.
/// Rehearsals on a simulated node are left alone. The owner and v1 owner default as
/// phase 1 defaults them.
export async function requireDeferredSeparateSigners(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
  provider?: RpcProvider;
  deployer?: Address;
  owner?: Address;
  v1Owner?: Address;
  deferV1OwnerTransactions?: boolean;
}) {
  const { deployer } = opts;
  if (opts.deferV1OwnerTransactions || !deployer) return;
  const accounts = {
    owner: opts.owner ?? (opts.network === "mainnet" ? MAINNET_DAO : deployer),
    "v1 owner": opts.v1Owner ?? NETWORKS[opts.network].defaultV1Owner,
  };
  const separate = Object.entries(accounts)
    .filter(([, address]) => address && !sameAddress(address, deployer))
    .map(([name, address]) => `${name} ${address}`);
  if (separate.length === 0) return;
  const client = publicClient(opts.rpcUrl, migrationChain(opts), opts.provider);
  if (await describeSimulatedEndpoint(client, opts.rpcUrl)) return;
  throw new Error(
    `the ${separate.join(" and ")} differ from the deployer ${deployer}: pass --defer-v1-owner-transactions and replay the recorded writes with execute-owner-txs`,
  );
}

// The deploy accounts and the local keys that control them, from the CLI options
// and the environment.
function deployV2Signers(opts: DeployV2CliOptions) {
  const network = withNetwork(opts).network;
  const deployerKey = envPrivateKey("DEPLOYER_KEY");
  const deployerAddress = deployerKey
    ? privateKeyToAccount(deployerKey).address
    : undefined;
  // The owner defaults to the DAO on mainnet and to the deployer elsewhere;
  // urManager defaults to the network's security council, else the deployer.
  // Only attach a key that controls the resolved account so the deployer key
  // is never used to act as the mainnet DAO or the security council.
  const ownerAddress =
    opts.owner ?? (network === "mainnet" ? MAINNET_DAO : deployerAddress);
  const urManagerAddress =
    opts.urManager ?? NETWORKS[network].defaultUrManager ?? deployerAddress;
  const v1OwnerAddress = opts.v1Owner ?? NETWORKS[network].defaultV1Owner;
  // Respect an explicit --deployer override (e.g. an impersonated/unlocked
  // account during a rehearsal or a key rotation): only attach the env key
  // when it actually controls the requested deployer, so DEPLOYER_KEY never
  // silently replaces the supplied sender.
  const deployerAccount = opts.deployer ?? deployerAddress;
  return {
    deployerAccount,
    // Checked before phase 1 sends anything.
    requireDeferral: (networkOpts: {
      network: MigrationNetwork;
      rpcUrl: string;
    }) =>
      requireDeferredSeparateSigners({
        ...networkOpts,
        chainId: opts.chainId,
        deployer: deployerAccount,
        owner: ownerAddress,
        v1Owner: v1OwnerAddress,
        deferV1OwnerTransactions: opts.deferV1OwnerTransactions,
      }),
    options: {
      deployer: opts.deployer,
      deployerPrivateKey: signerKeyForAccount(deployerAccount, [deployerKey]),
      ownerPrivateKey: signerKeyForAccount(ownerAddress, [
        envPrivateKey("OWNER_KEY"),
        deployerKey,
      ]),
      urManagerPrivateKey: signerKeyForAccount(urManagerAddress, [
        envPrivateKey("UR_MANAGER_KEY"),
        deployerKey,
      ]),
      v1Owner: v1OwnerAddress,
      // Wire the v1-owner account to a local key when one controls it, so it
      // is not left as a keyless node-signed address. Signers are keyed by
      // address, so a keyless v1-owner sharing the deployer's address would
      // otherwise overwrite the deployer's local signer and route every
      // deploy transaction through node-side signing the RPC cannot perform.
      v1OwnerPrivateKey: signerKeyForAccount(v1OwnerAddress, [
        envPrivateKey("SEPOLIA_V1_OWNER_KEY", "V1_OWNER_KEY"),
        deployerKey,
      ]),
    },
  };
}

type DeployV2CliOptions = NetworkCliOptions &
  DeploymentCliOptions &
  V1DeploymentOptions & {
    resume?: boolean;
    includeTestnetPremigrationRegistrar?: boolean;
    deferV1OwnerTransactions?: boolean;
    deferredV1OwnerTransactionsFile?: string;
    deployer?: Address;
    owner?: Address;
    urManager?: Address;
    v1Owner?: Address;
    impersonateV1Owner?: boolean;
    rpcCompatibility?: boolean;
    debugRpc?: boolean;
    tags?: string;
  };

type ForkFullCliOptions = Omit<RunForkFullOptions, "network"> &
  NetworkCliOptions;

type CleanTestnetCliOptions = Omit<RunCleanTestnetFullOptions, "network"> &
  NetworkCliOptions;

function withNetwork<T extends NetworkCliOptions>(
  opts: T,
): Omit<T, "network"> & { network: MigrationNetwork } {
  return {
    ...opts,
    network: parseMigrationNetwork(opts.network),
  } as Omit<T, "network"> & { network: MigrationNetwork };
}

// Parse the network and resolve the RPC URL (option or env) in one step, the
// pair every live/fork command needs before calling into the migration logic.
function withNetworkRpc<T extends NetworkCliOptions>(
  input: T,
): Omit<T, "network"> & { network: MigrationNetwork; rpcUrl: string } {
  const networkOpts = withNetwork(input);
  return {
    ...networkOpts,
    rpcUrl: requireRpcUrl(networkOpts, networkOpts.network),
  };
}

// The v1-owner key for an owner-gated write: an explicit option, otherwise the
// conventional environment variables.
function v1OwnerKeyFromEnv(opts: {
  privateKey?: `0x${string}`;
}): `0x${string}` | undefined {
  return (
    opts.privateKey ?? envPrivateKey("SEPOLIA_V1_OWNER_KEY", "V1_OWNER_KEY")
  );
}

export async function main(argv = process.argv): Promise<void> {
  loadDotEnv(resolve(import.meta.dirname, "../.env"));

  const program = new Command()
    .name("migration")
    .description(
      "Operate and rehearse the ENS v1 to v2 migration in explicit phases.",
    );

  // A command asked to record its prepared calls starts recording before it runs.
  program.hook("preAction", (_, actionCommand) => {
    const { calldataOut, calldataOnly } = actionCommand.opts<{
      calldataOut?: string;
      calldataOnly?: boolean;
    }>();
    if (calldataOut === undefined) return;
    if (!calldataOnly) {
      throw new Error(
        "--calldata-out records prepared calls; pass --calldata-only too",
      );
    }
    recordPreparedCallsTo(calldataOut);
  });

  program.addCommand(
    new Command("fetch-data")
      .description("Fetch ENS registration data from TheGraph into a CSV")
      .option(
        "--thegraph-api-key <key>",
        "TheGraph Gateway API key; falls back to THEGRAPH_API_KEY or GRAPH_API_KEY",
      )
      .option(
        "--network <network>",
        "ENS registrations network: mainnet or sepolia",
        "mainnet",
      )
      .option("--batch-size <number>", "Rows per TheGraph request", "1000")
      .option(
        "--start-id <labelhash>",
        "Resume after this registration id (exclusive)",
      )
      .option("--limit <number>", "Maximum registrations to fetch")
      .option(
        "--block <number>",
        "Pin the export to this indexed block; defaults to the subgraph head",
      )
      .option(
        "--output <file>",
        "Output CSV file",
        `csv-data/ens-registrations-${new Date().toISOString().split("T")[0]}.csv`,
      )
      .action(
        async (opts: {
          thegraphApiKey?: string;
          network?: string;
          batchSize?: string;
          startId?: string;
          limit?: string;
          block?: string;
          output: string;
        }) => {
          await runFetchData(opts);
        },
      ),
  );

  const premigration = new Command("premigration").description(
    "Run, resume, inspect, and verify pre-migration reservations.",
  );

  const addPremigrationOptions = (command: Command) =>
    addV1DeploymentOptions(
      addDeploymentOptions(
        addGraveyardOptions(addNetworkOptions(command))
          .option("--private-key <key>", "BatchRegistrar owner private key")
          .option(
            "--impersonate-account <address>",
            "Send as this BatchRegistrar owner on a local fork or Tenderly virtual testnet, ignoring the keys in the environment",
          )
          .requiredOption("--csv-file <path>", "Pre-migration CSV")
          .option("--mainnet-rpc-url <url>", "RPC URL for v1 expiry reads")
          .option("--registry <address>", "v2 ETHRegistry address")
          .option("--batch-registrar <address>", "BatchRegistrar address")
          .option("--v1-resolver <address>", "ENSV1Resolver address")
          .option("--v1-base-registrar <address>", "v1 BaseRegistrar address")
          .option("--batch-size <number>", "Names per batch", "50")
          .option("--limit <number>", "Maximum names to process")
          .option(
            "--bonus-period-days <days>",
            "Days added to each name's v1 expiry to compute its v2 expiry",
          )
          .option(
            "--max-gas-price <gwei>",
            "Wait to send while the gas price (base fee plus median tip) is above this many gwei (default on mainnet: the median mainnet price; none elsewhere)",
          )
          .option("--work-dir <path>", "Directory for checkpoints and logs")
          .option("--dry-run", "Simulate without transactions", false),
      ),
    );

  premigration.addCommand(
    addPremigrationOptions(
      new Command("run").description(
        "Start pre-migration from a fresh checkpoint",
      ),
    ).action(async (opts: PremigrationRunCliOptions) => {
      const networkOpts = withNetworkRpc(opts);
      await runPreMigrationCommand(
        {
          ...networkOpts,
          metadataLabel: "run",
        },
        false,
      );
    }),
  );
  premigration.addCommand(
    addPremigrationOptions(
      new Command("resume").description("Resume pre-migration from checkpoint"),
    ).action(async (opts: PremigrationRunCliOptions) => {
      const networkOpts = withNetworkRpc(opts);
      await runPreMigrationCommand(
        {
          ...networkOpts,
          metadataLabel: "run",
        },
        true,
      );
    }),
  );
  premigration.addCommand(
    new Command("status")
      .description("Print the current pre-migration checkpoint")
      .option(
        "--work-dir <path>",
        "Directory containing preMigration-checkpoint.json",
      )
      .action(async (opts: { workDir?: string }) => {
        await printPreMigrationStatus(opts);
      }),
  );
  premigration.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          addGraveyardOptions(new Command("verify"))
            .description(
              "Verify eligible CSV names were reserved or registered on v2",
            )
            .requiredOption("--csv-file <path>", "Pre-migration CSV")
            .option("--mainnet-rpc-url <url>", "RPC URL for v1 expiry reads")
            .option("--registry <address>", "v2 ETHRegistry address")
            .option("--v1-resolver <address>", "Expected ENSV1Resolver address")
            .option("--v1-base-registrar <address>", "v1 BaseRegistrar address")
            .option("--limit <number>", "Maximum labels to verify")
            .option(
              "--expected-status <status>",
              "reserved, registered, or reserved-or-registered",
              "reserved-or-registered",
            )
            .option(
              "--bonus-period-days <days>",
              "Days added to each name's v1 expiry to compute its expected v2 expiry",
              "62",
            ),
        ),
      ),
    ).action(async (opts: PremigrationVerifyCliOptions) => {
      const networkOpts = withNetworkRpc(opts);
      await verifyPreMigration({
        ...networkOpts,
      });
    }),
  );

  premigration.addCommand(
    addV1DeploymentOptions(
      new Command("build-index")
        .description(
          "Build an independent labelhash-keyed index of v1 names for reconciliation",
        )
        .requiredOption("--work-dir <path>", "Directory to hold the index")
        .option(
          "--network <network>",
          "ENS registrations network: mainnet or sepolia",
          "mainnet",
        )
        .option(
          "--source <source>",
          "Where to read v1 names from: subgraph (TheGraph) or rpc (v1 BaseRegistrar logs)",
          "subgraph",
        )
        .option(
          "--thegraph-api-key <key>",
          "TheGraph Gateway API key; falls back to THEGRAPH_API_KEY or GRAPH_API_KEY",
        )
        .option("--batch-size <number>", "Rows per request", "1000")
        .option(
          "--block <number>",
          "Pin the index to this block; defaults to the source's head",
        )
        .option(
          "--resume",
          "Continue a partial index instead of rebuilding",
          false,
        )
        .option("--rpc-url <url>", "Network RPC URL (--source rpc)")
        .option("--chain-id <id>", "Chain id override (--source rpc)")
        .option(
          "--v1-base-registrar <address>",
          "v1 BaseRegistrar address (--source rpc)",
        )
        .option(
          "--from-block <number>",
          "First block to scan for registrations; defaults to the v1 BaseRegistrar deploy block, from its deployment record or else found on chain (--source rpc)",
        )
        .option(
          "--scan-range <number>",
          "Blocks per log query before narrowing (--source rpc)",
          "250000",
        ),
    ).action(
      async (
        opts: V1DeploymentOptions & {
          workDir: string;
          network?: string;
          source?: string;
          thegraphApiKey?: string;
          batchSize?: string;
          block?: string;
          resume?: boolean;
          rpcUrl?: string;
          chainId?: string;
          v1BaseRegistrar?: Address;
          fromBlock?: string;
          scanRange?: string;
        },
      ) => {
        const network = parseENSRegistrationNetwork(opts.network ?? "mainnet");
        const source = opts.source ?? "subgraph";
        if (source !== "subgraph" && source !== "rpc") {
          throw new Error(
            `unknown --source ${source}: expected "subgraph" or "rpc"`,
          );
        }

        const onProgress = (entries: number, cursor: string) => {
          console.log(`indexed ${entries} names (at ${cursor})`);
        };

        const meta =
          source === "rpc"
            ? await (async () => {
                const networkOpts = withNetworkRpc({
                  ...opts,
                  network,
                } as NetworkCliOptions);
                const chain = migrationChain(networkOpts);
                const client = publicClient(networkOpts.rpcUrl, chain);
                const baseRegistrar = requireV1Deployment(
                  networkOpts.network,
                  V1_BASE_REGISTRAR_NAME,
                  opts,
                );
                const registrar = opts.v1BaseRegistrar ?? baseRegistrar.address;
                // The registrar logged nothing before it existed, so its own
                // deploy block is the only sensible floor for the scan; without
                // it the walk starts at genesis and burns queries on empty
                // ranges. A record without a deploy receipt, or an address
                // that overrides it, leaves the block to be found on chain.
                const fromBlock =
                  opts.fromBlock !== undefined
                    ? Number(opts.fromBlock)
                    : ((opts.v1BaseRegistrar
                        ? undefined
                        : deploymentBlockNumber(baseRegistrar)) ??
                      (await firstBlockWithCode(client, registrar)));
                console.log(
                  `scanning ${V1_BASE_REGISTRAR_NAME} ${registrar} from block ${fromBlock}`,
                );
                return buildV1NameIndexFromRpc(
                  {
                    network,
                    workDir: opts.workDir,
                    fromBlock,
                    block: opts.block ? Number(opts.block) : undefined,
                    scanRange: parseNumber(opts.scanRange, 250_000),
                    batchSize: parseNumber(opts.batchSize, 500),
                    resume: opts.resume,
                    onProgress,
                  },
                  v1IndexClient(client, registrar),
                );
              })()
            : await (async () => {
                const thegraphApiKey =
                  opts.thegraphApiKey ??
                  envValue("THEGRAPH_API_KEY", "GRAPH_API_KEY");
                if (!thegraphApiKey) {
                  throw new Error(
                    "Missing --thegraph-api-key or THEGRAPH_API_KEY/GRAPH_API_KEY",
                  );
                }
                return buildV1NameIndex({
                  thegraphApiKey,
                  network,
                  workDir: opts.workDir,
                  batchSize: parseNumber(opts.batchSize, 1000),
                  block: opts.block ? Number(opts.block) : undefined,
                  resume: opts.resume,
                  onProgress,
                });
              })();

        console.log(
          `index complete: ${meta.entries} names @ block ${meta.block} (${meta.source})`,
        );
      },
    ),
  );

  premigration.addCommand(
    addV1DeploymentOptions(
      addNetworkOptions(
        new Command("changed-names")
          .description(
            "List the v1 names registered or renewed in a block range as a pre-migration CSV",
          )
          .requiredOption(
            "--out <path>",
            "CSV to write; its coverage goes to <path>.meta.json",
          )
          .option("--from-block <number>", "First block to read")
          .option(
            "--since <time>",
            "Read from the first block at or after this ISO 8601 time, in place of --from-block",
          )
          .option(
            "--to-block <block>",
            "Last block to read: a number, latest, or finalized",
            "finalized",
          )
          .option(
            "--label-csv <paths...>",
            "Registration exports that label names no controller log in the range labels",
          )
          .option("--v1-base-registrar <address>", "v1 BaseRegistrar address")
          .option(
            "--log-span <blocks>",
            "Most blocks per eth_getLogs call; narrowed when the RPC refuses",
            "50000",
          )
          .option(
            "--log-concurrency <count>",
            "Block ranges read at once",
            "4",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          V1DeploymentOptions & {
            out: string;
            fromBlock?: string;
            since?: string;
            toBlock: string;
            labelCsv?: string[];
            v1BaseRegistrar?: Address;
            logSpan: string;
            logConcurrency: string;
          },
      ) => {
        if ((opts.fromBlock === undefined) === (opts.since === undefined)) {
          throw new Error("give exactly one of --from-block and --since");
        }
        const networkOpts = withNetworkRpc(opts);
        const client = publicClient(
          networkOpts.rpcUrl,
          migrationChain(networkOpts),
        );
        const toBlock = /^\d+$/.test(opts.toBlock)
          ? BigInt(opts.toBlock)
          : (
              await client.getBlock({
                blockTag: opts.toBlock as "latest" | "finalized",
              })
            ).number;
        let fromBlock: bigint;
        if (opts.since !== undefined) {
          const since = Date.parse(opts.since);
          if (Number.isNaN(since)) {
            throw new Error(`--since ${opts.since} is not a time`);
          }
          fromBlock = await blockAtOrAfter(
            client,
            BigInt(Math.floor(since / 1000)),
            toBlock,
          );
        } else {
          fromBlock = BigInt(opts.fromBlock!);
        }
        if (fromBlock > toBlock + 1n) {
          throw new Error(
            `--from-block ${fromBlock} is past the last block to read, ${toBlock}`,
          );
        }
        const registrar =
          opts.v1BaseRegistrar ??
          requireV1Deployment(networkOpts.network, V1_BASE_REGISTRAR_NAME, opts)
            .address;
        console.log(
          `reading registrations and renewals in blocks ${fromBlock}–${toBlock}`,
        );
        const meta = await writeChangedNames(
          rpcLogReader(
            client,
            getAddress(registrar),
            labelControllers(networkOpts.network, opts),
          ),
          {
            registrar: getAddress(registrar),
            fromBlock,
            toBlock,
            span: BigInt(parseNumber(opts.logSpan, 50_000)),
            concurrency: parseNumber(opts.logConcurrency, 4),
            labelCsvs: opts.labelCsv,
            out: opts.out,
            onRetry: (error, span) =>
              console.log(
                `asking again for ${span} blocks after: ${error instanceof BaseError ? error.shortMessage : String(error)}`,
              ),
          },
        );
        console.log(
          `changed names: ${meta.names} in blocks ${meta.fromBlock}–${meta.toBlock} (${meta.labelledFromLogs} labelled by controller logs, ${meta.labelledFromCsv} from exports, ${meta.unlabelled} unlabelled); wrote ${opts.out}`,
        );
      },
    ),
  );

  premigration.addCommand(
    new Command("index-status")
      .description("Print the local v1 name index metadata")
      .requiredOption("--work-dir <path>", "Directory holding the index")
      .action(async (opts: { workDir: string }) => {
        const meta = readV1NameIndexMeta(opts.workDir);
        if (!meta) {
          console.log(`no index in ${opts.workDir}`);
          return;
        }
        console.log(JSON.stringify(meta, null, 2));
      }),
  );

  premigration.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          addGraveyardOptions(new Command("reconcile"))
            .description(
              "Reconcile the v1 name index against v2 state in both directions",
            )
            .requiredOption("--work-dir <path>", "Directory holding the index")
            .option(
              "--csv-file <path>",
              "Seeding CSV; checked to ensure it did not come from the index's own source",
            )
            .option("--mainnet-rpc-url <url>", "RPC URL for v1 reads")
            .option("--registry <address>", "v2 ETHRegistry address")
            .option("--v1-base-registrar <address>", "v1 BaseRegistrar address")
            .option(
              "--from-block <number>",
              "Block to scan v2 registry events from; defaults to the registry's deploy block",
            )
            .option(
              "--expected-status <status>",
              "reserved (before migration opens) or reserved-or-registered",
              "reserved",
            )
            .option(
              "--report-only",
              "Print the reconciliation without failing on discrepancies",
              false,
            )
            .option(
              "--check-fuses",
              "Also count names whose CANNOT_TRANSFER fuse is burned, which cannot be claimed through the transfer path (one wrapper read per name)",
              false,
            )
            .option(
              "--bonus-period-days <days>",
              "Days added to each name's v1 expiry to compute its expected v2 expiry",
              "62",
            )
            .option(
              "--cross-source-tolerance <count>",
              "How far the CSV's and the index's claimable counts may differ before the reconciliation fails",
              "0",
            )
            .option(
              "--fixture-work-dir <path>",
              "Work directory of a seeded fixture corpus: names it leaves unreserved on purpose are listed apart rather than counted as missing; repeat for each seeded cohort",
              (value: string, previous: string[] = []) => [...previous, value],
            ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions & {
          workDir: string;
          csvFile?: string;
          mainnetRpcUrl?: string;
          registry?: Address;
          v1BaseRegistrar?: Address;
          graveyards?: Address[];
          fromBlock?: string;
          expectedStatus?: "reserved" | "reserved-or-registered";
          reportOnly?: boolean;
          checkFuses?: boolean;
          bonusPeriodDays?: string;
          crossSourceTolerance?: string;
          fixtureWorkDir?: string[];
          deploymentsDir?: string;
          deploymentNetwork?: string;
        },
      ) => {
        const { fixtureWorkDir, ...rest } = opts;
        await reconcilePreMigration({
          ...withNetworkRpc(rest),
          fixtureWorkDirs: fixtureWorkDir,
        });
      },
    ),
  );

  program.addCommand(premigration);

  // Test-only ENSv1 fixture corpus. Seeded between phases 1 and 3; the subset of
  // it that models a name already reserved on v2 is then reserved by the
  // pre-migration phases from the CSV it emits. See docs/migration.md.
  program.addCommand(
    addFixtureSubcommands(
      new Command("fixture").description(
        "Seed the weighted ENSv1 migration fixture corpus and carry it through pre-migration.",
      ),
    ),
  );

  const phase = new Command("phase").description(
    "Run or verify individual live/fork migration phases.",
  );

  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          new Command("deploy-v2")
            .description(
              "Deploy the v2 migration contracts with the registrar deferred (archives any existing namespace and deploys fresh; use --resume to continue an interrupted deploy)",
            )
            .option(
              "--resume",
              "Continue an interrupted deploy into the existing namespace instead of archiving and deploying fresh",
              false,
            )
            .option(
              "--include-testnet-premigration-registrar",
              "Deploy the testnet v1 premigration registrar helper",
              false,
            )
            .option(
              "--defer-v1-owner-transactions",
              "Record v1-owner transactions instead of broadcasting them",
              false,
            )
            .option(
              "--deferred-v1-owner-transactions-file <path>",
              "JSONL file for deferred v1-owner transactions",
            )
            .option("--deployer <address>", "Deployer account address")
            .option("--owner <address>", "Owner/admin address")
            .option(
              "--ur-manager <address>",
              "Managed URP admin address (default: the network's security council, else the deployer)",
            )
            .option("--v1-owner <address>", "v1 owner address for v1 writes")
            .option(
              "--impersonate-v1-owner",
              "Impersonate v1 owner on a fork",
              false,
            )
            .option(
              "--rpc-compatibility",
              "Enable compatibility fallbacks for fork RPCs",
              false,
            )
            .option("--debug-rpc", "Log JSON-RPC error responses", false)
            .option(
              "--tags <tags>",
              "Comma-separated deploy tags to run instead of the default v2 migration tags; use --resume --tags hca for an HCA-only update",
            ),
        ),
      ),
    ).action(async (opts: DeployV2CliOptions) => {
      const networkOpts = withNetworkRpc(opts);
      const signers = deployV2Signers(opts);
      await signers.requireDeferral(networkOpts);
      await deployV2({
        ...networkOpts,
        ...signers.options,
        fresh: !opts.resume,
        saveDeployments: true,
        tags: opts.tags ? opts.tags.split(",").filter(Boolean) : undefined,
      });
    }),
  );
  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          new Command("redeploy-root")
            .description(
              "Replace the v2 root registry under the existing namespace, with every contract built over it, reusing the rest; the .eth registry keeps its address and reservations, and its parent is left for set-eth-parent. Refuses once the DAO proposal has executed or go-live has begun",
            )
            .option(
              "--defer-v1-owner-transactions",
              "Record v1-owner transactions instead of broadcasting them",
              false,
            )
            .option(
              "--deferred-v1-owner-transactions-file <path>",
              "JSONL file for deferred v1-owner transactions",
            )
            .option("--deployer <address>", "Deployer account address")
            .option("--owner <address>", "Owner/admin address")
            .option(
              "--ur-manager <address>",
              "Managed URP admin address (default: the network's security council, else the deployer)",
            )
            .option("--v1-owner <address>", "v1 owner address for v1 writes")
            .option(
              "--impersonate-v1-owner",
              "Impersonate v1 owner on a fork",
              false,
            )
            .option(
              "--rpc-compatibility",
              "Enable compatibility fallbacks for fork RPCs",
              false,
            )
            .option("--debug-rpc", "Log JSON-RPC error responses", false),
        ),
      ),
    ).action(async (opts: DeployV2CliOptions) => {
      const networkOpts = withNetworkRpc(opts);
      const { options, deployerAccount, requireDeferral } =
        deployV2Signers(opts);
      if (!deployerAccount) {
        throw new Error(
          "redeploy-root needs the deployer: set DEPLOYER_KEY or pass --deployer",
        );
      }
      await requireDeferral(networkOpts);
      await redeployRootRegistry({
        ...networkOpts,
        ...options,
        // The default phase 1 tags, so every script that wires the root runs.
        tags: undefined,
        deployerAddress: getAddress(deployerAccount),
      });
    }),
  );
  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          new Command("redeploy-contracts")
            .description(
              "Replace the deployed contracts whose build has changed, with every contract holding one of them as a constructor argument, reusing the rest; the set must be named with --replace. Refuses once the DAO proposal has executed or go-live has begun",
            )
            .requiredOption(
              "--replace <names>",
              "Comma-separated deployments the redeploy is expected to replace; it refuses unless this is exactly the set it works out",
            )
            .option(
              "--keep <names>",
              "Comma-separated deployments whose build has changed but whose deploy scripts keep the recorded contract",
              "",
            )
            .option(
              "--defer-v1-owner-transactions",
              "Record v1-owner transactions instead of broadcasting them",
              false,
            )
            .option(
              "--deferred-v1-owner-transactions-file <path>",
              "JSONL file for deferred v1-owner transactions",
            )
            .option("--deployer <address>", "Deployer account address")
            .option("--owner <address>", "Owner/admin address")
            .option(
              "--ur-manager <address>",
              "Managed URP admin address (default: the network's security council, else the deployer)",
            )
            .option("--v1-owner <address>", "v1 owner address for v1 writes")
            .option(
              "--impersonate-v1-owner",
              "Impersonate v1 owner on a fork",
              false,
            )
            .option(
              "--rpc-compatibility",
              "Enable compatibility fallbacks for fork RPCs",
              false,
            )
            .option("--debug-rpc", "Log JSON-RPC error responses", false),
        ),
      ),
    ).action(
      async (opts: DeployV2CliOptions & { replace: string; keep: string }) => {
        const networkOpts = withNetworkRpc(opts);
        const { options, deployerAccount, requireDeferral } =
          deployV2Signers(opts);
        if (!deployerAccount) {
          throw new Error(
            "redeploy-contracts needs the deployer: set DEPLOYER_KEY or pass --deployer",
          );
        }
        await requireDeferral(networkOpts);
        const names = (list: string) =>
          list
            .split(",")
            .map((name) => name.trim())
            .filter(Boolean);
        await redeployContracts({
          ...networkOpts,
          ...options,
          // The default phase 1 tags, so every script that builds a replaced
          // contract runs.
          tags: undefined,
          deployerAddress: getAddress(deployerAccount),
          keep: names(opts.keep),
          replace: names(opts.replace),
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("set-eth-parent")
          .description(
            "Point the .eth registry at the namespace's root registry after a root registry redeploy, once every contract built over the root reports the new one, the deployment check passes, every replaced contract's source is verified on Etherscan, and the new root's eth entry is in place",
          )
          .option(
            "--private-key <key>",
            "Deployer private key; falls back to DEPLOYER_KEY",
          )
          .option(
            "--impersonate-account <address>",
            "Impersonate the deployer on a fork",
          )
          .option(
            "--skip-source-verification",
            "Do not require verified source on Etherscan, for a fork whose contracts Etherscan cannot see",
            false,
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            privateKey?: `0x${string}`;
            impersonateAccount?: Address;
            skipSourceVerification?: boolean;
          },
      ) => {
        await setEthParent({
          ...withNetworkRpc(opts),
          privateKey: signerPrivateKey(opts, "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addV1OwnerWriteOptions(
      addV1DeploymentOptions(
        addDeploymentOptions(
          addNetworkOptions(
            new Command("disable-v1-registrars")
              .option(
                "--skip-preconditions",
                "Freeze v1 without requiring that premigration reconcile has passed (the reconciliation is what proves no claimable name was missed)",
                false,
              )
              .option(
                "--max-reconcile-age-blocks <blocks>",
                'How old the reconciliation pass may be before it must be re-run (default ~1 day; 0 requires it in the current block, "none" removes the bound)',
                "7200",
              )
              .description(
                "Disable every v1 registrar controller the active deployment did not authorize",
              ),
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions &
          V1OwnerWriteCliOptions & {
            skipPreconditions?: boolean;
            maxReconcileAgeBlocks?: string;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await disableV1Registrars({
          ...networkOpts,
        });
      },
    ),
  );
  phase.addCommand(
    addV1OwnerWriteOptions(
      addV1DeploymentOptions(
        addNetworkOptions(
          new Command("set-v1-reverse-default-resolver").description(
            "Point the v1 ReverseRegistrar default resolver at the v1 PublicResolver (v1-owner write)",
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions & V1DeploymentOptions & V1OwnerWriteCliOptions,
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await setV1ReverseDefaultResolver({
          ...networkOpts,
          privateKey: v1OwnerKeyFromEnv(opts),
        });
      },
    ),
  );
  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          new Command("verify-v1-registrars-disabled")
            .description(
              "Verify no v1 registrar controller outside the active deployment is enabled",
            )
            .option(
              "--require-active-grants",
              "Also assert the active deployment's own v1 grants are in place (run after phase 4, once every handoff contract has been authorized)",
              false,
            ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions & { requireActiveGrants?: boolean },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await verifyV1RegistrarsDisabled({
          ...networkOpts,
          requireActiveGrants: opts.requireActiveGrants,
        });
      },
    ),
  );

  phase.addCommand(
    addNetworkOptions(
      new Command("snapshot-resolution")
        .description(
          "Record how names resolve today, to compare against after the phase 7 cutover",
        )
        .requiredOption("--names <list>", "Comma-separated names to resolve")
        .requiredOption("--out-file <path>", "Where to write the snapshot")
        .option(
          "--universal-resolver <address>",
          "Universal Resolver to resolve through; defaults to the deployed top proxy",
        )
        .option("--coin-types <list>", "Comma-separated coin types to record")
        .option("--text-keys <list>", "Comma-separated text keys to record"),
    ).action(
      async (
        opts: NetworkCliOptions & {
          names: string;
          outFile: string;
          universalResolver?: Address;
          coinTypes?: string;
          textKeys?: string;
        },
      ) => {
        await snapshotResolution({ ...withNetworkRpc(opts) });
      },
    ),
  );

  phase.addCommand(
    addNetworkOptions(
      new Command("verify-resolution")
        .description(
          "Re-resolve a snapshot's names and fail on any record that stopped resolving or changed",
        )
        .requiredOption(
          "--snapshot-file <path>",
          "Snapshot written by snapshot-resolution",
        )
        .option(
          "--universal-resolver <address>",
          "Universal Resolver to resolve through; defaults to the snapshot's",
        )
        .option("--report-only", "Print differences without failing", false)
        .option(
          "--bonus-period-days <days>",
          "Days a v2 reservation adds to its v1 expiry; a .eth name past both is expected to stop resolving",
        ),
    ).action(
      async (
        opts: NetworkCliOptions & {
          snapshotFile: string;
          universalResolver?: Address;
          reportOnly?: boolean;
          bonusPeriodDays?: string;
        },
      ) => {
        await verifyResolution({ ...withNetworkRpc(opts) });
      },
    ),
  );

  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("verify-roles")
          .description(
            "Audit who holds which roles on the v2 registries against the deployment's intent, and write roles.md beside the namespace's artifacts: every role, owner and proxy admin on its contracts, read from the chain",
          )
          .option(
            "--deployer <address>",
            "Deployer address; defaults to the account that sent the namespace's deploy transactions",
          )
          .option(
            "--owner <address>",
            "Owner address; defaults to the owner the namespace's ETHRegistrar was deployed with, else the network's configured owner",
          )
          .option(
            "--name-owner <address>",
            "Holder of the eth and reverse tokens after the registry handover; defaults to the network's configured name owner, else the owner",
          )
          .option(
            "--from-block <number>",
            "Block to discover role holders from; defaults to the registry's deploy block",
          )
          .addOption(
            new Option(
              "--stage <stage>",
              "Point in the migration to audit against: before phase 6, after it, after the registry handover, or after DNSRegistrarV2 replaces TemporaryDNSRegistrar",
            )
              .choices(ROLE_AUDIT_STAGES)
              .default("post-handoff"),
          )
          .option("--report-only", "Print findings without failing", false),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            deployer?: Address;
            owner?: Address;
            nameOwner?: Address;
            fromBlock?: string;
            reportOnly?: boolean;
            stage?: RoleAuditStage;
          },
      ) => {
        await verifyV2Roles({ ...withNetworkRpc(opts) });
      },
    ),
  );

  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          addCalldataOnlyOptions(new Command("register-direct-names"))
            .description(
              "Register the network's directly registered names (such as on.eth on mainnet) straight to their owners with every role and admin role, taking a resolver or expiry from v1 where the table says; the deployer grants itself the .eth registry role each needs and revokes it again",
            )
            .option(
              "--deployer <address>",
              "Account holding the .eth registry admin roles; defaults to the signer, else the account that sent the namespace's deploy transactions",
            )
            .option(
              "--private-key <key>",
              "Deployer private key; falls back to DEPLOYER_KEY",
            )
            .option(
              "--impersonate-account <address>",
              "Impersonate the deployer on a fork",
            ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions & {
            deployer?: Address;
            privateKey?: `0x${string}`;
            impersonateAccount?: Address;
            calldataOnly?: boolean;
          },
      ) => {
        await registerDirectNames({
          ...withNetworkRpc(opts),
          privateKey: signerPrivateKey(opts, "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          new Command("verify-direct-names")
            .description(
              "Check the network's directly registered names are registered to their owners with their resolver and expiry and every role, and that the deployer kept no role it took to register them",
            )
            .option(
              "--deployer <address>",
              "Deployer address; defaults to the account that sent the namespace's deploy transactions",
            ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions & { deployer?: Address },
      ) => {
        await verifyDirectNames({ ...withNetworkRpc(opts) });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        addCalldataOnlyOptions(new Command("hand-over-registry-admin"))
          .description(
            "Hand the deployer's v2 registry authority to its final holders: the eth and reverse tokens, with every role on them, go to the name owner; the owner takes the root registry's and the .eth registry's root roles; the deployer drops every role it holds on them and renounces both batch registrars",
          )
          .option(
            "--owner <address>",
            "Account to hand the root registry to; defaults to the owner the namespace was deployed with, else the network's configured owner",
          )
          .option(
            "--name-owner <address>",
            "Account to give the eth and reverse tokens to; defaults to the network's configured name owner, else the owner",
          )
          .option(
            "--deployer <address>",
            "Account holding the roles; defaults to the signer, else the account that sent the namespace's deploy transactions",
          )
          .option(
            "--private-key <key>",
            "Deployer private key; falls back to DEPLOYER_KEY",
          )
          .option(
            "--impersonate-account <address>",
            "Impersonate the deployer on a fork",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            owner?: Address;
            nameOwner?: Address;
            deployer?: Address;
            privateKey?: `0x${string}`;
            impersonateAccount?: Address;
            calldataOnly?: boolean;
          },
      ) => {
        await handOverRegistryAdmin({
          ...withNetworkRpc(opts),
          privateKey: signerPrivateKey(opts, "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("verify-registrar-economics")
          .description(
            "Verify the registrar can price and take payment: oracle, the registrar's and the v1 renewer's beneficiary, and accepted tokens",
          )
          .option(
            "--expected-beneficiary <address>",
            "Assert the registrar's and the v1 renewer's payment beneficiary is this address",
          )
          .option(
            "--payment-tokens <list>",
            "Comma-separated payment tokens to check; defaults to the deployed mocks plus real USDC on mainnet",
          )
          .option("--report-only", "Print findings without failing", false),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            expectedBeneficiary?: Address;
            paymentTokens?: string;
            reportOnly?: boolean;
          },
      ) => {
        await verifyRegistrarEconomics({ ...withNetworkRpc(opts) });
      },
    ),
  );

  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("verify-deployment")
          .description(
            "Verify the code at every address in the namespace matches its artifact",
          )
          .option("--report-only", "Print findings without failing", false),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & { reportOnly?: boolean },
      ) => {
        await verifyDeployment({ ...withNetworkRpc(opts) });
      },
    ),
  );

  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          new Command("verify-reverse-adapters").description(
            "Verify the active reverse-registrar adapters hold their v1 controller grants",
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions & DeploymentCliOptions & V1DeploymentOptions,
      ) => {
        await verifyReverseAdapters({ ...withNetworkRpc(opts) });
      },
    ),
  );
  phase.addCommand(
    new Command("verify-owner-tx")
      .description(
        "Check a transaction about to be signed against the prepared owner transactions",
      )
      .requiredOption(
        "--file <path>",
        "JSONL file of prepared owner transactions",
      )
      .requiredOption("--to <address>", "Target the Safe will call")
      .requiredOption("--data <hex>", "Calldata the Safe will send")
      .option("--value <wei>", "Value the Safe will send", "0")
      .option("--role <role>", "Only consider transactions for this role")
      .action(
        async (opts: {
          file: string;
          to: string;
          data: string;
          value?: string;
          role?: string;
        }) => {
          await verifyOwnerTransaction(opts);
        },
      ),
  );

  phase.addCommand(
    addNetworkOptions(
      new Command("execute-owner-txs")
        .description("Execute prepared owner transactions from a JSONL file")
        .requiredOption(
          "--file <path>",
          "JSONL file of prepared owner transactions",
        )
        .option(
          "--role <role>",
          "Only execute transactions for this role/account",
        )
        .option("--private-key <key>", "Owner private key")
        .option(
          "--impersonate-account <address>",
          "Send as this account on a local fork instead of signing, as a rehearsal plays a DAO proposal",
        )
        .option(
          "--journal-file <path>",
          "Record of executed transactions, so a re-run does not re-send them (default: <file>.executed.json)",
        )
        .option(
          "--force",
          "Re-send transactions the journal already records as executed",
          false,
        )
        .option(
          "--dry-run",
          "Print matching transactions without broadcasting",
          false,
        ),
    ).action(
      async (
        opts: NetworkCliOptions & {
          file: string;
          role?: string;
          privateKey?: `0x${string}`;
          impersonateAccount?: Address;
          dryRun?: boolean;
          journalFile?: string;
          force?: boolean;
        },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await executePreparedOwnerTransactions({
          ...networkOpts,
          privateKey: opts.privateKey,
          journalFile: opts.journalFile,
          force: opts.force,
        });
      },
    ),
  );
  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        new Command("build-dao-proposal")
          .description(
            "Merge prepared owner transactions into one decoded DAO proposal",
          )
          .requiredOption(
            "--file <paths...>",
            "JSONL files of prepared owner transactions, in execution order",
          )
          .requiredOption(
            "--out-dir <dir>",
            "Directory to write the proposal to",
          )
          .option(
            "--network <network>",
            "Network whose deployments the calls target",
            "mainnet",
          ),
      ),
    ).action(
      (
        opts: DeploymentCliOptions &
          V1DeploymentOptions & {
            file: string[];
            outDir: string;
            network: string;
          },
      ) => {
        const network = parseMigrationNetwork(opts.network);
        const v1Environment =
          opts.v1DeploymentNetwork ?? NETWORKS[network].environment;
        const v1Roots = opts.v1DeploymentsDir
          ? [opts.v1DeploymentsDir]
          : [LOCAL_V1_DEPLOYMENTS_DIR, BUNDLED_V1_DEPLOYMENTS_DIR];
        const calls = buildDaoProposal({
          files: opts.file,
          outDir: opts.outDir,
          contractDirs: [
            join(
              opts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR,
              opts.deploymentNetwork ?? network,
            ),
            ...v1Roots.map((root) => join(root, v1Environment)),
          ],
        });
        console.log(`DAO proposal: ${calls.length} calls -> ${opts.outDir}`);
        for (const call of calls) {
          console.log(
            `  ${call.index}. ${call.contract}.${call.signature}  (${call.label})`,
          );
        }
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("verify-urp")
          .description("Verify top and managed UniversalResolverProxy status")
          .option("--top-urp <address>", "Top-level URP address")
          .option("--managed-urp <address>", "Managed URP address")
          .option(
            "--expected-top-implementation <address>",
            "Expected top-level URP implementation; defaults to the deployment's ManagedUniversalResolverProxy",
          )
          .option(
            "--expected-managed-implementation <address>",
            "Expected managed URP implementation; defaults to the deployment's UniversalResolverV2",
          )
          .option(
            "--expected-managed-admin <address>",
            "Expected managed URP admin; defaults to the network's security council, unchecked where none is configured",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            topUrp?: Address;
            managedUrp?: Address;
            expectedTopImplementation?: Address;
            expectedManagedImplementation?: Address;
            expectedManagedAdmin?: Address;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        const deploymentsDir =
          networkOpts.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
        const deploymentNetwork =
          networkOpts.deploymentNetwork ?? networkOpts.network;
        // Run after the cutover, where the top proxy fronts the managed one and the
        // managed one serves UniversalResolverV2. Without expectations the command
        // only prints the two proxies, so a switch that never executed would pass.
        await verifyUrp({
          ...networkOpts,
          expectedTopImplementation:
            networkOpts.expectedTopImplementation ??
            resolveDeploymentAddress(
              networkOpts.managedUrp,
              deploymentsDir,
              deploymentNetwork,
              "ManagedUniversalResolverProxy",
            ),
          expectedManagedImplementation:
            networkOpts.expectedManagedImplementation ??
            resolveDeploymentAddress(
              undefined,
              deploymentsDir,
              deploymentNetwork,
              "UniversalResolverV2",
            ),
          expectedManagedAdmin:
            networkOpts.expectedManagedAdmin ??
            NETWORKS[networkOpts.network].defaultUrManager,
        });
      },
    ),
  );
  phase.addCommand(
    addV1OwnerWriteOptions(
      addV1DeploymentOptions(
        addDeploymentOptions(
          addNetworkOptions(
            new Command("authorize-testnet-v1-premigration-registrar")
              .description(
                "Authorize the testnet premigration helper as a v1 registrar controller",
              )
              .option(
                "--registrar <address>",
                "TestnetV1PremigrationRegistrar address",
              ),
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions &
          V1OwnerWriteCliOptions & { registrar?: Address },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await authorizeTestnetV1PremigrationRegistrar({
          ...networkOpts,
          privateKey: v1OwnerKeyFromEnv(opts),
        });
      },
    ),
  );
  phase.addCommand(
    addV1OwnerWriteOptions(
      addV1DeploymentOptions(
        addDeploymentOptions(
          addNetworkOptions(
            new Command("activate-v1-graveyard")
              .description(
                "Phase 4: authorize Graveyard as a v1 BaseRegistrar controller",
              )
              .option("--graveyard <address>", "Graveyard address"),
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions &
          V1OwnerWriteCliOptions & { graveyard?: Address },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await activateV1Graveyard({
          ...networkOpts,
          privateKey: v1OwnerKeyFromEnv(opts),
        });
      },
    ),
  );
  phase.addCommand(
    addV1OwnerWriteOptions(
      addV1DeploymentOptions(
        addDeploymentOptions(
          addNetworkOptions(
            new Command("activate-v1-handoff-controllers")
              .description(
                "Phase 4: authorize Graveyard and the testnet premigration helper as v1 BaseRegistrar controllers",
              )
              .option("--graveyard <address>", "Graveyard address")
              .option(
                "--testnet-v1-premigration-registrar <address>",
                "TestnetV1PremigrationRegistrar address",
              ),
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions &
          V1OwnerWriteCliOptions & {
            graveyard?: Address;
            testnetV1PremigrationRegistrar?: Address;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await activateV1HandoffControllers({
          ...networkOpts,
          privateKey: v1OwnerKeyFromEnv(opts),
        });
      },
    ),
  );
  phase.addCommand(
    addV1OwnerWriteOptions(
      addV1DeploymentOptions(
        addDeploymentOptions(
          addNetworkOptions(
            new Command("authorize-v1-renewer")
              .description(
                "Phase 4: authorize ETHRenewerV1 as a v1 BaseRegistrar controller (renewals also need activate-v1-renewer, which hands it the registrar)",
              )
              .option("--eth-renewer-v1 <address>", "ETHRenewerV1 address"),
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions &
          V1OwnerWriteCliOptions & { ethRenewerV1?: Address },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await authorizeV1Renewer({
          ...networkOpts,
          privateKey: v1OwnerKeyFromEnv(opts),
        });
      },
    ),
  );
  phase.addCommand(
    addV1OwnerWriteOptions(
      addV1DeploymentOptions(
        addDeploymentOptions(
          addNetworkOptions(
            new Command("activate-v1-renewer")
              .description(
                "Phase 4: transfer v1 BaseRegistrar ownership to ETHRenewerV1, which is what makes renewals work (re-authorizes it as a controller if needed)",
              )
              .option("--eth-renewer-v1 <address>", "ETHRenewerV1 address"),
          ),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions &
          V1OwnerWriteCliOptions & { ethRenewerV1?: Address },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await activateV1RenewerAndTransferOwnership({
          ...networkOpts,
          privateKey: v1OwnerKeyFromEnv(opts),
        });
      },
    ),
  );
  phase.addCommand(
    addV1DeploymentOptions(
      addNetworkOptions(
        new Command("reclaim-v1-registrar-ownership")
          .description(
            "Reclaim v1 BaseRegistrar ownership from a prior migration's ETHRenewerV1 back to the v1 owner (run before re-migrating an already-migrated chain)",
          )
          .option("--v1-owner <address>", "v1 owner to reclaim ownership to")
          .option(
            "--private-key <key>",
            "Prior renewer owner private key (defaults to OWNER_KEY/DEPLOYER_KEY)",
          )
          .option(
            "--impersonate-owner",
            "Impersonate the prior renewer owner on a fork",
            false,
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          V1DeploymentOptions & {
            v1Owner?: Address;
            privateKey?: `0x${string}`;
            impersonateOwner?: boolean;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await reclaimV1RegistrarOwnership({
          ...networkOpts,
          v1Owner: opts.v1Owner ?? NETWORKS[networkOpts.network].defaultV1Owner,
          // An impersonated owner never falls back to an environment key, which
          // would sign as whichever account that key controls.
          privateKey: opts.impersonateOwner
            ? undefined
            : signerPrivateKey(opts, "OWNER_KEY", "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addNetworkOptions(
      new Command("retire-previous-v2-roles")
        .description(
          "Revoke the root roles a superseded deployment's contracts hold on its own registries (run after reclaim-v1-registrar-ownership)",
        )
        .requiredOption(
          "--namespaces <names>",
          "Comma-separated superseded deployment namespaces",
          (value: string) => value.split(",").map((name) => name.trim()),
        )
        .option("--deployments-dir <path>", "Deployment records directory")
        .option("--private-key <key>", "Registry role admin private key")
        .option(
          "--impersonate-account <address>",
          "Impersonate the registry role admin on a fork",
        ),
    ).action(
      async (
        opts: NetworkCliOptions &
          AdminSignerCliOptions & {
            namespaces: string[];
            deploymentsDir?: string;
          },
      ) => {
        // Never signs with an environment key: each superseded namespace has its
        // own admin, and a wrong key would only fail after the others ran.
        await retirePreviousV2Roles(withNetworkRpc(opts));
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        addCalldataOnlyOptions(new Command("switch-urp-to-managed"))
          .description(
            "Switch the top UniversalResolverProxy to ManagedUniversalResolverProxy",
          )
          .option("--top-urp <address>", "Top-level URP address")
          .option("--managed-urp <address>", "Managed URP address")
          .option("--private-key <key>", "Top URP admin private key")
          .option(
            "--impersonate-account <address>",
            "Impersonate top URP admin on a fork",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          AdminSignerCliOptions & {
            topUrp?: Address;
            managedUrp?: Address;
            calldataOnly?: boolean;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await switchTopUrpToManaged({
          ...networkOpts,
          privateKey: signerPrivateKey(
            opts,
            "SEPOLIA_TOP_URP_OWNER_KEY",
            "TOP_URP_OWNER_KEY",
          ),
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        addCalldataOnlyOptions(new Command("upgrade-managed-urp"))
          .description("Upgrade the managed URP to UniversalResolverV2")
          .option("--managed-urp <address>", "Managed URP address")
          .option(
            "--implementation <address>",
            "UniversalResolverV2 implementation",
          )
          .option("--private-key <key>", "Managed URP admin private key")
          .option(
            "--impersonate-account <address>",
            "Impersonate admin on a fork",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          AdminSignerCliOptions & {
            managedUrp?: Address;
            implementation?: Address;
            calldataOnly?: boolean;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await upgradeManagedUrp({
          ...networkOpts,
          privateKey: signerPrivateKey(opts, "UR_MANAGER_KEY", "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("disable-batch-registrar")
          .description("Revoke registrar/renew roles from BatchRegistrar")
          .option("--registry <address>", "v2 ETHRegistry address")
          .option("--batch-registrar <address>", "BatchRegistrar address")
          .option("--private-key <key>", "Registry role admin private key")
          .option(
            "--impersonate-account <address>",
            "Impersonate registry role admin on a fork",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          AdminSignerCliOptions & {
            registry?: Address;
            batchRegistrar?: Address;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await disableBatchRegistrar({
          ...networkOpts,
          privateKey: signerPrivateKey(opts, "OWNER_KEY", "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("verify-batch-registrar-disabled")
          .description(
            "Verify BatchRegistrar no longer has registrar/renew roles",
          )
          .option("--registry <address>", "v2 ETHRegistry address")
          .option("--batch-registrar <address>", "BatchRegistrar address"),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            registry?: Address;
            batchRegistrar?: Address;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await verifyBatchRegistrarDisabled({
          ...networkOpts,
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("batch-registrar-owner")
          .description("Print and optionally verify the BatchRegistrar owner")
          .option("--batch-registrar <address>", "BatchRegistrar address")
          .option(
            "--expected-owner <address>",
            "Expected BatchRegistrar owner",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            batchRegistrar?: Address;
            expectedOwner?: Address;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await checkBatchRegistrarOwner({
          ...networkOpts,
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("enable-v2-registrar")
          .description("Grant registrar/renew roles to ETHRegistrar")
          .option("--registry <address>", "v2 ETHRegistry address")
          .option("--eth-registrar <address>", "ETHRegistrar address")
          .option("--private-key <key>", "Registry role admin private key")
          .option(
            "--impersonate-account <address>",
            "Impersonate registry role admin on a fork",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          AdminSignerCliOptions & {
            registry?: Address;
            ethRegistrar?: Address;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await enableV2Registrar({
          ...networkOpts,
          privateKey: signerPrivateKey(opts, "OWNER_KEY", "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addNetworkOptions(
          new Command("verify-v1-renewer")
            .description(
              "Phase 4: verify ETHRenewerV1 is a v1 BaseRegistrar controller and owns the registrar, which is what a renewal needs",
            )
            .option("--eth-renewer-v1 <address>", "ETHRenewerV1 address"),
        ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          V1DeploymentOptions & { ethRenewerV1?: Address },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await verifyV1Renewer({
          ...networkOpts,
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("verify-v2-registrar")
          .description("Verify ETHRegistrar has registrar/renew roles")
          .option("--registry <address>", "v2 ETHRegistry address")
          .option("--eth-registrar <address>", "ETHRegistrar address"),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions & {
            registry?: Address;
            ethRegistrar?: Address;
          },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await verifyV2Registrar({
          ...networkOpts,
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("enable-migration")
          .description(
            "Grant the register-reserved role to both migration controllers, opening v1 → v2 migration",
          )
          .option("--registry <address>", "v2 ETHRegistry address")
          .option(
            "--unlocked-migration-controller <address>",
            "UnlockedMigrationController address",
          )
          .option(
            "--locked-migration-controller <address>",
            "LockedMigrationController address",
          )
          .option("--private-key <key>", "Registry role admin private key")
          .option(
            "--impersonate-account <address>",
            "Impersonate registry role admin on a fork",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          AdminSignerCliOptions &
          MigrationControllerAddresses & { registry?: Address },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await enableMigration({
          ...networkOpts,
          privateKey: signerPrivateKey(opts, "OWNER_KEY", "DEPLOYER_KEY"),
        });
      },
    ),
  );
  phase.addCommand(
    addDeploymentOptions(
      addNetworkOptions(
        new Command("verify-migration-enabled")
          .description(
            "Verify both migration controllers hold the register-reserved role",
          )
          .option("--registry <address>", "v2 ETHRegistry address")
          .option(
            "--unlocked-migration-controller <address>",
            "UnlockedMigrationController address",
          )
          .option(
            "--locked-migration-controller <address>",
            "LockedMigrationController address",
          ),
      ),
    ).action(
      async (
        opts: NetworkCliOptions &
          DeploymentCliOptions &
          MigrationControllerAddresses & { registry?: Address },
      ) => {
        const networkOpts = withNetworkRpc(opts);
        await verifyMigrationEnabled({
          ...networkOpts,
        });
      },
    ),
  );
  program.addCommand(phase);

  const fork = new Command("fork").description("Run Anvil fork rehearsals.");
  fork.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addFixtureRehearsalOptions(
          addNetworkOptions(
            new Command("full")
              .description(
                "Run the full phased migration rehearsal against an Anvil fork",
              )
              .option(
                "--direct",
                "Use --rpc-url directly instead of starting Anvil",
                false,
              )
              .option("--port <port>", "Local Anvil port")
              .requiredOption("--csv-file <path>", "Registration CSV")
              .option("--batch-size <number>", "Names per pre-migration batch")
              .option(
                "--initial-limit <count>",
                "Optional cap before disabling v1 registrars",
              )
              .option(
                "--finish-limit <count>",
                "Optional cap after disabling v1 registrars",
              )
              .option(
                "--work-dir <path>",
                "Directory for fork logs, checkpoints, and generated CSV",
              )
              .option(
                "--resume-from-phase <phase>",
                "Resume the full rehearsal from phase 2",
              )
              .option(
                "--require-full-coverage",
                "Fail instead of silently running a reduced set of smoke checks (post-migration mode, or a network with no mintable payment token)",
                false,
              )
              .option(
                "--resolution-names <list>",
                "Extra comma-separated names to snapshot and re-check across the phase 7 cutover",
              )
              .option(
                "--save-deployments",
                "Persist deployment JSON files",
                false,
              )
              .option(
                "--include-testnet-premigration-registrar",
                "Deploy the testnet v1 premigration registrar helper",
                false,
              )
              .option(
                "--snapshot-file <path>",
                "Optional file to write a pre-rehearsal snapshot id",
              )
              .option("--deployer <address>", "Migration deployer address")
              .option("--owner <address>", "Migration owner/admin address")
              .option(
                "--name-owner <address>",
                "Account the registry handover gives the eth and reverse tokens to; defaults to the network's configured name owner, else the owner",
              )
              .option("--v1-owner <address>", "V1 owner address")
              .option("--ur-manager <address>", "Managed URP admin address")
              .option("--debug-rpc", "Log JSON-RPC error responses", false)
              .option(
                "--keep-anvil",
                "Leave the local Anvil process running",
                false,
              ),
          ),
          { stage: "rehearsal", generated: "on a fork" },
        ),
      ),
    ).action(async (opts: ForkFullCliOptions) => {
      const networkOpts = withNetworkRpc(opts);
      const forkRpcUrl = networkOpts.rpcUrl;
      // Tenderly virtual testnets support state controls; the standalone CLI has
      // no --tenderly flag, so detect it from the RPC like the Hardhat task does.
      const tenderly =
        networkOpts.tenderly ??
        (networkOpts.direct ? isTenderlyVirtualRpc(forkRpcUrl) : undefined);
      // Only the direct path against a non-state-control RPC needs configured
      // signer keys; Anvil forks and Tenderly/local RPCs provide impersonation.
      const needsKeys =
        Boolean(networkOpts.direct) &&
        !(Boolean(tenderly) || isLocalRpcUrl(forkRpcUrl));
      await runForkFull({
        ...networkOpts,
        tenderly,
        ...(needsKeys
          ? envMigrationSignerKeys({
              deployer: networkOpts.deployer,
              owner: networkOpts.owner,
              v1Owner:
                networkOpts.v1Owner ??
                NETWORKS[networkOpts.network].defaultV1Owner,
              urManager: networkOpts.urManager,
            })
          : {}),
      });
    }),
  );
  program.addCommand(fork);

  program.addCommand(
    addV1DeploymentOptions(
      addDeploymentOptions(
        addFixtureRehearsalOptions(
          addNetworkOptions(
            new Command("clean-testnet")
              .description(
                "Deploy fresh testnet v1 contracts and run the full phased migration",
              )
              .option(
                "--csv-file <path>",
                "Optional registration CSV to seed in addition to generated smoke labels",
              )
              .option("--batch-size <number>", "Names per pre-migration batch")
              .option(
                "--initial-limit <count>",
                "Optional cap before disabling v1 registrars",
              )
              .option(
                "--finish-limit <count>",
                "Optional cap after disabling v1 registrars",
              )
              .option(
                "--work-dir <path>",
                "Directory for clean deploy logs, checkpoints, and generated CSV",
              )
              .option(
                "--snapshot-file <path>",
                "Optional file to write a pre-phase snapshot id after v1 deployment",
              )
              .option("--deployer <address>", "Migration deployer address")
              .option("--owner <address>", "Migration owner/admin address")
              .option(
                "--name-owner <address>",
                "Account the registry handover gives the eth and reverse tokens to; defaults to the network's configured name owner, else the owner",
              )
              .option("--v1-owner <address>", "V1 owner address")
              .option("--ur-manager <address>", "Managed URP admin address")
              .option(
                "--require-full-coverage",
                "Fail instead of silently running a reduced set of smoke checks",
                false,
              )
              .option(
                "--resolution-names <list>",
                "Extra comma-separated names to snapshot and re-check across the phase 7 cutover",
              )
              .option("--debug-rpc", "Log JSON-RPC error responses", false),
          ),
          { stage: "run", generated: "when impersonating" },
        ),
      ),
    ).action(async (opts: CleanTestnetCliOptions) => {
      const networkOpts = withNetworkRpc(opts);
      const forkRpcUrl = networkOpts.rpcUrl;
      // Hydrate signer keys only when the RPC lacks state controls; a local node
      // or Tenderly virtual testnet impersonates the configured accounts instead.
      const needsKeys = !(
        Boolean(networkOpts.tenderly) || hasRpcStateControls(forkRpcUrl)
      );
      await runCleanTestnetFull({
        ...networkOpts,
        ...(needsKeys
          ? envMigrationSignerKeys({
              deployer: networkOpts.deployer,
              owner: networkOpts.owner ?? networkOpts.deployer,
              v1Owner:
                networkOpts.v1Owner ??
                networkOpts.owner ??
                networkOpts.deployer,
              urManager: networkOpts.urManager ?? networkOpts.deployer,
            })
          : {}),
      });
    }),
  );

  program.parse(argv);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

export {
  createRpcSnapshot,
  isRetryableRpcRequest,
  isTenderlyVirtualRpc,
  saveRpcSnapshotFile,
} from "./migrations/rpc.js";

export {
  migrateUnwrappedV1Name,
  migrateWrappedV1Name,
  renewViaEthRenewerV1,
  runV2RegistrarSmoke,
} from "./migrations/smoke.js";

export { executePreparedOwnerTransactions } from "./migrations/ownerTx.js";
