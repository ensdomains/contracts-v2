import { execute } from "@rocketh";
import type { Abi_INameWrapper } from "generated/abis/INameWrapper.js";
import type { Abi_PermissionedRegistry } from "generated/abis/PermissionedRegistry.js";
import type { Abi_IContractNamer } from "generated/abis/IContractNamer.js";
import { Artifact_ETHHelper } from "generated/artifacts/ETHHelper.js";
import { GRACE_PERIOD_V2 } from "../script/deploy-constants.ts";

export default execute(
  async ({ get, getV1, deploy, namedAccounts: { deployer } }) => {
    const nameWrapper = await getV1<Abi_INameWrapper>("NameWrapper");
    const ethRegistry = get<Abi_PermissionedRegistry>("ETHRegistry");
    const contractNamer = get<Abi_IContractNamer>("ContractNamer");

    await deploy("ETHHelper", {
      account: deployer,
      artifact: Artifact_ETHHelper,
      args: [
        nameWrapper.address,
        ethRegistry.address,
        contractNamer.address,
        GRACE_PERIOD_V2,
      ],
    });
  },
  {
    tags: ["ETHHelper", "v2", "migration:phase1:deploy-v2"],
    dependencies: ["NameWrapper", "ETHRegistry", "ContractNamer"],
  },
);
