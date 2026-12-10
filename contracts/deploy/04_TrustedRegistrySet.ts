import { execute } from "@rocketh";
import { isAddressEqual } from "viem";
import { Artifact_PermissionedAddressSet } from "generated/artifacts/PermissionedAddressSet.js";

const NAMES = [
  "RootRegistry",
  "ETHRegistry",
  "UserRegistryImpl",
  "WrapperRegistryImpl",
] as const;

export default execute(
  async ({
    deploy,
    get,
    execute: write,
    read,
    namedAccounts: { deployer, owner },
  }) => {
    const set = await deploy("TrustedRegistrySet", {
      account: deployer,
      artifact: Artifact_PermissionedAddressSet,
      args: [owner],
    });

    if (isAddressEqual(deployer, owner)) {
      for (const name of NAMES) {
        console.log(`  - Adding ${name}`);
        await write(set, {
          account: owner,
          functionName: "approve",
          args: [get(name).address, true],
        });
      }
    } else {
      console.warn(
        `  -- Warn: TrustedRegistrySet requires setup: [${NAMES.join(", ")}]`,
      );
    }
  },
  {
    tags: ["TrustedRegistrySet", "v2"],
    dependencies: [...NAMES],
  },
);
