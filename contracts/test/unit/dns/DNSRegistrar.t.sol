// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {V2Fixture} from "~test/fixtures/V2Fixture.sol";

import {SimplePublicSuffixList} from "@ens/contracts/dnsregistrar/SimplePublicSuffixList.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {
    DNSRegistrar,
    IDNSRegistrar,
    DNSSEC,
    RRUtils,
    ENS,
    NameCoder,
    IRegistry,
    IPermissionedRegistry
} from "~src/dns/DNSRegistrar.sol";
import {PermissionedRegistry} from "~src/registry/PermissionedRegistry.sol";
import {UserRegistry, IAddressSet, IRegistryURIRenderer} from "~src/registry/UserRegistry.sol";
import {RegistryRolesLib as Roles} from "~src/registry/libraries/RegistryRolesLib.sol";
import {EACBaseRolesLib} from "~src/access-control/libraries/EACBaseRolesLib.sol";

/// @dev Claim to be the registry of `co`, but implement nothing else.
contract FakeRegistry {
    IRegistry immutable ROOT;

    constructor(IRegistry root) {
        ROOT = root;
    }

    function getParent() external view returns (IRegistry, string memory) {
        return (ROOT, "co");
    }
}


/// @dev Use real registries with a controlled DNSSEC response.
contract DNSRegistrarTest is V2Fixture {
    DNSRegistrar registrar;
    SimplePublicSuffixList suffixes;
    address safe = makeAddr("safe");
    address alice = makeAddr("dnsOwner419");
    address oracle = makeAddr("oracle");
    address resolver = makeAddr("resolver");
    IRegistry none = IRegistry(address(0));
    bytes name = NameCoder.encode("alice.co");
    DNSSEC.RRSetWithSignature[] proof;

    function setUp() external {
        deployV2Fixture();
        vm.warp(100); // The tests use small signature times.
        suffixes = new SimplePublicSuffixList();
        bytes[] memory names = new bytes[](2);
        names[0] = NameCoder.encode("co");
        names[1] = NameCoder.encode("other");
        suffixes.addPublicSuffixes(names);
        rootRegistry.register(
            "co",
            safe,
            none,
            resolver,
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );
        _deploy(IDNSRegistrar(address(0)));
        proof.push();
        _answer(alice, 1);
    }

    function _deploy(IDNSRegistrar previous) internal {
        UserRegistry implementation =
            new UserRegistry(
                labelStore,
                address(contractNamer),
                IAddressSet(address(0)),
                new address[](0),
                IRegistryURIRenderer(address(0))
            );
        registrar = new DNSRegistrar(
            DNSRegistrar.ConstructorArgs({ensRegistryV1: ENS(address(0x101)), fallbackResolver: resolver, rootRegistry: rootRegistry, dnssecOracle: DNSSEC(
                oracle
            ), oracleGatewayProvider: batchGatewayProvider, verifiableFactory: verifiableFactory, contractNamer: contractNamer, suffixes: suffixes, implementation: address(
                implementation
            ), tokenOwner: safe, owner: address(this), previous: previous})
        );
        vm.prank(safe);
        rootRegistry.setApprovalForAll(address(registrar), true);
    }

    function _answer(address account, uint32 time) internal {
        bytes memory data =
            abi.encodePacked(
                "\x04_ens",
                name,
                hex"001000010000003c002d2c",
                "a=",
                vm.toString(account)
            );
        RRUtils.SignedSet[] memory sets = new RRUtils.SignedSet[](1);
        sets[0].name = abi.encodePacked("\x04_ens", name);
        sets[0].typeCovered = RRUtils.DNSTYPE_TXT;
        sets[0].data = data;
        sets[0].inception = time;
        vm.mockCall(oracle, abi.encodeWithSelector(DNSSEC.verifyRRSetNow.selector), abi.encode(sets));
    }

    function test_reserve() external {
        bytes memory callData = abi.encodeCall(ENS.owner, (NameCoder.namehash(name, 0)));
        vm.mockCall(address(0x101), callData, abi.encode(address(0)));
        vm.expectRevert(DNSRegistrar.NoV1Owner.selector);
        registrar.reserve(name);
        assertEq(address(rootRegistry.getSubregistry("co")), address(0));
        vm.mockCall(address(0x101), callData, abi.encode(alice));
        uint256 token = rootRegistry.getTokenId(uint256(keccak256("co")));
        vm.prank(safe);
        rootRegistry.unsafeTransfer(alice, token, "");
        vm.expectRevert(DNSRegistrar.NotSafe.selector);
        registrar.reserve(name);
        vm.prank(alice);
        rootRegistry.unsafeTransfer(safe, token, "");
        vm.prank(alice);
        registrar.reserve(name);
        IPermissionedRegistry child =
            IPermissionedRegistry(address(rootRegistry.getSubregistry("co")));
        uint256 id = uint256(keccak256("alice"));
        assertEq(uint8(child.getStatus(id)), uint8(IPermissionedRegistry.Status.RESERVED));
        assertEq(child.getOwner(id), address(0));
        assertEq(address(child.getSubregistry("alice")), address(0));
        assertEq(child.roleCount(id), 0);
        assertEq(child.getResolver("alice"), resolver);
        assertEq(child.getExpiry(id), type(uint64).max);
        vm.expectRevert(abi.encodeWithSignature("LabelAlreadyReserved(string)", "alice"));
        registrar.reserve(name);
        registrar.claim(name, none, resolver, proof);
        vm.expectRevert(abi.encodeWithSignature("LabelAlreadyRegistered(string)", "alice"));
        registrar.reserve(name);
    }

    function test_attachAndReuse() external {
        assertEq(registrar.owner(), address(this));
        assertEq(registrar.defaultResolver(), resolver);
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        assertEq(address(rootRegistry.getSubregistry("co")), address(child));
        assertEq(child.findOwner("alice"), alice);
        (IPermissionedRegistry again, ) = registrar.claim(name, none, resolver, proof);
        assertEq(address(again), address(child));
    }

    function test_wrongParent() external {
        uint256 id = uint256(keccak256("co"));
        vm.prank(safe);
        rootRegistry.setSubregistry(id, ethRegistry);
        vm.expectRevert(DNSRegistrar.MissingRegistry.selector);
        registrar.claim(name, none, resolver, proof);
        vm.prank(safe);
        rootRegistry.setSubregistry(id, none);
        registrar.claim(name, none, resolver, proof);
    }

    function test_fakeRegistry() external {
        uint256 id = uint256(keccak256("co"));
        IRegistry fake = IRegistry(address(new FakeRegistry(rootRegistry)));
        vm.prank(safe);
        rootRegistry.setSubregistry(id, fake);
        vm.expectRevert(bytes(""));
        registrar.claim(name, none, resolver, proof);
        registrar.syncTLD("co");
        assertEq(address(registrar.registry(id)), address(fake));

        // A different TLD is not affected.
        rootRegistry.grantRootRoles(Roles.ROLE_REGISTRAR, address(registrar));
        registrar.syncTLD("other");
        name = NameCoder.encode("alice.other");
        _answer(alice, 1);
        (IPermissionedRegistry other, ) = registrar.claim(name, none, resolver, proof);
        assertEq(other.findOwner("alice"), alice);
        assertEq(address(rootRegistry.getSubregistry("other")), address(other));

        // The Safe can replace the registry.
        PermissionedRegistry child =
            new PermissionedRegistry(labelStore, address(this), EACBaseRolesLib.ALL_ROLES);
        child.setParent(rootRegistry, "co");
        child.grantRootRoles(other.roles(0, address(registrar)), address(registrar));
        vm.prank(safe);
        rootRegistry.setSubregistry(id, child);
        name = NameCoder.encode("alice.co");
        _answer(alice, 1);
        registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), alice);
        assertEq(address(registrar.registry(id)), address(child));
    }

    function test_suffixBoundary() external {
        bytes[] memory invalid = new bytes[](6);
        invalid[0] = NameCoder.encode("co");
        invalid[1] = NameCoder.encode("a.alice.co");
        invalid[2] = NameCoder.encode("alice.unknown");
        invalid[3] = NameCoder.encode("alice.eth");
        invalid[4] = NameCoder.encode("alice.reverse");
        invalid[5] = NameCoder.encode("public.co");
        bytes[] memory extra = new bytes[](1);
        extra[0] = invalid[5];
        suffixes.addPublicSuffixes(extra);
        for (uint256 i; i < invalid.length; ++i) {
            assertFalse(registrar.isClaimable(invalid[i]));
            vm.expectRevert(
                abi.encodeWithSelector(DNSRegistrar.UnsupportedName.selector, invalid[i])
            );
            registrar.reserve(invalid[i]);
            vm.expectRevert(
                abi.encodeWithSelector(DNSRegistrar.UnsupportedName.selector, invalid[i])
            );
            registrar.claim(invalid[i], none, resolver, proof);
        }
        assertTrue(registrar.isClaimable(name));
        registrar.claim(name, none, resolver, proof);
    }

    function test_ownerTime() external {
        registrar.claim(name, none, resolver, proof);
        _answer(safe, 1);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        _answer(safe, 2);
        registrar.claim(name, none, resolver, proof);
        _answer(safe, 1);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        _answer(safe, 2);
        registrar.claim(name, none, resolver, proof);
    }

    function test_zeroOwner() external {
        _answer(address(0), 1);
        vm.expectRevert(DNSRegistrar.NoOwnerRecordFound.selector);
        registrar.claim(name, none, resolver, proof);
        _answer(alice, 1);
        registrar.claim(name, none, resolver, proof);
    }

    function test_settings() external {
        vm.expectRevert(
            abi.encodeWithSelector(DNSRegistrar.PermissionDenied.selector, address(this), alice)
        );
        registrar.claim(name, none, safe, proof);
        vm.prank(alice);
        (IPermissionedRegistry child, uint256 id) = registrar.claim(name, none, safe, proof);
        (, uint256 again) = registrar.claim(name, none, resolver, proof);
        assertEq(id, again);
        assertEq(child.getResolver("alice"), safe);
    }

    function test_registryRoles() external {
        (IPermissionedRegistry child, uint256 id) = registrar.claim(name, none, resolver, proof);
        uint256 worker = Roles.ROLE_REGISTRAR | Roles.ROLE_REGISTER_RESERVED | Roles.ROLE_UNREGISTER;
        uint256 dao =
            Roles.ROLE_REGISTRAR |
            Roles.ROLE_REGISTER_RESERVED |
            Roles.ROLE_SET_PARENT |
            Roles.ROLE_RENEW |
            Roles.ROLE_SET_URI |
            Roles.ROLE_CAN_NAME;
        dao |= (dao | Roles.ROLE_UNREGISTER) << 128;
        assertEq(child.roles(0, address(this)), dao);
        worker |= dao & (type(uint256).max << 128);
        assertEq(child.roles(0, address(registrar)), worker);
        assertEq(child.roleCount(0), dao + worker);
        assertEq(
            child.roles(id, alice),
            Roles.ROLE_SET_RESOLVER |
            Roles.ROLE_SET_RESOLVER_ADMIN |
            Roles.ROLE_SET_SUBREGISTRY |
            Roles.ROLE_SET_SUBREGISTRY_ADMIN |
            Roles.ROLE_CAN_TRANSFER_ADMIN
        );
    }

    function test_makeRegistryOutsideSafe() external {
        uint256 token = rootRegistry.getTokenId(uint256(keccak256("co")));
        vm.prank(safe);
        rootRegistry.unsafeTransfer(alice, token, "");
        vm.expectRevert(DNSRegistrar.NotSafe.selector);
        registrar.makeRegistry("co");
    }

    function test_oracle() external {
        assertEq(registrar.tldOracle(), address(0));

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        vm.prank(alice);
        registrar.setTLDOracle(oracle);
        registrar.setTLDOracle(oracle);
        vm.expectRevert(DNSRegistrar.MissingRegistry.selector);
        vm.prank(oracle);
        registrar.handoverTLD("co");
        vm.prank(alice);
        IPermissionedRegistry child = registrar.makeRegistry("co");
        vm.expectRevert(DNSRegistrar.RegistryExists.selector);
        vm.prank(alice);
        registrar.makeRegistry("co");
        registrar.setTLDOracle(alice);
        vm.expectRevert(DNSRegistrar.OnlyTLDOracle.selector);
        vm.prank(oracle);
        registrar.handoverTLD("co");
        vm.prank(alice);
        registrar.handoverTLD("co");
        assertEq(
            child.roles(0, address(registrar)),
            Roles.ROLE_REGISTRAR | Roles.ROLE_REGISTER_RESERVED | Roles.ROLE_UNREGISTER
        );
        assertEq(child.roles(0, alice), child.roles(0, address(this)) & (type(uint256).max << 128));
    }

    function test_restoreLink() external {
        uint256 id = uint256(keccak256("co"));
        IPermissionedRegistry child = registrar.makeRegistry("co");
        assertEq(address(registrar.registry(id)), address(child));
        vm.prank(safe);
        rootRegistry.setSubregistry(id, none);
        registrar.syncTLD("co");
        assertEq(address(rootRegistry.getSubregistry("co")), address(child));
        uint256 token = rootRegistry.getTokenId(id);
        vm.prank(safe);
        rootRegistry.unsafeTransfer(alice, token, "");
        registrar.setDefaultResolver(safe);
        registrar.syncTLD("co");
        assertEq(rootRegistry.getResolver("co"), resolver);
    }

    function test_sync() external {
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        rootRegistry.grantRootRoles(Roles.ROLE_REGISTRAR, address(registrar));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        vm.prank(alice);
        registrar.setDefaultResolver(safe);
        registrar.setDefaultResolver(safe);
        string[] memory labels = new string[](2);
        labels[0] = "co";
        labels[1] = "other";
        vm.prank(alice);
        registrar.syncTLDs(labels);
        assertEq(rootRegistry.getResolver("co"), safe);
        assertEq(address(rootRegistry.getSubregistry("co")), address(child));
        assertEq(rootRegistry.findOwner("other"), safe);
    }

    function _chain(address account, uint32[3] memory ages) internal {
        RRUtils.SignedSet[] memory sets = new RRUtils.SignedSet[](3);
        sets[0].typeCovered = RRUtils.DNSTYPE_DS;
        sets[1].typeCovered = RRUtils.DNSTYPE_DNSKEY;
        for (uint256 i; i < 2; ++i) {
            sets[i].name = name;
            sets[i].data = abi.encodePacked(
                name,
                sets[i].typeCovered,
                hex"00010000003c0014",
                account
            );
        }
        sets[2].name = abi.encodePacked("\x04_ens", name);
        sets[2].typeCovered = RRUtils.DNSTYPE_TXT;
        sets[2].data = abi.encodePacked(
            sets[2].name,
            hex"001000010000003c002d2c",
            "a=",
            vm.toString(account)
        );
        for (uint256 i; i < sets.length; ++i) {
            unchecked {
                sets[i].inception = uint32(block.timestamp) - ages[i];
            }
        }
        vm.mockCall(oracle, abi.encodeWithSelector(DNSSEC.verifyRRSetNow.selector), abi.encode(sets));
    }

    function testFuzz_nextOwner(uint256 seed) external {
        vm.warp(1_800_000_000);
        uint32[3] memory ages;
        bool future;
        bool old;
        for (uint256 i; i < ages.length; ++i) {
            ages[i] = uint32(uint256(keccak256(abi.encode(seed, i))));
            if (ages[i] > uint32(type(int32).max))
                future = true;
            if (ages[i] > 7300 days)
                old = true;
        }
        _chain(alice, ages);
        // Model the serial time check of the verifier.
        if (future) {
            vm.mockCallRevert(
                oracle,
                abi.encodeWithSelector(DNSSEC.verifyRRSetNow.selector),
                "future"
            );
        }
        try registrar.claim(name, none, resolver, proof) returns (
            IPermissionedRegistry child,
            uint256
        ) {
            assertFalse(old);
            assertEq(child.findOwner("alice"), alice);
        } catch (bytes memory err) {
            assertTrue(old);
            assertEq(
                err,
                future ? bytes("future") : abi.encodeWithSelector(DNSRegistrar.StaleProof.selector)
            );
        }
        vm.clearMockedCalls();
        vm.warp(1_800_000_000 + 365 days);
        _chain(safe, [uint32(60), 60, 60]);
        (IPermissionedRegistry next, ) = registrar.claim(name, none, resolver, proof);
        assertEq(next.findOwner("alice"), safe);
    }

    function test_emptyProof() external {
        proof.pop();
        vm.expectRevert(DNSRegistrar.NoOwnerRecordFound.selector);
        registrar.claim(name, none, resolver, proof);
    }

    function test_getParentReverts() external {
        vm.prank(safe);
        rootRegistry.setSubregistry(uint256(keccak256("co")), ethRegistry);
        vm.mockCallRevert(address(ethRegistry), abi.encodeCall(IRegistry.getParent, ()), "error");
        vm.expectRevert(DNSRegistrar.MissingRegistry.selector);
        registrar.claim(name, none, resolver, proof);
    }

    function _history(uint32 time) internal {
        IDNSRegistrar previous = IDNSRegistrar(address(0x1234));
        bytes32 node = NameCoder.namehash(name, 0);
        vm.mockCall(address(previous), abi.encodeCall(previous.inceptions, (node)), abi.encode(time));
        vm.mockCall(
            address(previous),
            abi.encodeWithSelector(previous.getInception.selector),
            abi.encode(uint32(0), bytes28(0))
        );
        _deploy(previous);
        assertEq(registrar.inceptions(node), time);
    }

    function test_previousInception() external {
        vm.warp(1_800_000_000);
        _history(1);
        _answer(alice, 1_799_999_999);
        registrar.claim(name, none, resolver, proof);
        assertEq(registrar.inceptions(NameCoder.namehash(name, 0)), 1_799_999_999);
    }

    function test_previousTie() external {
        vm.warp(1_800_000_000);
        uint32 time = 1_799_999_999;
        _history(time);
        _answer(alice, time - 1);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        _answer(alice, time);
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), alice);
        _answer(safe, time);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        vm.prank(address(registrar));
        child.unregister(uint256(keccak256("alice")));
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        _answer(alice, time);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
    }

    function test_previousTieWithOwner() external {
        registrar.claim(name, none, resolver, proof);
        _deploy(registrar);
        _answer(safe, 1);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
    }

    function test_ageLimit() external {
        _limits(0);
    }

    function test_ageLimitWithHistory() external {
        uint32 last = 1_800_000_000 - 7300 days - 1;
        _history(last);
        _limits(last);
    }

    function _limits(uint32 last) internal {
        vm.warp(1_800_000_000);
        for (uint256 i; i < 3; ++i) {
            _boundary(i, 7300 days, last);
            _boundary(i, 7300 days + 1, last);
            _boundary(i, uint32(type(int32).max), last);
        }
    }

    function _boundary(uint256 index, uint32 age, uint32 last) internal {
        uint256 snap = vm.snapshotState();
        uint32[3] memory ages;
        ages[index] = age;
        _chain(alice, ages);
        if (age == 7300 days) {
            (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
            assertEq(child.findOwner("alice"), alice);
        } else {
            vm.expectRevert(DNSRegistrar.StaleProof.selector);
            registrar.claim(name, none, resolver, proof);
            assertEq(registrar.inceptions(NameCoder.namehash(name, 0)), last);
            _chain(safe, [uint32(60), 60, 60]);
            (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
            assertEq(child.findOwner("alice"), safe);
        }
        assertTrue(vm.revertToState(snap));
    }

    function test_ageLimitLater() external {
        vm.warp(1_800_000_000);
        _chain(alice, [uint32(7300 days), 7300 days, 7300 days]);
        registrar.claim(name, none, resolver, proof);
        vm.warp(1_800_000_000 + 40 * 365 days);
        _chain(safe, [uint32(60), 60, 60]);
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), safe);
    }

    function test_zeroInception() external {
        vm.warp(1_800_000_000);
        _answer(alice, 0);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        _answer(safe, uint32(block.timestamp));
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), safe);
    }

    function test_wrappedAge() external {
        vm.warp(2 ** 32 + 60);
        _answer(alice, type(uint32).max - 7300 days + 60);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        _answer(alice, type(uint32).max - 7300 days + 61);
        registrar.claim(name, none, resolver, proof);
        _answer(safe, 0);
        registrar.claim(name, none, resolver, proof);
    }

    function _records(uint32 parentTime, uint8 value, uint32 ownerTime, address account) internal {
        RRUtils.SignedSet[] memory sets = new RRUtils.SignedSet[](2);
        sets[0].name = NameCoder.encode("co");
        sets[0].typeCovered = RRUtils.DNSTYPE_DNSKEY;
        sets[0].inception = parentTime;
        sets[0].data = abi.encodePacked(sets[0].name, hex"003000010000003c000201", value);
        sets[1].name = abi.encodePacked("\x04_ens", name);
        sets[1].typeCovered = RRUtils.DNSTYPE_TXT;
        sets[1].inception = ownerTime;
        sets[1].data = abi.encodePacked(
            sets[1].name,
            hex"001000010000003c002d2c",
            "a=",
            vm.toString(account)
        );
        vm.mockCall(oracle, abi.encodeWithSelector(DNSSEC.verifyRRSetNow.selector), abi.encode(sets));
    }

    function test_staleParent() external {
        _records(2, 1, 2, alice);
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        _records(1, 2, 3, safe);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        bytes32 node = NameCoder.namehash(name, 0);
        assertEq(registrar.inceptions(node), 2);
        assertEq(child.findOwner("alice"), alice);
        _records(1, 1, 3, safe);
        registrar.claim(name, none, resolver, proof);
        assertEq(registrar.inceptions(node), 3);
        assertEq(child.findOwner("alice"), safe);
    }

    function test_sameTimeParent() external {
        bytes memory zone = NameCoder.encode("co");
        _records(2, 1, 2, alice);
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        (, bytes28 digest) = registrar.getInception(zone, RRUtils.DNSTYPE_DNSKEY);

        // A different set with the same time is accepted, and the first one stays in storage.
        _records(2, 2, 3, safe);
        registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), safe);
        (uint32 last, bytes28 stored) = registrar.getInception(zone, RRUtils.DNSTYPE_DNSKEY);
        assertEq(last, 2);
        assertEq(bytes32(stored), bytes32(digest));

        _records(1, 2, 4, alice);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
    }

    function test_previousParent() external {
        vm.warp(1_800_000_000);
        uint32 time = 1_799_999_000;
        bytes memory zone = NameCoder.encode("co");
        _records(time, 1, time, alice);
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        DNSRegistrar previous = registrar;
        _deploy(previous);
        child.grantRootRoles(
            Roles.ROLE_REGISTRAR | Roles.ROLE_REGISTER_RESERVED | Roles.ROLE_UNREGISTER,
            address(registrar)
        );
        (uint32 last, bytes28 digest) = previous.getInception(zone, RRUtils.DNSTYPE_DNSKEY);
        assertEq(last, time);
        assertNotEq(bytes32(digest), bytes32(0));
        (uint32 copied, bytes28 copiedDigest) =
            registrar.getInception(zone, RRUtils.DNSTYPE_DNSKEY);
        assertEq(copied, last);
        assertEq(bytes32(copiedDigest), bytes32(digest));

        _records(time - 1, 2, time + 1, safe);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), alice);

        uint256 snap = vm.snapshotState();
        _records(time - 1, 1, time + 1, safe);
        registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), safe);
        assertTrue(vm.revertToState(snap));

        _records(time + 1, 2, time + 1, safe);
        registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), safe);
        (last, ) = registrar.getInception(zone, RRUtils.DNSTYPE_DNSKEY);
        assertEq(last, time + 1);
        (last, ) = previous.getInception(zone, RRUtils.DNSTYPE_DNSKEY);
        assertEq(last, time);
    }

    function _rejectLeaf(bytes memory wire, uint16 kind, bytes memory data) internal {
        RRUtils.SignedSet[] memory sets = new RRUtils.SignedSet[](1);
        sets[0].name = wire;
        sets[0].typeCovered = kind;
        sets[0].inception = 2;
        sets[0].data = abi.encodePacked(wire, kind, hex"00010000003c", uint16(data.length), data);
        vm.mockCall(oracle, abi.encodeWithSelector(DNSSEC.verifyRRSetNow.selector), abi.encode(sets));
        vm.expectRevert(DNSRegistrar.NoOwnerRecordFound.selector);
        registrar.claim(name, none, resolver, proof);
        assertEq(registrar.inceptions(NameCoder.namehash(name, 0)), 0);
        assertEq(address(rootRegistry.getSubregistry("co")), address(0));
    }

    function test_ownerRecord() external {
        bytes memory wire = abi.encodePacked("\x04_ens", name);
        _rejectLeaf(wire, RRUtils.DNSTYPE_TXT, hex"04623d6f6b");
        _rejectLeaf(wire, 1, hex"c0000201");
        _rejectLeaf(
            NameCoder.encode("_ens.bob.co"),
            RRUtils.DNSTYPE_TXT,
            abi.encodePacked(hex"2c", "a=", vm.toString(alice))
        );
        _answer(alice, 1);
        registrar.claim(name, none, resolver, proof);
    }

    function test_listedSuffix() external {
        bytes[] memory extra = new bytes[](1);
        extra[0] = NameCoder.encode("team.eth");
        suffixes.addPublicSuffixes(extra);
        assertTrue(registrar.isClaimable(NameCoder.encode("alice.team.eth")));
        assertFalse(registrar.isClaimable(extra[0]));
        // A TLD call encodes its argument as one label.
        _unlisted("team.eth");
        _unlisted("eth");
        extra[0] = NameCoder.encode("reverse");
        suffixes.addPublicSuffixes(extra);
        assertTrue(registrar.isClaimable(NameCoder.encode("alice.reverse")));
        rootRegistry.grantRootRoles(Roles.ROLE_REGISTRAR, address(registrar));
        registrar.syncTLD("reverse");
        assertEq(rootRegistry.findOwner("reverse"), safe);
        IPermissionedRegistry child = registrar.makeRegistry("reverse");
        assertEq(address(rootRegistry.getSubregistry("reverse")), address(child));
    }

    function _unlisted(string memory label) internal {
        bytes memory err = abi.encodeWithSelector(DNSRegistrar.TLDNotPublic.selector, label);
        vm.expectRevert(err);
        registrar.makeRegistry(label);
        vm.expectRevert(err);
        registrar.syncTLD(label);
    }

    function test_disableOracle() external {
        registrar.setTLDOracle(address(registrar));
        assertEq(registrar.tldOracle(), address(registrar));
        registrar.setTLDOracle(address(this));
        assertEq(registrar.tldOracle(), address(this));
        registrar.setTLDOracle(oracle);
        IPermissionedRegistry first = registrar.makeRegistry("co");
        vm.prank(oracle);
        registrar.handoverTLD("co");
        uint256 rights = first.roles(0, oracle);
        assertNotEq(rights, 0);
        rootRegistry.grantRootRoles(Roles.ROLE_REGISTRAR, address(registrar));
        registrar.syncTLD("other");
        IPermissionedRegistry second = registrar.makeRegistry("other");
        registrar.setTLDOracle(address(0));
        assertEq(registrar.tldOracle(), address(0));
        vm.expectRevert(DNSRegistrar.OnlyTLDOracle.selector);
        vm.prank(oracle);
        registrar.handoverTLD("other");
        assertEq(first.roles(0, oracle), rights);
        assertEq(second.roles(0, oracle), 0);
        registrar.setTLDOracle(oracle);
        vm.prank(oracle);
        registrar.handoverTLD("other");
        assertEq(second.roles(0, oracle), rights);
        assertEq(first.roles(0, oracle), rights);
    }

    function _replaceRegistry() internal returns (PermissionedRegistry child) {
        IPermissionedRegistry original = registrar.makeRegistry("co");
        child = new PermissionedRegistry(labelStore, address(this), EACBaseRolesLib.ALL_ROLES);
        assertNotEq(address(child), address(original));
        child.setParent(rootRegistry, "co");
        child.grantRootRoles(original.roles(0, address(registrar)), address(registrar));
        vm.prank(safe);
        rootRegistry.setSubregistry(uint256(keccak256("co")), child);
    }

    function _restoreRegistry(PermissionedRegistry child) internal {
        uint256 id = uint256(keccak256("co"));
        vm.prank(safe);
        rootRegistry.setSubregistry(id, none);
        registrar.syncTLD("co");
        assertEq(address(rootRegistry.getSubregistry("co")), address(child));
        assertEq(address(registrar.registry(id)), address(child));
    }

    function test_restoreImport() external {
        PermissionedRegistry child = _replaceRegistry();
        registrar.claim(name, none, resolver, proof);
        _restoreRegistry(child);
        assertEq(child.findOwner("alice"), alice);
    }

    function test_restoreReservation() external {
        PermissionedRegistry child = _replaceRegistry();
        bytes memory callData = abi.encodeCall(ENS.owner, (NameCoder.namehash(name, 0)));
        vm.mockCall(address(0x101), callData, abi.encode(alice));
        registrar.reserve(name);
        _restoreRegistry(child);
        uint256 id = uint256(keccak256("alice"));
        assertEq(uint8(child.getStatus(id)), uint8(IPermissionedRegistry.Status.RESERVED));
        assertEq(child.getOwner(id), address(0));
    }

    function _moveTLD(address holder) internal {
        uint256 token = rootRegistry.getTokenId(uint256(keccak256("co")));
        vm.prank(safe);
        rootRegistry.unsafeTransfer(holder, token, "");
    }

    function _disable(address holder) internal {
        vm.prank(holder);
        registrar.disable(name);
    }

    function test_disableName() external {
        address holder = makeAddr("holder");
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        _moveTLD(holder);
        vm.warp(200);
        _disable(holder);
        uint256 id = uint256(keccak256("alice"));
        assertEq(uint8(child.getStatus(id)), uint8(IPermissionedRegistry.Status.RESERVED));
        assertEq(child.getOwner(id), address(0));
        assertEq(address(child.getSubregistry("alice")), address(0));
        assertEq(child.getResolver("alice"), address(registrar));
        assertEq(child.getExpiry(id), type(uint64).max);
        assertEq(child.roles(id, alice), 0);
        assertEq(registrar.inceptions(NameCoder.namehash(name, 0)), 201);

        // Only a proof that is signed later restores the name.
        for (uint32 time = 199; time < 202; ++time) {
            _answer(alice, time);
            vm.expectRevert(DNSRegistrar.StaleProof.selector);
            registrar.claim(name, none, resolver, proof);
        }
        vm.warp(202);
        _answer(alice, 202);
        registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), alice);
        assertEq(child.getResolver("alice"), resolver);

        // A name without an entry can also be disabled, and again.
        name = NameCoder.encode("bob.co");
        for (uint256 i; i < 2; ++i) {
            _disable(holder);
            assertEq(child.getResolver("bob"), address(registrar));
            assertEq(child.findOwner("bob"), address(0));
        }
    }

    function test_disableNameSender() external {
        address holder = makeAddr("holder");
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);

        // Nobody can disable a name while the Safe holds the TLD.
        address[3] memory senders = [safe, alice, address(this)];
        for (uint256 i; i < senders.length; ++i) {
            vm.expectRevert(
                abi.encodeWithSelector(DNSRegistrar.PermissionDenied.selector, senders[i], safe)
            );
            _disable(senders[i]);
        }
        _moveTLD(holder);
        for (uint256 i; i < senders.length; ++i) {
            vm.expectRevert(
                abi.encodeWithSelector(DNSRegistrar.PermissionDenied.selector, senders[i], holder)
            );
            _disable(senders[i]);
        }
        assertEq(child.findOwner("alice"), alice);

        // The holder of one TLD has no rights in a different TLD.
        rootRegistry.grantRootRoles(Roles.ROLE_REGISTRAR, address(registrar));
        registrar.syncTLD("other");
        name = NameCoder.encode("alice.other");
        vm.expectRevert(abi.encodeWithSelector(DNSRegistrar.PermissionDenied.selector, holder, safe));
        _disable(holder);

        name = NameCoder.encode("co");
        vm.expectRevert(abi.encodeWithSelector(DNSRegistrar.UnsupportedName.selector, name));
        _disable(holder);
    }

    function test_disableNameNextRegistrar() external {
        address holder = makeAddr("holder");
        (IPermissionedRegistry child, ) = registrar.claim(name, none, resolver, proof);
        _moveTLD(holder);
        vm.warp(200);
        _disable(holder);

        // The next registrar accepts an equal time for a name without an owner.
        _deploy(registrar);
        child.grantRootRoles(
            Roles.ROLE_REGISTRAR | Roles.ROLE_REGISTER_RESERVED | Roles.ROLE_UNREGISTER,
            address(registrar)
        );
        _answer(alice, 200);
        vm.expectRevert(DNSRegistrar.StaleProof.selector);
        registrar.claim(name, none, resolver, proof);
        vm.warp(201);
        _answer(alice, 201);
        registrar.claim(name, none, resolver, proof);
        assertEq(child.findOwner("alice"), alice);
    }
}
