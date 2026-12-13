import { execute } from "@rocketh";
import { Artifact_MockChainlinkAggregator } from "generated/artifacts/MockChainlinkAggregator.js";
import { Artifact_MockERC20 } from "generated/artifacts/test/mocks/MockERC20.sol/MockERC20.js";
import {
  isPinnedMockBuild,
  PINNED_MOCK_USDC,
} from "../script/pinnedMockTokens.js";

export default execute(
  async ({ deploy, getOrNull, namedAccounts: { deployer }, network, tags }) => {
    // Free-mint mock payment tokens must never ship to mainnet; the price
    // oracle wires real tokens there instead.
    if (tags.hasDao) return;

    // Keep an existing capped mock that is still on chain so its pinned address
    // survives metadata-only changes; replace anything else, e.g. an uncapped
    // mock or a record left over from a reset chain.
    const existing = getOrNull(PINNED_MOCK_USDC.name);
    const keep = existing
      ? isPinnedMockBuild(existing, PINNED_MOCK_USDC) &&
        (
          await network.provider.request({
            method: "eth_getCode",
            params: [existing.address, "latest"],
          })
        ).length > 2
      : false;
    // rocketh would reuse a record whose build matches without checking the
    // chain, so the replacement must override it.
    if (!keep) {
      await deploy(
        PINNED_MOCK_USDC.name,
        {
          account: deployer,
          artifact: PINNED_MOCK_USDC.artifact,
          args: [...PINNED_MOCK_USDC.args],
        },
        { alwaysOverride: true },
      );
    }

    await deploy("MockDAI", {
      account: deployer,
      artifact: Artifact_MockERC20,
      args: ["DAI", 18],
    });

    await deploy("MockWETH", {
      account: deployer,
      artifact: Artifact_MockERC20,
      args: ["WETH", 18],
    });

    const ethPrice = 2000;
    const decimals = 8; // arbitrary, matches mainnet
    const maxAge = 3600n; // arbitrary
    await deploy("MockChainlinkETHUSD", {
      account: deployer,
      artifact: Artifact_MockChainlinkAggregator,
      args: [BigInt(ethPrice) * 10n ** BigInt(decimals), maxAge, decimals],
    });
    console.log(`USD/ETH = $${ethPrice}`);
  },
  {
    tags: ["MockTokens", "migration:phase1:deploy-v2", "v2"],
  },
);
