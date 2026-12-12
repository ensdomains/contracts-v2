import { execute } from "@rocketh";
import type { Abi_PublicResolver } from "generated/abis/PublicResolver.js";
import { Artifact_PermissionedAddressSet } from "generated/artifacts/PermissionedAddressSet.js";
import type { Address } from "viem";
import {
  MAINNET_WRAPPER_AWARE_PUBLIC_RESOLVERS,
  SEPOLIA_WRAPPER_AWARE_PUBLIC_RESOLVERS,
} from "../script/deploy-constants.js";

export default execute(
  async ({
    deploy,
    execute: write,
    getV1,
    read,
    namedAccounts: { deployer, owner },
    tags,
  }) => {
    const publicResolverSet = await deploy("PublicResolverSet", {
      account: deployer,
      artifact: Artifact_PermissionedAddressSet,
      args: [owner],
    });

    // The wrapper-aware v1 public resolvers whose locked names should be
    // re-pointed at the new v2 PublicResolver during migration. Public networks
    // and their forks list every historical deployment; a clean testnet or local
    // chain has only the single v1 PublicResolver it deployed.
    const wrapperAwarePublicResolvers: readonly Address[] = tags.hasDao
      ? MAINNET_WRAPPER_AWARE_PUBLIC_RESOLVERS
      : tags.sepolia && !tags["clean-testnet"]
        ? SEPOLIA_WRAPPER_AWARE_PUBLIC_RESOLVERS
        : [(await getV1<Abi_PublicResolver>("PublicResolver")).address];

    for (const addr of wrapperAwarePublicResolvers) {
      const approved = await read(publicResolverSet, {
        functionName: "includes",
        args: [addr],
      });
      if (approved) continue;

      await write(publicResolverSet, {
        account: owner,
        functionName: "approve",
        args: [addr, true],
      });
    }

    console.log("Wrapper-aware PublicResolvers:");
    console.table(wrapperAwarePublicResolvers);
  },
  {
    tags: ["PublicResolverSet", "v2"],
    dependencies: ["PublicResolver"],
  },
);
