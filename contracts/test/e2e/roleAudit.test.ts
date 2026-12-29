import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  writeDeploymentNamespace,
  writeDeploymentRecord,
} from "../utils/deploymentArtifacts.js";
import { concat, getAddress, parseAbi, toHex, type Address } from "viem";

import { DEPLOYMENT_ROLES, ROLES } from "../../script/deploy-constants.js";
import {
  retirePreviousV2Roles,
  verifyV2Roles,
  type RoleAuditStage,
} from "../../script/migrate.js";
import { idFromLabel } from "../utils/utils.js";

const TEST_TIMEOUT_MS = 120_000;
const NETWORK = "mainnet";
const NAMESPACE = "mainnet";

// Contracts the audit expects to find, mirroring what the deploy scripts grant.
const AUDITED_DEPLOYMENTS = [
  "RootRegistry",
  "ETHRegistry",
  "ETHRegistrar",
  "BatchRegistrar",
  "ETHRenewerV1",
  "UnlockedMigrationController",
  "LockedMigrationController",
  "TemporaryDNSRegistrar",
  "DNSRegistrarV2",
] as const;

const SUFFIX_LIST_ABI = parseAbi([
  "function owner() view returns (address)",
  "function addPublicSuffixes(bytes[] names)",
]);
const DNS_REGISTRAR_ABI = parseAbi(["function syncTLD(string label)"]);

describe("v2 role audit", () => {
  const { env, setupEnv } = process.TEST_GLOBALS!;
  const workDir = mkdtempSync(join(tmpdir(), "role-audit-"));
  const deploymentsDir = join(workDir, "v2");

  setupEnv({ resetOnEach: true });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  // Writes the deployment records the audit resolves addresses from. Only contracts
  // this devnet actually deployed are written, so the audit sees the real set.
  function writeDeploymentArtifacts(namespace = NAMESPACE) {
    rmSync(deploymentsDir, { recursive: true, force: true });
    writeDeploymentNamespace(
      deploymentsDir,
      namespace,
      AUDITED_DEPLOYMENTS.flatMap((name) => {
        const deployment = env.rocketh.deployments[name];
        return deployment ? [[name, deployment] as const] : [];
      }),
    );
  }

  function audit(overrides: Record<string, unknown> = {}) {
    return verifyV2Roles({
      network: NETWORK,
      rpcUrl: `http://${env.hostPort}`,
      chainId: "1",
      deploymentsDir,
      deploymentNetwork: NAMESPACE,
      deployer: env.namedAccounts.deployer.address,
      owner: env.namedAccounts.owner.address,
      fromBlock: "0",
      ...overrides,
    });
  }

  it(
    "reads role holders live and reports them against the deployment's intent",
    async () => {
      writeDeploymentArtifacts();

      const findings = await audit({ reportOnly: true });

      // The devnet grants its deployer REGISTRAR so fixtures can register `ens.eth`
      // (script/setup.ts). Production grants only REGISTRAR_ADMIN, so the audit
      // should surface this as a privilege the deployment does not intend — which is
      // precisely the class of leftover grant it exists to find.
      const deployerFinding = findings.find(
        (finding) =>
          finding.kind === "unexpected" &&
          finding.holder.contract === "ETHRegistry" &&
          getAddress(finding.holder.account as Address) ===
            getAddress(env.namedAccounts.deployer.address),
      );
      expect(deployerFinding).toBeDefined();
      expect(
        deployerFinding && "extra" in deployerFinding
          ? deployerFinding.extra
          : 0n,
      ).toBe(ROLES.REGISTRY.REGISTRAR);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "catches a stray role grant that no per-address spot check would look for",
    async () => {
      writeDeploymentArtifacts();
      const stranger = getAddress(
        "0x000000000000000000000000000000000000beef",
      ) as Address;

      const before = await audit({ reportOnly: true });
      expect(
        before.some(
          (finding) =>
            finding.kind === "unexpected" &&
            getAddress(finding.holder.account as Address) === stranger,
        ),
      ).toBe(false);

      // Grant a role to an address the deployment knows nothing about.
      await env.v2.ETHRegistry.write.grantRootRoles(
        [ROLES.REGISTRY.REGISTRAR, stranger],
        { account: env.namedAccounts.deployer },
      );

      await expect(audit()).rejects.toThrow(/role audit failed/);

      const after = await audit({ reportOnly: true });
      const finding = after.find(
        (candidate) =>
          candidate.kind === "unexpected" &&
          getAddress(candidate.holder.account as Address) === stranger,
      );
      expect(finding).toBeDefined();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "takes the owner from the deployment when none is given",
    async () => {
      writeDeploymentArtifacts();
      // A real namespace records each contract's constructor arguments, and the
      // ETHRegistrar's first one is the owner.
      const registrar = env.rocketh.deployments.ETHRegistrar!;
      writeDeploymentRecord(deploymentsDir, NAMESPACE, "ETHRegistrar", {
        address: registrar.address,
        abi: registrar.abi,
        argsData: (registrar as { argsData?: string }).argsData,
      });

      // The network default names a different account, so reading it would report
      // the real owner's grants as unexpected and a grant nobody made as missing.
      const findings = await audit({ owner: undefined, reportOnly: true });
      const owner = getAddress(env.namedAccounts.owner.address);
      expect(
        findings.filter(
          (finding) =>
            finding.kind === "missing" ||
            getAddress(finding.holder.account as Address) === owner,
        ),
      ).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "audits the token-scoped grants the deployment makes, not just the root",
    async () => {
      writeDeploymentArtifacts();

      // `register` grants its bitmap at the token's resource, so the `.eth` and
      // `.reverse` grants are invisible to a root-only sweep.
      const findings = await audit({ reportOnly: true });
      for (const scope of ["eth", "reverse"]) {
        expect(
          findings.some(
            (finding) =>
              finding.kind === "missing" && finding.expectation.scope === scope,
          ),
        ).toBe(false);
      }

      // Revoking the .eth grant is now visible. Before the scoped sweep the audit
      // read only resource 0 and reported success over exactly this state.
      const ethResource = await env.v2.RootRegistry.read.getResource([
        idFromLabel("eth"),
      ]);
      await env.v2.RootRegistry.write.revokeRoles(
        [
          ethResource,
          DEPLOYMENT_ROLES.ROOT_NAME_TOKEN,
          env.namedAccounts.deployer.address,
        ],
        { account: env.namedAccounts.deployer },
      );

      const after = await audit({ reportOnly: true });
      const missing = after.find(
        (finding) =>
          finding.kind === "missing" && finding.expectation.scope === "eth",
      );
      expect(missing).toBeDefined();
      expect(missing && "absent" in missing ? missing.absent : 0n).toBe(
        DEPLOYMENT_ROLES.ROOT_NAME_TOKEN,
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "catches a stray grant scoped to a token rather than the root",
    async () => {
      writeDeploymentArtifacts();
      const stranger = getAddress(
        "0x000000000000000000000000000000000000cafe",
      ) as Address;

      const reverseResource = await env.v2.RootRegistry.read.getResource([
        idFromLabel("reverse"),
      ]);
      await env.v2.RootRegistry.write.grantRoles(
        // The deployer holds every admin role on `reverse` until the handover.
        [reverseResource, ROLES.REGISTRY.RENEW, stranger],
        { account: env.namedAccounts.deployer },
      );

      const findings = await audit({ reportOnly: true });
      const finding = findings.find(
        (candidate) =>
          candidate.kind === "unexpected" &&
          getAddress(candidate.holder.account as Address) === stranger,
      );
      expect(finding).toBeDefined();
      expect(finding && "holder" in finding ? finding.holder.scope : "").toBe(
        "reverse",
      );
    },
    TEST_TIMEOUT_MS,
  );

  // Phase 1 defers each of these grants and phase 6 makes it.
  const GO_LIVE_GRANTS = [
    ["ETHRegistrar", DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT],
    ["UnlockedMigrationController", DEPLOYMENT_ROLES.MIGRATION_CONTROLLER_ROOT],
    ["LockedMigrationController", DEPLOYMENT_ROLES.MIGRATION_CONTROLLER_ROOT],
  ] as const;

  for (const [deployment, roles] of GO_LIVE_GRANTS) {
    it(
      `expects the ${deployment} grant only once phase 6 has made it`,
      async () => {
        writeDeploymentArtifacts();
        const account = getAddress(
          env.rocketh.deployments[deployment]!.address,
        );
        const findingsFor = (findings: Awaited<ReturnType<typeof audit>>) =>
          findings.filter((finding) =>
            finding.kind === "unexpected"
              ? getAddress(finding.holder.account as Address) === account
              : getAddress(finding.expectation.account) === account,
          );

        // Before the handoff the contract holds nothing.
        await env.v2.ETHRegistry.write.revokeRootRoles([roles, account], {
          account: env.namedAccounts.deployer,
        });
        expect(
          findingsFor(await audit({ reportOnly: true, stage: "pre-handoff" })),
        ).toEqual([]);

        const [missing] = findingsFor(await audit({ reportOnly: true }));
        expect(missing?.kind).toBe("missing");
        expect(missing && "absent" in missing ? missing.absent : 0n).toBe(
          roles,
        );

        // Holding the grant before the handoff means it opened early.
        await env.v2.ETHRegistry.write.grantRootRoles([roles, account], {
          account: env.namedAccounts.deployer,
        });
        const [early] = findingsFor(
          await audit({ reportOnly: true, stage: "pre-handoff" }),
        );
        expect(early?.kind).toBe("unexpected");
        expect(early && "extra" in early ? early.extra : 0n).toBe(roles);
      },
      TEST_TIMEOUT_MS,
    );
  }

  it(
    "catches admin bits left behind when only the regular roles were revoked",
    async () => {
      writeDeploymentArtifacts();
      const batchRegistrar = env.rocketh.deployments.BatchRegistrar;
      if (!batchRegistrar) return;

      // Grant admin bits the deployment never intends BatchRegistrar to hold. A
      // hasRootRoles(REGISTRAR|RENEW) spot check reads this as disabled.
      await env.v2.ETHRegistry.write.grantRootRoles(
        [ROLES.ADMIN.REGISTRY.REGISTRAR, batchRegistrar.address],
        { account: env.namedAccounts.deployer },
      );

      // Audited as the pre-handoff state, where BatchRegistrar legitimately holds
      // REGISTRAR | RENEW to seed reservations. Only the admin bit is unaccounted
      // for, which is exactly the leftover a per-address spot check cannot see.
      const preHandoff = await audit({
        reportOnly: true,
        stage: "pre-handoff",
      });
      const adminLeftover = preHandoff.find(
        (candidate) =>
          candidate.kind === "unexpected" &&
          getAddress(candidate.holder.account as Address) ===
            getAddress(batchRegistrar.address),
      );
      expect(adminLeftover).toBeDefined();
      expect(
        adminLeftover && "extra" in adminLeftover ? adminLeftover.extra : 0n,
      ).toBe(ROLES.ADMIN.REGISTRY.REGISTRAR);

      // Audited as the final state, phase 6 should have stripped BatchRegistrar
      // entirely, so its seeding roles are reported alongside the admin bit.
      const findings = await audit({ reportOnly: true });
      const finding = findings.find(
        (candidate) =>
          candidate.kind === "unexpected" &&
          getAddress(candidate.holder.account as Address) ===
            getAddress(batchRegistrar.address),
      );
      expect(finding).toBeDefined();
      const extra = finding && "extra" in finding ? finding.extra : 0n;
      expect(extra & ROLES.ADMIN.REGISTRY.REGISTRAR).toBe(
        ROLES.ADMIN.REGISTRY.REGISTRAR,
      );
      expect(extra & DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT).toBe(
        DEPLOYMENT_ROLES.ETH_REGISTRAR_ROOT,
      );
    },
    TEST_TIMEOUT_MS,
  );

  for (const registrarName of [
    "TemporaryDNSRegistrar",
    "DNSRegistrarV2",
  ] as const) {
    it(
      `expects the grants a TLD sync through ${registrarName} makes, whoever sends it`,
      async () => {
        writeDeploymentArtifacts();
        const label = `roleaudit${registrarName.toLowerCase()}`;
        const suffixList = env.rocketh.deployments.SimplePublicSuffixList;
        const dnsRegistrar = env.rocketh.deployments[registrarName];
        if (!suffixList || !dnsRegistrar) return;

        const suffixOwner = await env.client.readContract({
          address: suffixList.address,
          abi: SUFFIX_LIST_ABI,
          functionName: "owner",
        });
        await env.client.impersonateAccount({ address: suffixOwner });
        await env.waitFor(
          env.client.writeContract({
            address: suffixList.address,
            abi: SUFFIX_LIST_ABI,
            functionName: "addPublicSuffixes",
            args: [
              [
                concat([
                  toHex(label.length, { size: 1 }),
                  toHex(label),
                  "0x00",
                ]),
              ],
            ],
            account: suffixOwner,
            chain: env.client.chain,
          }),
        );
        await env.waitFor(
          env.client.writeContract({
            address: dnsRegistrar.address,
            abi: DNS_REGISTRAR_ABI,
            functionName: "syncTLD",
            args: [label],
            account: env.namedAccounts.user,
            chain: env.client.chain,
          }),
        );

        const findings = await audit({ reportOnly: true });
        const rootFindings = findings.filter((finding) =>
          finding.kind === "unexpected"
            ? finding.holder.contract === "RootRegistry"
            : finding.expectation.contract === "RootRegistry",
        );
        expect(rootFindings).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );
  }

  it(
    "expects no TemporaryDNSRegistrar roles after the DNS registrar switch",
    async () => {
      writeDeploymentArtifacts();
      const temporary = env.rocketh.deployments.TemporaryDNSRegistrar;
      const current = env.rocketh.deployments.DNSRegistrarV2;
      if (!temporary || !current) return;
      const accounts = [temporary, current].map(({ address }) =>
        getAddress(address),
      );
      const kinds = async (stage: RoleAuditStage) =>
        (await audit({ reportOnly: true, stage }))
          .map((finding) => ({
            kind: finding.kind,
            account: getAddress(
              finding.kind === "unexpected"
                ? (finding.holder.account as Address)
                : finding.expectation.account,
            ),
          }))
          .filter(({ account }) => accounts.includes(account));

      expect(await kinds("post-registry-handover")).toEqual([]);
      expect(await kinds("post-dns-registrar-switch")).toEqual([
        { kind: "unexpected", account: accounts[0] },
      ]);
      await env.v2.RootRegistry.write.revokeRootRoles(
        [DEPLOYMENT_ROLES.TEMPORARY_DNS_REGISTRAR_ROOT, temporary.address],
        { account: env.namedAccounts.deployer },
      );
      expect(await kinds("post-registry-handover")).toEqual([
        { kind: "missing", account: accounts[0] },
      ]);
      expect(await kinds("post-dns-registrar-switch")).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  describe("retiring a superseded deployment", () => {
    const ARCHIVE = `${NAMESPACE}-20260101-r1`;
    const retired = [
      ["ETHRegistry", "ETHRegistrar"],
      ["ETHRegistry", "BatchRegistrar"],
      ["ETHRegistry", "ETHRenewerV1"],
      ["ETHRegistry", "UnlockedMigrationController"],
      ["ETHRegistry", "LockedMigrationController"],
      ["RootRegistry", "TemporaryDNSRegistrar"],
    ] as const;

    function retire(overrides: Record<string, unknown> = {}) {
      return retirePreviousV2Roles({
        network: NETWORK,
        rpcUrl: `http://${env.hostPort}`,
        chainId: "1",
        deploymentsDir,
        namespaces: [ARCHIVE],
        impersonateAccount: env.namedAccounts.deployer.address,
        ...overrides,
      });
    }

    async function heldRoles(
      registry: "ETHRegistry" | "RootRegistry",
      name: string,
    ) {
      const deployment = env.rocketh.deployments[name];
      return deployment
        ? env.v2[registry].read.roles([0n, deployment.address])
        : 0n;
    }

    it(
      "revokes every root role its contracts hold on its registries",
      async () => {
        writeDeploymentArtifacts(ARCHIVE);
        const before = await Promise.all(
          retired.map(([registry, name]) => heldRoles(registry, name)),
        );
        expect(before.some((roles) => roles !== 0n)).toBe(true);

        await retire();

        for (const [registry, name] of retired) {
          expect(await heldRoles(registry, name)).toBe(0n);
        }
        expect(
          await env.v2.ETHRegistry.read.roles([
            0n,
            env.namedAccounts.deployer.address,
          ]),
        ).not.toBe(0n);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "reports what a signer without the admin roles cannot revoke",
      async () => {
        writeDeploymentArtifacts(ARCHIVE);

        await expect(
          retire({ impersonateAccount: env.namedAccounts.user.address }),
        ).rejects.toThrow(/roles left in place:[\s\S]*cannot revoke its roles/);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses the namespace being deployed to",
      async () => {
        writeDeploymentArtifacts(ARCHIVE);

        await expect(retire({ namespaces: [NAMESPACE] })).rejects.toThrow(
          /namespace being deployed to/,
        );
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "refuses a namespace sharing the active namespace's registries",
      async () => {
        writeDeploymentArtifacts(ARCHIVE);
        writeDeploymentNamespace(deploymentsDir, NAMESPACE, [
          ["ETHRegistry", env.rocketh.deployments.ETHRegistry!] as const,
        ]);

        await expect(retire()).rejects.toThrow(/is the one mainnet uses/);
      },
      TEST_TIMEOUT_MS,
    );
  });
});
