import { describe, it } from "vitest";
import { forkAndAttach } from "./forkedFixture.js";
import { dnsEncodeName, getReverseName } from "../utils/utils.ts";
import { expectVar } from "../utils/expectVar.ts";
import { keccak256, stringToBytes } from "viem";

// USAGE: bun run test:hardhat test/fork/RegistrarAdapter.test.ts

// TODO: deploy, DefaultRegistrarAdapter

const { connection, forkedFixture, getV2DeploymentAddress } =
  await forkAndAttach();

async function fixture() {
  const F = await forkedFixture();

  //let { DNSTLDResolver } = F;
  //if (process.env.NEW) {
  console.log("Using new ReverseRegistrarAdapter");
  const ReverseRegistrarAdapter = await connection.viem.deployContract(
    "ReverseRegistrarAdapter",
    [
      F.v1.ReverseRegistrar.address,
      getV2DeploymentAddress("StandaloneHCAFactory"),
      F.ContractNamer.address,
    ],
  );
  //}

  await F.executeDAO({
    reason: "remove old adapter",
    contract: F.v1.ReverseRegistrar,
    functionName: "setController",
    args: [getV2DeploymentAddress("ReverseRegistrarAdapter"), false],
  });

  await F.executeDAO({
    reason: "add new adapter",
    contract: F.v1.ReverseRegistrar,
    functionName: "setController",
    args: [ReverseRegistrarAdapter.address, true],
  });

  return { ...F, ReverseRegistrarAdapter };
}

const loadFixture = () => connection.networkHelpers.loadFixture(fixture);

describe("ReverseRegistrarAdapter", () => {
  describe("AccessControl", () => {
    it("ADMIN_ROLE", async () => {
      const F = await loadFixture();
      const account = F.namedAccounts.WALLET_1;
      const addr = F.ContractNamer.address; // any
      const mock = await connection.viem.deployContract("MockAccessControl", [
        account.address,
      ]);
      await F.ReverseRegistrarAdapter.write.claim([mock.address, addr], {
        account,
      });
      const [resolver] = await F.UniversalResolver.read.findResolver([
        dnsEncodeName(getReverseName(mock.address)),
      ]);
      expectVar({ resolver }, addr);
    });

    it("ENS_NAMER_ROLE", async () => {
      const F = await loadFixture();
      const account = F.namedAccounts.WALLET_2;
      const addr = F.ContractNamer.address; // any
      const mock = await connection.viem.deployContract("MockAccessControl", [
        F.namedAccounts.WALLET_1.address,
      ]);
      await mock.write.grantRole([
        keccak256(stringToBytes("ENS_NAMER_ROLE")),
        account.address,
      ]);
      await F.ReverseRegistrarAdapter.write.claim([mock.address, addr], {
        account,
      });
      const [resolver] = await F.UniversalResolver.read.findResolver([
        dnsEncodeName(getReverseName(mock.address)),
      ]);
      expectVar({ resolver }, addr);
    });
  });
});
