import type { Address } from "viem";

export const MAX_EXPIRY = (1n << 64n) - 1n; // see: DatastoreUtils.sol

export const LOCAL_BATCH_GATEWAY_URL = "x-batch-gateway:true";
export const DEPLOYED_UNIVERSAL_RESOLVER_PROXY =
  "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe" as const;

export const NATIVE_ETH = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE" as const;

// ENS DAO Wallet (wallet.ensdao.eth)
export const DAO_WALLET = "0xFe89cc7aBB2C4183683ab71653C4cdc9B02D44b7" as const;

// ENS DAO Token Safe, a Safe whose only owner is the DAO timelock and which
// accepts ERC-1155 tokens.
export const DAO_TOKEN_SAFE =
  "0x5B716D6587d241166bC8914858640F8684F3A2F3" as const;

// ENS DAO Endowment Safe (endowment.ensdao.eth)
export const DAO_ENDOWMENT_SAFE =
  "0x4F2083f5fBede34C2714aFfb3105539775f7FE64" as const;

/// ENS DAO Security Council Safe
export const DAO_SECURITY_COUNCIL_SAFE =
  "0x7101B78638e34444F0a5AdE9e1149fbEeC029931" as const;

// Networks whose top URP already fronts a long-lived intermediate (managed) URP
// whose admin we control, keyed by network name. On these networks a fresh v2
// deployment reuses the existing intermediate URP instead of deploying a new one.
export const KNOWN_INTERMEDIATE_URP: Record<string, Address> = {
  sepolia: "0x6d80F2172CFdEc5730fE683860C33d26fC42e6F1",
} as const;

// Real mainnet payment tokens used by the rent price oracle in place of the
// free-mint test mocks (which must never ship to mainnet). Confirm/adjust the
// accepted set before a mainnet deploy.
export const MAINNET_USDC =
  "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as const;
export const MAINNET_DAI =
  "0x6B175474E89094C44Da98b954EedeAC495271d0F" as const;
export const MAINNET_WETH =
  "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" as const;
export const MAINNET_ETH_ORACLE =
  "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419" as const;

export const SEPOLIA_USDC =
  "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as const;
export const SEPOLIA_WETH =
  "0xC558DBdd856501FCd9aaF1E62eae57A9F0629a3c" as const;
export const SEPOLIA_ETH_ORACLE =
  "0x694AA1769357215DE4FAC081bf1f309aDC325306" as const;

// Constructor args for the faucet mock USDC; capped because anyone can mint.
export const MOCK_USDC_SYMBOL = "USDC";
export const MOCK_USDC_DECIMALS = 6;
export const MOCK_USDC_MAX_SUPPLY = 100_000_000n * 10n ** 6n;
export const MOCK_USDC_MINT_LIMIT = 10_000n * 10n ** 6n;
export const MOCK_USDC_DEPLOY_ARGS = [
  MOCK_USDC_SYMBOL,
  MOCK_USDC_DECIMALS,
  MOCK_USDC_MAX_SUPPLY,
  MOCK_USDC_MINT_LIMIT,
] as const;

export const RHINESTONE_INTENT_EXECUTOR =
  "0x00000000005aD9ce1f5035FD62CA96CEf16AdAAF" as const;

export const RHINESTONE_GAS_REFUND_PAYMASTER =
  "0x1d7df6Ddc7328Ac827EB4D7f171C60AFB7f9A599" as const;

// The NameWrapper-aware v1 public resolvers on each public network. Locked names
// on any of them are re-pointed at the v2 PublicResolver during migration.
export const MAINNET_WRAPPER_AWARE_PUBLIC_RESOLVERS = [
  "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63", // PublicResolverV3
  "0xF29100983E058B709F3D539b0c765937B804AC15", // PublicResolverV4
] as const;

export const SEPOLIA_WRAPPER_AWARE_PUBLIC_RESOLVERS = [
  "0x8FADE66B79cC9f707aB26799354482EB93a5B7dD",
  "0x8948458626811dd0c23EB25Cc74291247077cC51",
  "0xE99638b40E4Fff0129D56f03b55b6bbC4BBE49b5",
] as const;

interface Flags {
  [key: string]: bigint | Flags;
}

const FLAGS = {
  // see: EnhancedAccessControl.sol / EACBaseRolesLib.sol
  ALL: 0x1111111111111111111111111111111111111111111111111111111111111111n,
  // see: PermissionedRegistry.sol / RegistryRolesLib.sol
  REGISTRY: {
    REGISTRAR: 1n << 0n,
    REGISTER_RESERVED: 1n << 4n,
    SET_PARENT: 1n << 8n,
    UNREGISTER: 1n << 12n,
    RENEW: 1n << 16n,
    SET_SUBREGISTRY: 1n << 20n,
    SET_RESOLVER: 1n << 24n,
    CAN_TRANSFER: 1n << 28n,
    WAS_RESERVED: 1n << 32n,
    SET_URI: 1n << 36n,
    CAN_NAME: 1n << 120n,
    UPGRADE: 1n << 124n,
  },
  // see: PermissionedResolver.sol / PermissionedResolverLib.sol
  RESOLVER: {
    SET_ADDRESS: 1n << 0n,
    SET_TEXT: 1n << 4n,
    SET_CONTENTHASH: 1n << 8n,
    SET_ABI: 1n << 12n,
    SET_INTERFACE: 1n << 16n,
    SET_NAME: 1n << 20n,
    SET_DATA: 1n << 24n,
    LINK: 1n << 28n,
    CAN_NAME: 1n << 120n,
    UPGRADE: 1n << 124n,
  },
  // see: StandardRentPriceOracle.sol
  ORACLE: {
    UPDATE_TOKEN: 1n << 0n,
    DISABLE_TOKEN: 1n << 4n,
    CAN_NAME: 1n << 8n,
  },
  // see: PermissionedAddressSet.sol
  ADDRESS_SET: {
    APPROVE: 1n << 0n,
    CAN_NAME: 1n << 4n,
  },
} as const satisfies Flags;

function adminify(flags: Flags): Flags {
  return Object.fromEntries(
    Object.entries(flags).map(([k, x]) => [
      k,
      typeof x === "bigint" ? x << 128n : adminify(x),
    ]),
  );
}

const ADMIN = adminify(FLAGS) as typeof FLAGS;

export const ROLES = {
  ...FLAGS,
  ADMIN,
} as const;

export function toRequiredGrantRevokeRoles(roleBitmap: bigint) {
  return (roleBitmap | (roleBitmap >> 128n)) << 128n;
}

// Root roles that reach a registry's names: setting a name's child registry or
// resolver, unregistering it, and letting its owner transfer it, each with its admin
// role. A registry where nobody holds any of them at the root leaves its names
// emancipated. This is RegistryRolesLib.UNEMANCIPATED_ROLE_BITMAP.
export const DANGEROUS_ROOT_ROLES =
  ROLES.ADMIN.REGISTRY.CAN_TRANSFER |
  ROLES.REGISTRY.SET_SUBREGISTRY |
  ROLES.ADMIN.REGISTRY.SET_SUBREGISTRY |
  ROLES.REGISTRY.SET_RESOLVER |
  ROLES.ADMIN.REGISTRY.SET_RESOLVER |
  ROLES.REGISTRY.UNREGISTER |
  ROLES.ADMIN.REGISTRY.UNREGISTER;

// Every root role outside the dangerous set, each with its admin role: registering
// names and reserved names, setting the parent, renewing, setting the metadata URI,
// contract naming, and upgrading the registry. An emancipated registry only accepts
// an upgrade to an approved implementation, so the upgrade role reaches no name.
const SAFE_ROOT_ROLES =
  ROLES.REGISTRY.REGISTRAR |
  ROLES.ADMIN.REGISTRY.REGISTRAR |
  ROLES.REGISTRY.REGISTER_RESERVED |
  ROLES.ADMIN.REGISTRY.REGISTER_RESERVED |
  ROLES.REGISTRY.SET_PARENT |
  ROLES.ADMIN.REGISTRY.SET_PARENT |
  ROLES.REGISTRY.RENEW |
  ROLES.ADMIN.REGISTRY.RENEW |
  ROLES.REGISTRY.CAN_NAME |
  ROLES.ADMIN.REGISTRY.CAN_NAME |
  ROLES.REGISTRY.SET_URI |
  ROLES.ADMIN.REGISTRY.SET_URI |
  ROLES.REGISTRY.UPGRADE |
  ROLES.ADMIN.REGISTRY.UPGRADE;

// Role bitmaps for static deployment per README Static Deployment Permissions.
export const DEPLOYMENT_ROLES = {
  // RootRegistry root at deploy: every safe root role with its admin role.
  ROOT_REGISTRY_ROOT: SAFE_ROOT_ROLES,
  // RootRegistry and ETHRegistry root, held by the owner after the handover: every
  // safe root role with its admin role. None of them reaches a name, so both
  // registries leave their names emancipated.
  REGISTRY_OWNER_ROOT: SAFE_ROOT_ROLES,
  // The root registry's `eth` and `reverse` tokens: every role and admin role,
  // registered to the deployer and moved with the token to the name owner at the
  // handover.
  ROOT_NAME_TOKEN: FLAGS.ALL,
  // A `.eth` name registered straight to its owner outside pre-migration, such as
  // on.eth for the name owner: every role and admin role.
  DIRECT_REGISTRATION: FLAGS.ALL,
  // ETHRegistry root at deploy: REGISTRAR✓, REGISTER_RESERVED✓, SET_PARENT✓✓,
  // RENEW✓, CAN_NAME✓✓, SET_URI✓✓, UPGRADE✓✓. None of these reaches a name, so a
  // holder leaves .eth names emancipated.
  ETH_REGISTRY_ROOT:
    ROLES.ADMIN.REGISTRY.REGISTRAR |
    ROLES.ADMIN.REGISTRY.REGISTER_RESERVED |
    ROLES.REGISTRY.SET_PARENT |
    ROLES.ADMIN.REGISTRY.SET_PARENT |
    ROLES.ADMIN.REGISTRY.RENEW |
    ROLES.REGISTRY.CAN_NAME |
    ROLES.ADMIN.REGISTRY.CAN_NAME |
    ROLES.REGISTRY.SET_URI |
    ROLES.ADMIN.REGISTRY.SET_URI |
    ROLES.REGISTRY.UPGRADE |
    ROLES.ADMIN.REGISTRY.UPGRADE,
  // Restricted roles granted to manager of core registries:
  ROOT_REGISTRY_MANAGER: ROLES.REGISTRY.CAN_NAME | ROLES.REGISTRY.SET_URI,
  ETH_REGISTRY_MANAGER: ROLES.REGISTRY.CAN_NAME | ROLES.REGISTRY.SET_URI,
  // ETHRegistrar and BatchRegistrar are granted REGISTRAR and RENEW on ETHRegistry root at static deploy.
  ETH_REGISTRAR_ROOT: ROLES.REGISTRY.REGISTRAR | ROLES.REGISTRY.RENEW,
  ETH_RENEWER_V1_ROOT: ROLES.REGISTRY.RENEW,
  // UnlockedMigrationController and LockedMigrationController
  // only need to register() pre-migrated reservations on ETHRegistry (see: "ENSv2 Migration Case Study")
  MIGRATION_CONTROLLER_ROOT: ROLES.REGISTRY.REGISTER_RESERVED,

  TEMPORARY_DNS_REGISTRAR_ROOT:
    ROLES.REGISTRY.REGISTRAR | ROLES.REGISTRY.REGISTER_RESERVED,
} as const;

// see: IPermissionedRegistry.sol
export const STATUS = {
  AVAILABLE: 0,
  RESERVED: 1,
  REGISTERED: 2,
} as const;

// see: INameWrapper.sol
export const FUSES = {
  CANNOT_UNWRAP: 1 << 0,
  CANNOT_BURN_FUSES: 1 << 1,
  CANNOT_TRANSFER: 1 << 2,
  CANNOT_SET_RESOLVER: 1 << 3,
  CANNOT_SET_TTL: 1 << 4,
  CANNOT_CREATE_SUBDOMAIN: 1 << 5,
  CANNOT_APPROVE: 1 << 6,
  PARENT_CANNOT_CONTROL: 1 << 16,
  IS_DOT_ETH: 1 << 17,
  CAN_EXTEND_EXPIRY: 1 << 18,
  CAN_DO_EVERYTHING: 0,
} as const;

export const FUSE_MASKS = {
  PARENT_CONTROLLED: 0xffff0000,
  PARENT_RESERVED: 0x0000ff80, // bits 7-15 (docs say 17-32)
  USER_SETTABLE: 0xfffdffff, // ~IS_DOT_ETH
} as const;

// see: StandardRegistrar.sol
export const SEC_PER_DAY = 86400n;
export const SEC_PER_YEAR = 365n * SEC_PER_DAY;

export const MIN_COMMITMENT_AGE = 60n; // 1 minute
export const MAX_COMMITMENT_AGE = SEC_PER_DAY;

export const GRACE_PERIOD_V1 = 90n * SEC_PER_DAY;
export const GRACE_PERIOD_V2 = 28n * SEC_PER_DAY;
export const PREMIGRATION_BONUS_PERIOD =
  1n + (GRACE_PERIOD_V1 - GRACE_PERIOD_V2);

export const PRICE_DECIMALS = 12;
export const PRICE_SCALE = 10n ** BigInt(PRICE_DECIMALS);

export const MIN_REGISTER_DURATION = 28n * SEC_PER_DAY;
export const MIN_RENEW_DURATION = 1n;

export const PREMIUM_PRICE_INITIAL = PRICE_SCALE * 100_000_000n;
export const PREMIUM_HALVING_PERIOD = SEC_PER_DAY;
export const PREMIUM_PERIOD = SEC_PER_DAY * 21n;

export const BASE_RATE_PER_CP = [
  0n,
  0n,
  PRICE_SCALE * 640n,
  PRICE_SCALE * 160n,
  PRICE_SCALE * 8n,
].map((x) => (x + SEC_PER_YEAR - 1n) / SEC_PER_YEAR);

export const DISCOUNT_DENOMINATOR = 10n ** 38n;
function discountNumer(numer: bigint, denom: bigint) {
  return (DISCOUNT_DENOMINATOR * numer) / denom;
}
export const DISCOUNT_POINTS: { duration: bigint; numer: bigint }[] = [
  { duration: SEC_PER_YEAR * 2n, numer: discountNumer(7n, 8n) }, //// 1 - 14/16 = 12.50%
  { duration: SEC_PER_YEAR * 3n, numer: discountNumer(11n, 16n) }, // 1 - 11/16 = 31.25%
  { duration: SEC_PER_YEAR * 6n, numer: discountNumer(9n, 16n) }, /// 1 -  9/16 = 43.75%
];

export function ratioFromDecimals(decimals: number) {
  return [
    10n ** BigInt(Math.max(decimals - PRICE_DECIMALS, 0)),
    10n ** BigInt(Math.max(PRICE_DECIMALS - decimals, 0)),
  ];
}
