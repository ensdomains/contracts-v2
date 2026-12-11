/// Primitives the migration tooling shares.
///
/// These are the pieces every entry point needs — the CLI, the hardhat tasks, and the
/// fixture corpus — and which each had grown its own copy of. A second copy of a
/// primitive is not just repetition: the copies drift, and the drift is invisible
/// until an operator runs one entry point from a directory the other never sees.
///
/// It imports `rpc.ts` for the chain-time helper behind the commitment wait, and
/// `rpc.ts` imports this module back, so the two load as a cycle. Nothing here may use
/// an `rpc.ts` export while the module is still loading.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  createPublicClient,
  custom,
  defineChain,
  getAddress,
  http,
  type Abi,
  type Address,
  type Chain,
} from "viem";
import { keccak256, stringToHex } from "viem";
import { mainnet, sepolia } from "viem/chains";

import { SEC_PER_DAY } from "../deploy-constants.js";
import {
  fetchWithDeadline,
  pollingIntervalFor,
  RPC_REPLY_DEADLINE_MS,
} from "../scriptUtils.js";
import { increaseTime } from "./rpc.js";

import { config as rockethConfig } from "../../rocketh/config.js";

/// Every message in an error's `cause` chain, outermost first.
///
/// Providers bury the useful part — a reverted call, a refused block span — under
/// several layers of wrapping, so a match against the outermost message alone misses
/// it. Bounded so a self-referencing chain cannot spin.
export function errorMessageChain(error: unknown): string[] {
  const messages: string[] = [];
  let current: unknown = error;
  while (current !== undefined && current !== null && messages.length < 10) {
    messages.push(current instanceof Error ? current.message : String(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return messages;
}

////////////////////////////////////////////////////////////////////////
// Networks
////////////////////////////////////////////////////////////////////////

export type MigrationNetwork = "sepolia" | "mainnet";

/// A JSON-RPC endpoint, narrowed to the one method every caller needs.
export type RpcProvider = {
  request(args: {
    method: string;
    params?: readonly unknown[] | object;
  }): Promise<unknown>;
};

/// A deployment artifact as rocketh writes it.
export type JsonDeployment = {
  address: Address;
  abi: readonly any[];
};

export type V1DeploymentOptions = {
  v1DeploymentsDir?: string;
  v1DeploymentNetwork?: string;
};

export type NetworkConfig = {
  chain: Chain;
  environment: MigrationNetwork;
  rpcEnv: string;
  defaultForkPort: number;
  defaultOwner: Address;
  defaultV1Owner: Address;
  // Admin of the managed URP a deploy creates or adopts, when the network names one;
  // otherwise the deployer administers it.
  defaultUrManager?: Address;
  // Holder of the root registry's `eth` token after the handover, when the network
  // names one.
  defaultNameOwner?: Address;
  chainTags: string[];
};

const DEFAULT_ANVIL_OWNER =
  "0x70997970c51812dc3a010c7d01b50e0d17dc79c8" as const;
const MAINNET_DAO = "0xFe89cc7aBB2C4183683ab71653C4cdc9B02D44b7" as const;
// The Sepolia ENS v1 BaseRegistrar owner EOA; derived from the `v1Owner` named
// account in rocketh/config.ts so the two values cannot drift apart.
const SEPOLIA_V1_OWNER = getAddress(rockethConfig.accounts.v1Owner.sepolia);
// The managed URP admin per network, from the `securityCouncil` named account in
// rocketh/config.ts for the same reason.
const SEPOLIA_UR_MANAGER = getAddress(
  rockethConfig.accounts.securityCouncil.sepolia,
);
const MAINNET_UR_MANAGER = getAddress(
  rockethConfig.accounts.securityCouncil.mainnet,
);
const MAINNET_NAME_OWNER = getAddress(rockethConfig.accounts.nameOwner.mainnet);

export const NETWORKS: Record<MigrationNetwork, NetworkConfig> = {
  sepolia: {
    chain: sepolia,
    environment: "sepolia",
    rpcEnv: "SEPOLIA_RPC_URL",
    defaultForkPort: 8547,
    defaultOwner: DEFAULT_ANVIL_OWNER,
    defaultV1Owner: SEPOLIA_V1_OWNER,
    defaultUrManager: SEPOLIA_UR_MANAGER,
    chainTags: [],
  },
  mainnet: {
    chain: mainnet,
    environment: "mainnet",
    rpcEnv: "MAINNET_RPC_URL",
    defaultForkPort: 8548,
    defaultOwner: MAINNET_DAO,
    defaultV1Owner: MAINNET_DAO,
    defaultUrManager: MAINNET_UR_MANAGER,
    defaultNameOwner: MAINNET_NAME_OWNER,
    chainTags: ["hasDao"],
  },
};

/// A `.eth` name registered straight to its owner on v2, outside pre-migration.
export type DirectRegistration = {
  label: string;
  owner: Address;
  /// The resolver to register with: a fixed address, or `"v1"` for the resolver the
  /// name has on v1 when it is registered.
  resolver: Address | "v1";
  /// The expiry to register with: a fixed time, or `"v1"` for the expiry the name
  /// has on v1 when it is registered.
  expiry: bigint | "v1";
};

/// Names each network registers directly on v2. They skip pre-migration because no
/// export carries their label and no registrar prices them, and the DAO chooses
/// their owner. A v2 name cannot be owned by the DAO timelock, which has no ERC-1155
/// receiver, so a DAO name goes to the name owner.
export const DIRECT_REGISTRATIONS: Partial<
  Record<MigrationNetwork, DirectRegistration[]>
> = {
  mainnet: [
    {
      label: "on",
      owner: MAINNET_NAME_OWNER,
      resolver: "v1",
      expiry: "v1",
    },
  ],
};

/// The names a network registers directly on v2; none where it lists none.
export function directRegistrations(
  network: MigrationNetwork,
): DirectRegistration[] {
  return DIRECT_REGISTRATIONS[network] ?? [];
}

////////////////////////////////////////////////////////////////////////
// Deployment artifact roots
////////////////////////////////////////////////////////////////////////

// Anchored to this file rather than to the process working directory. A cwd-relative
// root resolves differently depending on where a command was launched from, so the
// same artifacts are found by one entry point and missed by another.
/// `contracts/`, from this file. Every root below hangs off it, so a file move
/// changes one path rather than three — the previous form resolved each separately
/// and pointed all of them one directory too deep when this module moved.
const CONTRACTS_DIR = resolve(import.meta.dirname, "../..");

export const DEFAULT_DEPLOYMENTS_DIR = resolve(CONTRACTS_DIR, "deployments");
export const BUNDLED_V1_DEPLOYMENTS_DIR = resolve(
  CONTRACTS_DIR,
  "lib/ens-contracts/deployments",
);
export const LOCAL_V1_DEPLOYMENTS_DIR = resolve(
  CONTRACTS_DIR,
  "deployments/v1",
);

////////////////////////////////////////////////////////////////////////
// Chains and clients
////////////////////////////////////////////////////////////////////////

/// Transport-level retries for a dropped connection, on top of viem's own JSON-RPC
/// retries, which never see a request that failed to reach the node.
const RPC_RETRY_COUNT = 3;

export function forkChain(
  network: MigrationNetwork,
  chainId: number,
  rpcUrl: string,
): Chain {
  const base = NETWORKS[network].chain;
  return defineChain({
    ...base,
    id: chainId,
    name: chainId === base.id ? base.name : `${base.name} Fork ${chainId}`,
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

export function migrationChain(opts: {
  network: MigrationNetwork;
  rpcUrl: string;
  chainId?: string;
}): Chain {
  return forkChain(
    opts.network,
    parseNumber(opts.chainId, NETWORKS[opts.network].chain.id),
    opts.rpcUrl,
  );
}

export function publicClient(
  rpcUrl: string,
  chain: Chain,
  provider?: RpcProvider,
) {
  return createPublicClient({
    chain,
    transport: provider
      ? custom(provider as any)
      : http(rpcUrl, {
          retryCount: RPC_RETRY_COUNT,
          fetchFn: fetchWithDeadline(RPC_REPLY_DEADLINE_MS),
        }),
    pollingInterval: pollingIntervalFor(rpcUrl),
  });
}

////////////////////////////////////////////////////////////////////////
// Deployment artifacts
////////////////////////////////////////////////////////////////////////

function loadDeploymentFromRoot(
  root: string,
  environment: string,
  name: string,
): JsonDeployment | null {
  const path = join(root, environment, `${name}.json`);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as JsonDeployment;
}

export function loadV1Deployment(
  network: MigrationNetwork,
  name: string,
  opts: V1DeploymentOptions = {},
): JsonDeployment | null {
  const roots = opts.v1DeploymentsDir
    ? [resolve(opts.v1DeploymentsDir)]
    : [LOCAL_V1_DEPLOYMENTS_DIR, BUNDLED_V1_DEPLOYMENTS_DIR];
  const environment = opts.v1DeploymentNetwork ?? NETWORKS[network].environment;
  for (const root of roots) {
    const deployment = loadDeploymentFromRoot(root, environment, name);
    if (deployment) return deployment;
  }
  return null;
}

export function requireV1Deployment(
  network: MigrationNetwork,
  name: string,
  opts: V1DeploymentOptions = {},
): JsonDeployment {
  const deployment = loadV1Deployment(network, name, opts);
  if (!deployment) {
    const environment =
      opts.v1DeploymentNetwork ?? NETWORKS[network].environment;
    throw new Error(`Missing ${environment} v1 deployment: ${name}`);
  }
  return deployment;
}

export function loadV2Deployment(
  root: string,
  environment: string,
  name: string,
): JsonDeployment {
  const deployment = loadDeploymentFromRoot(resolve(root), environment, name);
  if (!deployment) {
    throw new Error(
      `Missing v2 deployment: ${resolve(root)}/${environment}/${name}.json`,
    );
  }
  return deployment;
}

export function maybeLoadV2Deployment(
  root: string,
  environment: string,
  name: string,
): JsonDeployment | null {
  return loadDeploymentFromRoot(resolve(root), environment, name);
}

export function resolveDeploymentAddress(
  explicitAddress: Address | undefined,
  deploymentsDir: string,
  environment: string,
  name: string,
): Address {
  if (explicitAddress) return explicitAddress;
  return loadV2Deployment(deploymentsDir, environment, name).address;
}

////////////////////////////////////////////////////////////////////////
// Parsing
////////////////////////////////////////////////////////////////////////

/// A numeric option, with a fallback for the absent case only.
///
/// A value that is present but will not parse is an error rather than the fallback:
/// a typo in a batch size or a bonus period would otherwise run the whole command
/// against a number nobody chose.
export function parseNumber(
  value: string | number | undefined,
  fallback: number,
): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Expected a numeric value, got: ${JSON.stringify(value)}`);
  }
  return parsed;
}

/// Whether two addresses are the same, whatever case they arrived in.
///
/// Addresses reach this tooling from three places that disagree on casing — chain
/// reads, deployment artifacts and CLI flags — so every comparison has to normalise
/// both sides. Saying that once removes the doubled call from the ~36 sites that
/// compare, without touching what any of them report when they differ.
export function sameAddress(a: Address, b: Address): boolean {
  return getAddress(a) === getAddress(b);
}

export function envValue(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  return undefined;
}

export function envPrivateKey(...names: string[]): `0x${string}` | undefined {
  return envValue(...names) as `0x${string}` | undefined;
}

export function parseMigrationNetwork(
  value: string | undefined,
): MigrationNetwork {
  if (value === "mainnet" || value === "sepolia") return value;
  throw new Error(`Unsupported network: ${value ?? "<missing>"}`);
}

////////////////////////////////////////////////////////////////////////
// Shared vocabulary
////////////////////////////////////////////////////////////////////////

export const V1_REGISTRATION_DURATION = 365n * SEC_PER_DAY;
export const V2_REGISTRATION_DURATION = 28n * SEC_PER_DAY;
export const V1_BASE_REGISTRAR_NAME = "BaseRegistrarImplementation";

export function labelId(label: string): bigint {
  return BigInt(keccak256(stringToHex(label)));
}

export function requireRpcUrl(
  opts: { rpcUrl?: string },
  network: MigrationNetwork,
): string {
  const config = NETWORKS[network];
  const rpcUrl = opts.rpcUrl ?? process.env[config.rpcEnv];
  if (!rpcUrl) {
    throw new Error(`Missing --rpc-url or ${config.rpcEnv}`);
  }
  return rpcUrl;
}

export async function waitForCommitmentAge(
  client: ReturnType<typeof publicClient>,
  seconds: bigint,
  useRpcStateControls: boolean,
) {
  if (useRpcStateControls) {
    await increaseTime(client, seconds);
    return;
  }
  const startTimestamp = (await client.getBlock()).timestamp;
  const targetTimestamp = startTimestamp + seconds + 15n;
  console.log(
    `waiting for commitment age until block timestamp ${targetTimestamp}`,
  );
  for (;;) {
    const currentTimestamp = (await client.getBlock()).timestamp;
    if (currentTimestamp >= targetTimestamp) return;
    const remainingSeconds = targetTimestamp - currentTimestamp;
    const delaySeconds = remainingSeconds < 12n ? remainingSeconds : 12n;
    await new Promise((resolvePromise) =>
      setTimeout(resolvePromise, Number(delaySeconds) * 1000),
    );
  }
}

export async function waitForSuccessfulReceipt(
  client: ReturnType<typeof publicClient>,
  hash: `0x${string}`,
  label: string,
) {
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status === "reverted") {
    throw new Error(`${label} reverted: ${hash}`);
  }
  return receipt;
}

/// Reads contract state as of a block, normally the one a write was just mined in.
/// A load-balanced RPC can answer a read at the latest block from a node that has
/// not seen that write yet, so a check made straight after it would report the old
/// state. A node that lacks the block refuses the read instead, and the read is
/// retried until one that has it answers. Without a block, it reads the latest state.
export async function readContractAtBlock<T>(
  client: ReturnType<typeof publicClient>,
  params: {
    address: Address;
    abi: Abi;
    functionName: string;
    args?: readonly unknown[];
  },
  blockNumber: bigint | undefined,
  retry: { attempts: number; delayMs: number } = READ_AT_BLOCK_RETRY,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await client.readContract({ ...params, blockNumber })) as T;
    } catch (error) {
      if (blockNumber === undefined || attempt >= retry.attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, retry.delayMs));
    }
  }
}

const READ_AT_BLOCK_RETRY = { attempts: 10, delayMs: 3_000 };
