// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {V2Fixture} from "~test/fixtures/V2Fixture.sol";

import {SimplePublicSuffixList} from "@ens/contracts/dnsregistrar/SimplePublicSuffixList.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {
    DNSRegistrar,
    DNSSEC,
    RRUtils,
    ENS,
    NameCoder,
    IRegistry,
    IPermissionedRegistry
} from "~src/dns/DNSRegistrar.sol";
import {UserRegistry, IAddressSet, IRegistryURIRenderer} from "~src/registry/UserRegistry.sol";
import {RegistryRolesLib as Roles} from "~src/registry/libraries/RegistryRolesLib.sol";
import {EACBaseRolesLib} from "~src/access-control/libraries/EACBaseRolesLib.sol";

/// @dev Use real registries with a controlled DNSSEC response.
contract DNSRegistrarTest is V2Fixture {
    DNSRegistrar registrar;
    SimplePublicSuffixList suffixes;
    address safe = makeAddr("safe");
    address alice = makeAddr("alice");
    address oracle = makeAddr("oracle");
    address resolver = makeAddr("resolver");
    IRegistry none = IRegistry(address(0));
    bytes name = NameCoder.encode("alice.co");
    DNSSEC.RRSetWithSignature[] proof;

    function setUp() external {
        deployV2Fixture();
        suffixes = new SimplePublicSuffixList();
        bytes[] memory names = new bytes[](2);
        names[0] = NameCoder.encode("co");
        names[1] = NameCoder.encode("other");
        suffixes.addPublicSuffixes(names);
        UserRegistry implementation =
            new UserRegistry(
                labelStore,
                address(contractNamer),
                IAddressSet(address(0)),
                new address[](0),
                IRegistryURIRenderer(address(0))
            );
        registrar = new DNSRegistrar(
            DNSRegistrar.ConstructorArgs({ensRegistryV1: ENS(address(0)), fallbackResolver: resolver, rootRegistry: rootRegistry, dnssecOracle: DNSSEC(
                oracle
            ), oracleGatewayProvider: batchGatewayProvider, verifiableFactory: verifiableFactory, contractNamer: contractNamer, suffixes: suffixes, implementation: address(
                implementation
            ), tokenOwner: safe, owner: address(this)})
        );
        rootRegistry.register(
            "co",
            safe,
            none,
            resolver,
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );
        vm.prank(safe);
        rootRegistry.setApprovalForAll(address(registrar), true);
        proof.push();
        _answer(alice, 1);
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
        vm.mockCall(
            oracle,
            abi.encodeWithSignature("verifyRRSet((bytes,bytes)[])"),
            abi.encode(data, time)
        );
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
            registrar.claim(invalid[i], none, resolver, proof);
        }
        assertTrue(registrar.isClaimable(name));
        registrar.claim(name, none, resolver, proof);
    }
}
