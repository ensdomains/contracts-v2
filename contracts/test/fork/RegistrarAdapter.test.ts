import { describe, expect, it } from "vitest";
import { forkAndAttach } from "./forkedFixture.js";
import { dnsEncodeName, getReverseName } from "../utils/utils.ts";
import { expectVar } from "../utils/expectVar.ts";
import { keccak256, stringToBytes } from "viem";

// USAGE: bun run test:hardhat test/fork/RegistrarAdapter.test.ts

// TODO: deploy

const { connection, forkedFixture, getV2DeploymentAddress } =
  await forkAndAttach();

async function fixture() {
  const F = await forkedFixture();

  const standaloneHCAFactory = getV2DeploymentAddress("StandaloneHCAFactory");

  //let { ... } = F;
  //if (process.env.NEW) {
  console.log("Using new ReverseRegistrarAdapter");
  const ReverseRegistrarAdapter = await connection.viem.deployContract(
    "ReverseRegistrarAdapter",
    [
      F.v1.ReverseRegistrar.address,
      standaloneHCAFactory,
      F.ContractNamer.address,
    ],
  );

  const DefaultReverseRegistrarAdapter = await connection.viem.deployContract(
    "DefaultReverseRegistrarAdapter",
    [
      F.v1.DefaultRegistrar.address,
      standaloneHCAFactory,
      F.ContractNamer.address,
    ],
  );
  //}

  await F.executeDAO({
    reason: "remove old addr adapter",
    contract: F.v1.ReverseRegistrar,
    functionName: "setController",
    args: [getV2DeploymentAddress("ReverseRegistrarAdapter"), false],
  });

  await F.executeDAO({
    reason: "remove old default adapter",
    contract: F.v1.DefaultRegistrar,
    functionName: "setController",
    args: [getV2DeploymentAddress("DefaultReverseRegistrarAdapter"), false],
  });

  await F.executeDAO({
    reason: "add new addr adapter",
    contract: F.v1.ReverseRegistrar,
    functionName: "setController",
    args: [ReverseRegistrarAdapter.address, true],
  });

  await F.executeDAO({
    reason: "add new default adapter",
    contract: F.v1.DefaultRegistrar,
    functionName: "setController",
    args: [DefaultReverseRegistrarAdapter.address, true],
  });

  return { ...F, ReverseRegistrarAdapter, DefaultReverseRegistrarAdapter };
}

const loadFixture = () => connection.networkHelpers.loadFixture(fixture);

describe("ReverseAdapter", () => {
  describe("ReverseRegistrarAdapter", () => {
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

  describe("DefaultReverseRegistrarAdapter", () => {
    const name = "test.eth";
    it("ADMIN_ROLE", async () => {
      const F = await loadFixture();
      const account = F.namedAccounts.WALLET_1;
      const mock = await connection.viem.deployContract("MockAccessControl", [
        account.address,
      ]);
      await F.DefaultReverseRegistrarAdapter.write.setName(
        [mock.address, name],
        { account },
      );
      await expect(
        F.v1.DefaultRegistrar.read.nameForAddr([mock.address]),
      ).resolves.toStrictEqual(name);
    });

    it("ENS_NAMER_ROLE", async () => {
      const F = await loadFixture();
      const account = F.namedAccounts.WALLET_2;
      const mock = await connection.viem.deployContract("MockAccessControl", [
        F.namedAccounts.WALLET_1.address,
      ]);
      await mock.write.grantRole([
        keccak256(stringToBytes("ENS_NAMER_ROLE")),
        account.address,
      ]);
      await F.DefaultReverseRegistrarAdapter.write.setName(
        [mock.address, name],
        { account },
      );
      await expect(
        F.v1.DefaultRegistrar.read.nameForAddr([mock.address]),
      ).resolves.toStrictEqual(name);
    });
  });
});
