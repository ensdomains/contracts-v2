import { afterEach, describe, expect, it } from "vitest";
import {
  decodeAbiParameters,
  parseAbi,
  keccak256,
  parseAbiParameters,
  type Hex,
  encodeFunctionData,
  hexToString,
  zeroAddress,
} from "viem";
import { forkAndAttach } from "./forkedFixture.js";
import { makeResolutions } from "../utils/resolutions.js";
import {
  COIN_TYPE_ETH,
  dnsEncodeName,
  idFromLabel,
  namehash,
} from "../utils/utils.js";
import {
  DAO_TOKEN_SAFE,
  DAO_WALLET,
  DEPLOYMENT_ROLES,
} from "../../script/deploy-constants.js";
import fixtureData from "./DNSRegistrar.json" with { type: "json" };

const { dns, responses } = fixtureData;

const forkBlock = 26723434n;
const forkTime = 1798395863n;

// The DNS resolver asks for the signed TXT records first. The batch gateway
// then requests a signed answer for the specific address or text call.
const raffyTXT = encodeFunctionData({
  abi: parseAbi(["function resolve(bytes, uint16) view returns (bytes)"]),
  functionName: "resolve",
  args: [dnsEncodeName("raffy.xyz"), 16],
});

async function gateway({ data }: { data: Hex }): Promise<Hex> {
  if (data === raffyTXT) return dns["raffy.xyz"] as Hex;
  const hash = keccak256(data);
  const response = Object.values(responses).find((r) => r.requestHash === hash);
  if (!response) throw new Error("Unexpected gateway request");
  return response.answer as Hex;
}

const { connection, forkedFixture, getV2DeploymentAddress } =
  await forkAndAttach("mainnet", Number(forkBlock));

// Give every local block one second, including deployment and DAO calls.
async function checkTime() {
  const { time } = connection.networkHelpers;
  const height = BigInt(await time.latestBlock()) - forkBlock;
  expect(height).toBeGreaterThanOrEqual(0n);
  expect(height).toBeLessThan(60n);
  const timestamp = forkTime + height;
  expect(BigInt(await time.latest())).toBe(timestamp);
  return timestamp;
}

async function nextBlock() {
  await connection.networkHelpers.time.setNextBlockTimestamp(
    (await checkTime()) + 1n,
  );
}

afterEach(async () => {
  await checkTime();
});

async function fixture() {
  const client = await connection.viem.getPublicClient({
    ccipRead: { request: gateway },
  });
  expect(await client.getBlockNumber()).toBe(forkBlock);
  const F = await forkedFixture();
  await nextBlock();
  const registrar = await connection.viem.deployContract(
    "src/dns/DNSRegistrar.sol:DNSRegistrar",
    [
      {
        ensRegistryV1: F.v1.ENSRegistry.address,
        fallbackResolver: F.DNSTLDResolver.address,
        rootRegistry: F.RootRegistry.address,
        dnssecOracle: F.DNSSECImpl.address,
        oracleGatewayProvider: F.DNSSECGatewayProvider.address,
        verifiableFactory: getV2DeploymentAddress("VerifiableFactory"),
        contractNamer: F.ContractNamer.address,
        suffixes: F.SimplePublicSuffixList.address,
        implementation: getV2DeploymentAddress("UserRegistryImpl"),
        tokenOwner: DAO_TOKEN_SAFE,
        owner: DAO_WALLET,
        previous: F.v1.DNSRegistrar.address,
      },
    ],
  );
  const old = F.TemporaryDNSRegistrar.address;
  const root = F.RootRegistry;
  const roles = DEPLOYMENT_ROLES.DNS_REGISTRAR_ROOT;
  await nextBlock();
  await F.executeDAO({
    reason: "Grant DNSRegistrar the root registration roles",
    contract: root,
    functionName: "grantRootRoles",
    args: [roles, registrar.address],
  });
  for (const [operator, approved] of [
    [registrar.address, true],
    [old, false],
  ] as const) {
    await nextBlock();
    await F.executeDAO({
      reason: approved
        ? "Approve DNSRegistrar"
        : "Remove TemporaryDNSRegistrar approval",
      contract: F.DAOTokenSafe,
      functionName: "execTransaction",
      args: F.safeProxyCallArguments(
        root.address,
        encodeFunctionData({
          abi: root.abi,
          functionName: "setApprovalForAll",
          args: [operator, approved],
        }),
      ),
    });
    expect(await root.read.isApprovedForAll([DAO_TOKEN_SAFE, operator])).toBe(
      approved,
    );
  }
  await nextBlock();
  await F.executeDAO({
    reason: "Remove TemporaryDNSRegistrar root roles",
    contract: root,
    functionName: "revokeRootRoles",
    args: [DEPLOYMENT_ROLES.TEMPORARY_DNS_REGISTRAR_ROOT, old],
  });
  expect(await root.read.roles([0n, old])).toBe(0n);
  expect(await root.read.roles([0n, registrar.address])).toBe(roles);
  const [, stranger] = await connection.viem.getWalletClients();
  return { ...F, registrar, stranger, client };
}

describe("DNSRegistrar", () => {
  for (const { name, owner, avatar, url, email } of [
    {
      name: "raffy.xyz",
      owner: "0x51050ec063d393217B436747617aD1C2285Aeeee",
      avatar: "https://raffy.xyz/ens.jpg",
      url: "",
      email: "",
    },
    {
      name: "estmcmxci.co",
      owner: "0x703ae03fB120eC91e9Ed6d08Ce8044E498CC789B",
      avatar: "https://euc.li/estmcmxci.co",
      url: "https://estmcmxci.hl.hn",
      email: "m@estmcmxci.co",
    },
  ] as const) {
    it(name, async () => {
      const F = await connection.networkHelpers.loadFixture(fixture);
      const [label, tld] = name.split(".");
      const wire = dnsEncodeName(name);
      const records = makeResolutions({
        name,
        addresses: [{ coinType: COIN_TYPE_ETH, value: owner }],
        texts: [
          { key: "avatar", value: avatar },
          { key: "url", value: url },
          { key: "email", value: email },
        ],
      });
      async function answers() {
        return Promise.all(
          records.map(async (record) => {
            const [data, resolver] = await F.client.readContract({
              abi: F.UniversalResolver.abi,
              address: F.UniversalResolver.address,
              functionName: "resolve",
              args: [wire, record.call],
            });
            expect(resolver).toBe(F.DNSTLDResolver.address);
            record.expect(data);
            return data;
          }),
        );
      }

      const [proof] = decodeAbiParameters(
        parseAbiParameters("(bytes rrset,bytes sig)[]"),
        dns[`_ens.${name}`] as Hex,
      );
      expect(hexToString(proof.at(-1)!.rrset).toLowerCase()).toContain(
        `a=${owner.toLowerCase()}`,
      );
      const v1Resolver = await F.v1.ENSRegistry.read.resolver([namehash(name)]);
      if (name === "raffy.xyz") {
        expect(v1Resolver).toBe(F.DNSTLDResolver.address);
      } else {
        expect(v1Resolver).not.toBe(zeroAddress);
        expect(v1Resolver).not.toBe(F.DNSTLDResolver.address);
      }
      const settings = [zeroAddress, F.DNSTLDResolver.address, proof] as const;
      expect(F.stranger.account.address).not.toBe(owner);
      expect(await F.RootRegistry.read.getSubregistry([tld])).toBe(zeroAddress);
      const before = await answers();
      await nextBlock();
      await F.registrar.write.claim([wire, ...settings], {
        account: F.stranger.account,
      });
      const address = await F.RootRegistry.read.getSubregistry([tld]);
      expect(address).not.toBe(zeroAddress);
      const child = await connection.viem.getContractAt(
        "PermissionedRegistry",
        address,
      );
      expect(await child.read.findOwner([label])).toBe(owner);
      expect(await answers()).toEqual(before);
      const state = await child.read.getState([idFromLabel(label)]);
      await nextBlock();
      await F.registrar.write.claim([wire, ...settings], {
        account: await F.impersonate(owner),
      });
      expect(await child.read.getState([idFromLabel(label)])).toEqual(state);
      expect(await child.read.findOwner([label])).toBe(owner);
      expect(await F.RootRegistry.read.getSubregistry([tld])).toBe(address);
    });
  }

  for (const name of ["co", "alice.eth"]) {
    it(`refuses ${name}`, async () => {
      const F = await connection.networkHelpers.loadFixture(fixture);
      const wire = dnsEncodeName(name);
      expect(await F.registrar.read.isClaimable([wire])).toBe(false);
      await nextBlock();
      await expect(
        F.registrar.write.claim([
          wire,
          zeroAddress,
          F.DNSTLDResolver.address,
          [],
        ]),
      )
        .toBeRevertedWithCustomError("UnsupportedName")
        .withArgs([wire]);
    });
  }
});
