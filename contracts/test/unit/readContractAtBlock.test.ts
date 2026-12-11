import { describe, expect, it } from "bun:test";
import { parseAbi } from "viem";

import type { publicClient } from "../../script/migrations/plumbing.js";
import { readContractAtBlock } from "../../script/migrations/plumbing.js";

const PARAMS = {
  address: "0x0000000000000000000000000000000000000001",
  abi: parseAbi(["function owner() view returns (address)"]),
  functionName: "owner",
} as const;
const RETRY = { attempts: 3, delayMs: 0 };

/// A client whose reads fail a set number of times before answering, recording the
/// block each read asked for.
function stubClient(failures: number) {
  const blocks: (bigint | undefined)[] = [];
  const client = {
    readContract: async ({ blockNumber }: { blockNumber?: bigint }) => {
      blocks.push(blockNumber);
      if (blocks.length <= failures) throw new Error("header not found");
      return "answer";
    },
  } as unknown as ReturnType<typeof publicClient>;
  return { client, blocks };
}

describe("readContractAtBlock", () => {
  it("reads at the given block", async () => {
    const { client, blocks } = stubClient(0);
    expect(await readContractAtBlock<string>(client, PARAMS, 42n, RETRY)).toBe(
      "answer",
    );
    expect(blocks).toEqual([42n]);
  });

  it("retries while the node lacks the block", async () => {
    const { client, blocks } = stubClient(2);
    expect(await readContractAtBlock<string>(client, PARAMS, 42n, RETRY)).toBe(
      "answer",
    );
    expect(blocks).toEqual([42n, 42n, 42n]);
  });

  it("gives up after the last attempt", async () => {
    const { client, blocks } = stubClient(3);
    await expect(
      readContractAtBlock(client, PARAMS, 42n, RETRY),
    ).rejects.toThrow("header not found");
    expect(blocks).toHaveLength(3);
  });

  it("reads the latest state once, without retrying, when no block is given", async () => {
    const { client, blocks } = stubClient(1);
    await expect(
      readContractAtBlock(client, PARAMS, undefined, RETRY),
    ).rejects.toThrow("header not found");
    expect(blocks).toEqual([undefined]);
  });
});
