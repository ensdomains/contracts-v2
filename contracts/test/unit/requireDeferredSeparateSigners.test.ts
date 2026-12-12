import { describe, expect, it } from "bun:test";
import type { Address } from "viem";

import { requireDeferredSeparateSigners } from "../../script/migrate.js";

const DEPLOYER = "0x00000000000000000000000000000000000000d1" as Address;
const OTHER = "0x00000000000000000000000000000000000000e2" as Address;
const LIVE_RPC = "https://rpc.example.invalid";

/// An endpoint that refuses the simulated-node probes, as a real chain does.
const realChain = {
  async request({ method }: { method: string }): Promise<unknown> {
    if (method === "eth_chainId") return "0xaa36a7";
    throw new Error(`method ${method} not supported`);
  },
};

/// An endpoint that answers the Anvil probe, as a fork does.
const anvilFork = {
  async request({ method }: { method: string }): Promise<unknown> {
    if (method === "eth_chainId") return "0xaa36a7";
    if (method === "anvil_nodeInfo") return {};
    throw new Error(`method ${method} not supported`);
  },
};

function check(
  overrides: Partial<Parameters<typeof requireDeferredSeparateSigners>[0]>,
) {
  return requireDeferredSeparateSigners({
    network: "sepolia",
    rpcUrl: LIVE_RPC,
    provider: realChain,
    deployer: DEPLOYER,
    owner: DEPLOYER,
    v1Owner: DEPLOYER,
    ...overrides,
  });
}

describe("requireDeferredSeparateSigners", () => {
  it("refuses a live run whose owner is not the deployer", async () => {
    await expect(check({ owner: OTHER })).rejects.toThrow(
      /owner 0x0+e2 differ from the deployer.*--defer-v1-owner-transactions/,
    );
  });

  it("refuses a live run whose v1 owner is not the deployer", async () => {
    await expect(check({ v1Owner: OTHER })).rejects.toThrow(/v1 owner/);
  });

  it("allows a live run that defers the separate signers' writes", async () => {
    await check({
      owner: OTHER,
      v1Owner: OTHER,
      deferV1OwnerTransactions: true,
    });
  });

  it("allows a live run where the deployer signs everything", async () => {
    await check({});
  });

  it("allows a rehearsal on a simulated node", async () => {
    await check({ owner: OTHER, provider: anvilFork });
    await check({ owner: OTHER, rpcUrl: "http://127.0.0.1:8545" });
  });

  it("takes the network's v1 owner when none is given", async () => {
    await expect(check({ v1Owner: undefined })).rejects.toThrow(/v1 owner/);
  });
});
