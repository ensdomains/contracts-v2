import { execute } from "@rocketh";
import type { Abi_DNSTLDResolver } from "generated/abis/DNSTLDResolver.js";
import type { Abi_IPermissionedRegistry } from "generated/abis/IPermissionedRegistry.js";
import type { Abi_PublicSuffixList } from "generated/abis/PublicSuffixList.js";
import { Artifact_DNSRegistrar } from "generated/artifacts/src/dns/DNSRegistrar.sol/DNSRegistrar.js";
import {
  DAO_TOKEN_SAFE,
  DEPLOYMENT_ROLES,
  toRequiredGrantRevokeRoles,
} from "../script/deploy-constants.js";

export default execute(
  async ({
    get,
    getV1,
    deploy,
    execute: write,
    read,
    namedAccounts: { deployer, owner },
    tags,
  }) => {
    const ensRegistry = await getV1("ENSRegistry");
    const dnssec = await getV1("DNSSECImpl");
    const previous = await getV1("DNSRegistrar");
    const publicSuffixList = await getV1<Abi_PublicSuffixList>(
      "SimplePublicSuffixList",
    );
    const rootRegistry = get<Abi_IPermissionedRegistry>("RootRegistry");
    const dnsTLDResolver = get<Abi_DNSTLDResolver>("DNSTLDResolver");

    const dnsRegistrar = await deploy("DNSRegistrarV2", {
      account: deployer,
      artifact: Artifact_DNSRegistrar,
      args: [
        {
          ensRegistryV1: ensRegistry.address,
          fallbackResolver: dnsTLDResolver.address,
          rootRegistry: rootRegistry.address,
          dnssecOracle: dnssec.address,
          oracleGatewayProvider: get("DNSSECGatewayProvider").address,
          verifiableFactory: get("VerifiableFactory").address,
          contractNamer: get("ContractNamer").address,
          suffixes: publicSuffixList.address,
          implementation: get("UserRegistryImpl").address,
          tokenOwner: tags.hasDao ? DAO_TOKEN_SAFE : owner,
          owner: owner,
          previous: previous.address,
        },
      ],
    });

    // Granted whenever missing, so a resumed deploy repairs a grant an earlier run
    // did not make. Where the deployer holds no admin role (the DAO grants it), it
    // only warns.
    const roles = DEPLOYMENT_ROLES.DNS_REGISTRAR_ROOT;
    const hasGrant = await read(rootRegistry, {
      functionName: "hasRootRoles",
      args: [roles, dnsRegistrar.address],
    });
    if (!hasGrant) {
      const canGrant = await read(rootRegistry, {
        functionName: "hasRootRoles",
        args: [toRequiredGrantRevokeRoles(roles), deployer],
      });
      if (canGrant) {
        await write(rootRegistry, {
          account: deployer,
          functionName: "grantRootRoles",
          args: [roles, dnsRegistrar.address],
        });
      } else {
        console.warn(`  -- Warn: DNSRegistrar requires root roles`);
      }
    }
  },
  {
    tags: ["DNSRegistrarV2", "v2", "migration:phase1:deploy-v2"],
    dependencies: [
      "DNSRegistrar:contract",
      "ENSRegistry",
      "DNSSECImpl",
      "SimplePublicSuffixList",
      "RootRegistry",
      "DNSTLDResolver",
      "DNSSECGatewayProvider",
      "VerifiableFactory",
      "ContractNamer",
      "UserRegistryImpl",
    ],
  },
);
