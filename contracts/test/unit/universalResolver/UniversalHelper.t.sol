// SPDX-License-Identifier: MIT
pragma solidity >=0.8.13;

import {NameCoder} from "@ens/contracts/utils/NameCoder.sol";
import {BytesUtils} from "@ens/contracts/utils/BytesUtils.sol";
import {VerifiableFactory} from "@ensdomains/verifiable-factory/VerifiableFactory.sol";

import {
    IEACGrantInitializable,
    Grant
} from "~src/access-control/interfaces/IEACGrantInitializable.sol";
import {EACBaseRolesLib} from "~src/access-control/libraries/EACBaseRolesLib.sol";
import {RegistryRolesLib} from "~src/registry/libraries/RegistryRolesLib.sol";
import {WrapperRegistryLib} from "~src/registry/libraries/WrapperRegistryLib.sol";
import {IRegistry} from "~src/registry/interfaces/IRegistry.sol";
import {IWrapperRegistry} from "~src/registry/interfaces/IWrapperRegistry.sol";
import {IPermissionedRegistry} from "~src/registry/interfaces/IPermissionedRegistry.sol";
import {PermissionedRegistry} from "~src/registry/PermissionedRegistry.sol";
import {UserRegistry} from "~src/registry/UserRegistry.sol";
import {LibLabel} from "~src/utils/LibLabel.sol";
import {UniversalHelper} from "~src/universalResolver/UniversalHelper.sol";
import {MigrationControllerFixture} from "~test/fixtures/MigrationControllerFixture.sol";

contract UniversalHelperTest is MigrationControllerFixture {
    address userRegistryImpl;
    address wrapperRegistryImplV1;
    address wrapperRegistryImplV2;
    MockWrapperRegistry lockedMigrationController;
    UniversalHelper universalHelper;

    function setUp() external {
        deployMigrationControllerFixture();

        userRegistryImpl = address(
            new UserRegistry(
                labelStore,
                address(contractNamer),
                registryUpgradeSet,
                new address[](0),
                boxedRenderer
            )
        );

        lockedMigrationController = new MockWrapperRegistry(
            verifiableFactory,
            NameCoder.encode("eth")
        );

        wrapperRegistryImplV1 = address(new MockWrapperRegistry(verifiableFactory, ""));
        wrapperRegistryImplV2 = address(new MockWrapperRegistry(verifiableFactory, ""));

        trustedRegistrySet.approve(userRegistryImpl, true);

        // note: WrapReg verification does not use TrustedSet
        //trustedRegistrySet.approve(wrapperRegistryImplV1, true);
        //trustedRegistrySet.approve(wrapperRegistryImplV2, true);

        universalHelper = new UniversalHelper(
            rootRegistry,
            verifiableFactory,
            trustedRegistrySet,
            address(lockedMigrationController),
            contractNamer
        );
    }

    ////////////////////////////////////////////////////////////////////////
    // Tests covered by LibResolution.t.sol
    ////////////////////////////////////////////////////////////////////////

    function test_findExactOwner() external {
        assertEq(universalHelper.findExactOwner(NameCoder.encode("")), address(0));
        assertEq(universalHelper.findExactOwner(NameCoder.encode("eth")), address(this));
        ethRegistry.register(
            "test",
            address(1),
            IRegistry(address(0)),
            address(0),
            0,
            type(uint64).max
        );
        assertEq(universalHelper.findExactOwner(NameCoder.encode("test.eth")), address(1));
        assertEq(universalHelper.findExactOwner(NameCoder.encode("sub.test.eth")), address(0));
    }

    function test_findNearestOwner() external view {
        _findNearestOwner("");
        _findNearestOwner("eth");
        _findNearestOwner("test.eth");
        _findNearestOwner("sub.test.eth");
    }

    function _findNearestOwner(string memory ens) internal view {
        bytes memory name = NameCoder.encode(ens);
        (address owner, uint256 offset) = universalHelper.findNearestOwner(name);
        assertEq(
            owner,
            universalHelper.findExactOwner(BytesUtils.substring(name, offset, name.length - offset))
        );
    }

    function test_findCanonicalName() external view {
        assertEq(universalHelper.findCanonicalName(rootRegistry), NameCoder.encode(""));
        assertEq(universalHelper.findCanonicalName(ethRegistry), NameCoder.encode("eth"));
    }

    function test_findCanonicalRegistry() external view {
        assertEq(
            address(universalHelper.findCanonicalRegistry(NameCoder.encode(""))),
            address(rootRegistry)
        );
        assertEq(
            address(universalHelper.findCanonicalRegistry(NameCoder.encode("eth"))),
            address(ethRegistry)
        );
    }

    function test_findNearestRegistry() external view {
        _findNearestRegistry("");
        _findNearestRegistry("eth");
        _findNearestRegistry("test.eth");
        _findNearestRegistry("sub.test.eth");
    }

    function _findNearestRegistry(string memory ens) internal view {
        bytes memory name = NameCoder.encode(ens);
        (IRegistry registry, uint256 offset) = universalHelper.findNearestRegistry(name);
        assertEq(
            address(registry),
            address(
                universalHelper.findExactRegistry(
                    BytesUtils.substring(name, offset, name.length - offset)
                )
            )
        );
    }

    function test_findExactRegistry() external view {
        assertEq(
            address(universalHelper.findExactRegistry(NameCoder.encode(""))),
            address(rootRegistry)
        );
        assertEq(
            address(universalHelper.findExactRegistry(NameCoder.encode("eth"))),
            address(ethRegistry)
        );
    }

    function test_findParentRegistry() external view {
        assertEq(address(universalHelper.findParentRegistry(NameCoder.encode(""))), address(0));
        assertEq(
            address(universalHelper.findParentRegistry(NameCoder.encode("eth"))),
            address(rootRegistry)
        );
    }

    function test_findRegistries() external view {
        IRegistry[] memory v = universalHelper.findRegistries(NameCoder.encode("eth"));
        assertEq(address(v[0]), address(ethRegistry));
        assertEq(address(v[1]), address(rootRegistry));
    }

    ////////////////////////////////////////////////////////////////////////
    // Additional tests covered by LockedMigrationController.t.sol
    ////////////////////////////////////////////////////////////////////////

    function test_findWrapperRegistry_root() external view {
        assertEq(address(universalHelper.findWrapperRegistry(NameCoder.encode(""))), address(0));
    }

    function test_findWrapperRegistry_eth() external view {
        assertEq(address(universalHelper.findWrapperRegistry(NameCoder.encode("eth"))), address(0));
    }

    function test_findWrapperRegistry_notEth() external view {
        assertEq(address(universalHelper.findWrapperRegistry(NameCoder.encode("com"))), address(0));
    }

    function test_findWrapperRegistry_ethDescendant() external view {
        bytes memory name = NameCoder.encode("a.b.c.test.eth");
        (address addr, ) =
            WrapperRegistryLib.computeAddress(
                verifiableFactory,
                address(lockedMigrationController),
                name,
                0
            );
        assertEq(address(universalHelper.findWrapperRegistry(name)), addr);
    }

    ////////////////////////////////////////////////////////////////////////
    // isTrustedRegistry()
    ////////////////////////////////////////////////////////////////////////

    function test_isTrustedRegistry_static() external view {
        assertTrue(universalHelper.isTrustedRegistry(rootRegistry), "root");
        assertTrue(universalHelper.isTrustedRegistry(ethRegistry), "eth");
    }

    function test_isTrustedRegistry_perm_adhocAndProxy() external {
        PermissionedRegistry permAdhoc =
            new PermissionedRegistry(labelStore, address(this), EACBaseRolesLib.ALL_ROLES);
        assertFalse(universalHelper.isTrustedRegistry(permAdhoc), "adhoc");
        assertFalse(
            universalHelper.isTrustedRegistry(
                IRegistry(verifiableFactory.deployProxy(address(permAdhoc), 0, ""))
            ),
            "proxy"
        );
    }

    function test_isTrustedRegistry_user_adhocAndProxy() external {
        UserRegistry userAdhoc =
            new UserRegistry(
                labelStore,
                address(contractNamer),
                registryUpgradeSet,
                new address[](0),
                boxedRenderer
            );
        assertFalse(universalHelper.isTrustedRegistry(userAdhoc), "adhoc");
        assertFalse(
            universalHelper.isTrustedRegistry(
                UserRegistry(verifiableFactory.deployProxy(address(userAdhoc), 0, ""))
            ),
            "uninit"
        );
        assertFalse(
            universalHelper.isTrustedRegistry(
                UserRegistry(
                    verifiableFactory.deployProxy(
                        address(userAdhoc),
                        1,
                        abi.encodeCall(UserRegistry.initialize, (_oneGrant(address(this))))
                    )
                )
            ),
            "proxy"
        );
    }

    function test_isTrustedRegistry_user_proxy() external {
        assertTrue(universalHelper.isTrustedRegistry(_deployUserRegistry(0)));
        assertTrue(universalHelper.isTrustedRegistry(_deployUserRegistry(1)));
    }

    function test_isTrustedRegistry_wrap_impl() external view {
        assertFalse(
            universalHelper.isTrustedRegistry(IRegistry(address(wrapperRegistryImplV1))),
            "v1"
        );
        assertFalse(
            universalHelper.isTrustedRegistry(IRegistry(address(wrapperRegistryImplV2))),
            "v2"
        );
    }

    function test_isTrustedRegistry_wrap_adhoc() external {
        assertFalse(
            universalHelper.isTrustedRegistry(
                IRegistry(verifiableFactory.deployProxy(wrapperRegistryImplV1, 0, ""))
            ),
            "v1"
        );
        assertFalse(
            universalHelper.isTrustedRegistry(
                IRegistry(verifiableFactory.deployProxy(wrapperRegistryImplV2, 1, ""))
            ),
            "v2"
        );
    }

    function test_isTrustedRegistry_wrap_invalidName() external {
        address impl = address(new MockWrapperRegistry(verifiableFactory, hex"ff"));
        assertFalse(
            universalHelper.isTrustedRegistry(IRegistry(verifiableFactory.deployProxy(impl, 0, "")))
        );
    }

    function test_isTrustedRegistry_wrap_missingGetWrappedName() external {
        assertFalse(
            universalHelper.isTrustedRegistry(IRegistry(address(new SupportsWrapperRegistry())))
        );
    }

    function test_isTrustedRegistry_wrap_v1() external {
        MockWrapperRegistry reg2 = lockedMigrationController.deploy(wrapperRegistryImplV1, "2");
        MockWrapperRegistry reg3 = reg2.deploy(wrapperRegistryImplV1, "3");
        MockWrapperRegistry reg4 = reg3.deploy(wrapperRegistryImplV1, "4");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg2))), "2");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg3))), "3");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg4))), "4");
    }

    function test_isTrustedRegistry_wrap_v2() external {
        MockWrapperRegistry reg2 = lockedMigrationController.deploy(wrapperRegistryImplV2, "2");
        MockWrapperRegistry reg3 = reg2.deploy(wrapperRegistryImplV2, "3");
        MockWrapperRegistry reg4 = reg3.deploy(wrapperRegistryImplV2, "4");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg2))), "2");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg3))), "3");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg4))), "4");
    }

    function test_isTrustedRegistry_wrap_mixed() external {
        MockWrapperRegistry reg2 = lockedMigrationController.deploy(wrapperRegistryImplV1, "2");
        MockWrapperRegistry reg3 = reg2.deploy(wrapperRegistryImplV2, "3");
        MockWrapperRegistry reg4 = reg3.deploy(wrapperRegistryImplV1, "4");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg2))), "2");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg3))), "3");
        assertTrue(universalHelper.isTrustedRegistry(IRegistry(address(reg4))), "4");
    }

    ////////////////////////////////////////////////////////////////////////
    // findTrustedRegistry()
    ////////////////////////////////////////////////////////////////////////

    function test_findTrustedRegistry_dne() external view {
        assertEq(address(universalHelper.findTrustedRegistry(NameCoder.encode("__dne"))), address(0));
    }

    function test_findTrustedRegistry_root() external view {
        assertEq(
            address(universalHelper.findTrustedRegistry(NameCoder.encode(""))),
            address(rootRegistry)
        );
    }

    function test_findTrustedRegistry_eth() external view {
        assertEq(
            address(universalHelper.findTrustedRegistry(NameCoder.encode("eth"))),
            address(ethRegistry)
        );
    }

    function test_findTrustedRegistry_eth2LD() external {
        string memory label = "test"; // arbitrary
        ethRegistry.register(
            label,
            address(this),
            IRegistry(address(0)),
            address(0),
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );
        bytes memory parentName = NameCoder.ethName(label);

        assertEq(address(universalHelper.findTrustedRegistry(parentName)), address(0), "unset");

        IRegistry valid = _deployUserRegistry(0);
        ethRegistry.setSubregistry(LibLabel.id(label), valid);
        assertEq(address(universalHelper.findTrustedRegistry(parentName)), address(valid), "valid");

        ethRegistry.setSubregistry(LibLabel.id(label), IRegistry(address(1)));
        assertEq(address(universalHelper.findTrustedRegistry(parentName)), address(0), "invalid");

        IRegistry adhoc =
            new PermissionedRegistry(labelStore, address(this), EACBaseRolesLib.ALL_ROLES);
        ethRegistry.setSubregistry(LibLabel.id(label), adhoc);
        assertEq(address(universalHelper.findTrustedRegistry(parentName)), address(0), "adhoc");
    }

    ////////////////////////////////////////////////////////////////////////
    // isEmancipatedRegistry()
    ////////////////////////////////////////////////////////////////////////

    function test_isEmancipated_root() external {
        assertTrue(universalHelper.isEmancipatedRegistry(rootRegistry));
    }

    function test_isEmancipated_eth() external {
        assertTrue(universalHelper.isEmancipatedRegistry(ethRegistry));
    }

    function test_isEmancipatedRegistry_perm() external {
        PermissionedRegistry r = new PermissionedRegistry(labelStore, address(this), 0);
        assertTrue(r.isEmancipated(), "self");
        assertFalse(universalHelper.isEmancipatedRegistry(r), "helper");
    }

    function test_isEmancipatedRegistry_user() external {
        UserRegistry r = _deployUserRegistry(0);
        assertFalse(r.isEmancipated(), "self:before");
        assertFalse(universalHelper.isEmancipatedRegistry(r), "helper:before");

        r.revokeRootRoles(RegistryRolesLib.UNEMANCIPATED_ROLE_BITMAP, address(this));
        assertTrue(r.isEmancipated(), "self");
        assertTrue(universalHelper.isEmancipatedRegistry(r), "helper");
    }

    ////////////////////////////////////////////////////////////////////////
    // findEmancipatedRegistry()
    ////////////////////////////////////////////////////////////////////////

    function test_findEmancipatedRegistry_dne() external view {
        assertEq(
            address(universalHelper.findEmancipatedRegistry(NameCoder.encode("__dne"))),
            address(0)
        );
    }

    function test_findEmancipatedRegistry_root() external view {
        assertEq(
            address(universalHelper.findEmancipatedRegistry(NameCoder.encode(""))),
            address(rootRegistry)
        );
    }

    function test_findEmancipatedRegistry_eth() external view {
        assertEq(
            address(universalHelper.findEmancipatedRegistry(NameCoder.encode("eth"))),
            address(ethRegistry)
        );
    }

    function test_findEmancipatedRegistry_eth2LD() external {
        string memory label = "test"; // arbitrary
        ethRegistry.register(
            label,
            address(this),
            IRegistry(address(0)),
            address(0),
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );
        bytes memory parentName = NameCoder.ethName(label);

        assertEq(address(universalHelper.findEmancipatedRegistry(parentName)), address(0), "unset");

        UserRegistry valid = _deployUserRegistry(0);
        ethRegistry.setSubregistry(LibLabel.id(label), valid);
        assertFalse(valid.isEmancipated(), "valid:!emancipated");
        assertEq(address(universalHelper.findEmancipatedRegistry(parentName)), address(0), "valid");

        valid.revokeRootRoles(RegistryRolesLib.UNEMANCIPATED_ROLE_BITMAP, address(this));
        assertTrue(valid.isEmancipated(), "valid:emancipated");
        assertEq(
            address(universalHelper.findEmancipatedRegistry(parentName)),
            address(valid),
            "valid2"
        );

        ethRegistry.setSubregistry(LibLabel.id(label), IRegistry(address(1)));
        assertEq(address(universalHelper.findEmancipatedRegistry(parentName)), address(0), "invalid");

        PermissionedRegistry adhoc = new PermissionedRegistry(labelStore, address(this), 0);
        assertTrue(adhoc.isEmancipated(), "adhoc:emancipated");
        ethRegistry.setSubregistry(LibLabel.id(label), adhoc);
        assertEq(address(universalHelper.findEmancipatedRegistry(parentName)), address(0), "adhoc");
    }

    ////////////////////////////////////////////////////////////////////////
    // findEmancipatedToken()
    ////////////////////////////////////////////////////////////////////////

    function test_findEmancipatedToken_eth2LD() external {
        string memory label = "test"; // arbitrary
        ethRegistry.register(
            label,
            address(this),
            IRegistry(address(0)),
            address(0),
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );
        bytes memory name = NameCoder.ethName(label);

        (IPermissionedRegistry parent, uint256 tokenId, address owner, bool canTransfer) =
            universalHelper.findEmancipatedToken(name);
        assertEq(address(parent), address(ethRegistry), "parent");
        assertEq(tokenId, ethRegistry.findTokenId(label), "tokenId");
        assertEq(owner, address(this), "owner");
        assertTrue(canTransfer, "canTransfer");

        ethRegistry.revokeRoles(tokenId, RegistryRolesLib.ROLE_CAN_TRANSFER_ADMIN, address(this));
        (parent, tokenId, owner, canTransfer) = universalHelper.findEmancipatedToken(name);
        assertEq(address(parent), address(ethRegistry), "parent2");
        assertEq(tokenId, ethRegistry.findTokenId(label), "tokenId2");
        assertEq(owner, address(this), "owner2");
        assertFalse(canTransfer, "canTransfer2");
    }

    function test_findEmancipatedToken_com2LD() external {
        string memory label = "test"; // arbitrary
        UserRegistry comRegistry = _deployUserRegistry(0);
        comRegistry.register(
            label,
            address(this),
            IRegistry(address(0)),
            address(0),
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );
        bytes memory parentName = NameCoder.encode("com");
        bytes memory name = NameCoder.addLabel(parentName, label);
        rootRegistry.register(
            NameCoder.firstLabel(parentName),
            address(this),
            comRegistry,
            address(0),
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );

        (IPermissionedRegistry parent, uint256 tokenId, address owner, bool canTransfer) =
            universalHelper.findEmancipatedToken(name);
        assertFalse(universalHelper.isEmancipatedRegistry(comRegistry), "emancipated");
        assertEq(address(parent), address(0), "parent");
        assertEq(tokenId, 0, "tokenId");
        assertEq(owner, address(0), "owner");
        assertFalse(canTransfer, "canTransfer");

        comRegistry.revokeRootRoles(RegistryRolesLib.UNEMANCIPATED_ROLE_BITMAP, address(this));
        (parent, tokenId, owner, canTransfer) = universalHelper.findEmancipatedToken(name);
        assertTrue(universalHelper.isEmancipatedRegistry(comRegistry), "emancipated2");
        assertEq(address(parent), address(comRegistry), "parent2");
        assertEq(tokenId, comRegistry.findTokenId(label), "tokenId2");
        assertEq(owner, address(this), "owner2");
        assertTrue(canTransfer, "canTransfer2");

        // assertEq(tokenId, 0, "tokenId");
        //assertTrue(canTransfer, "canTransfer");

        // ethRegistry.revokeRoles(tokenId, RegistryRolesLib.ROLE_CAN_TRANSFER_ADMIN, address(this));
        // (parent, tokenId, owner, canTransfer) = universalHelper.findEmancipatedToken(name);
        // assertEq(address(parent), address(ethRegistry), "parent2");
        // assertEq(tokenId, ethRegistry.findTokenId(label), "tokenId2");
        // assertEq(owner, address(this), "owner2");
        // assertFalse(canTransfer, "canTransfer2");
    }

    function test_findEmancipatedToken_eth2LD_zeroRoles() external {
        string memory label = "test"; // arbitrary
        ethRegistry.register(
            label,
            address(this),
            IRegistry(address(0)),
            address(0),
            0, // no roles
            type(uint64).max
        );
        bytes memory name = NameCoder.ethName(label);

        (IPermissionedRegistry parent, uint256 tokenId, address owner, bool canTransfer) =
            universalHelper.findEmancipatedToken(name);
        assertEq(address(parent), address(ethRegistry), "parent");
        assertEq(tokenId, ethRegistry.findTokenId(label), "tokenId");
        assertEq(owner, address(this), "owner");
        assertFalse(canTransfer, "canTransfer");
    }

    ////////////////////////////////////////////////////////////////////////
    // Helpers
    ////////////////////////////////////////////////////////////////////////

    function _oneGrant(address account) internal pure returns (Grant[] memory grants) {
        grants = new Grant[](1);
        grants[0] = Grant(account, EACBaseRolesLib.ALL_ROLES);
    }

    function _deployUserRegistry(uint256 salt) internal returns (UserRegistry) {
        return
            UserRegistry(
                verifiableFactory.deployProxy(
                    userRegistryImpl,
                    salt,
                    abi.encodeCall(IEACGrantInitializable.initialize, (_oneGrant(address(this))))
                )
            );
    }
}


contract SupportsWrapperRegistry {
    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return type(IWrapperRegistry).interfaceId == interfaceId;
    }
}


contract MockWrapperRegistry is SupportsWrapperRegistry {
    VerifiableFactory internal immutable VF;
    bytes public getWrappedName;
    constructor(VerifiableFactory vf, bytes memory name) {
        VF = vf;
        getWrappedName = name;
    }
    function deploy(address impl, string memory label) external returns (MockWrapperRegistry) {
        bytes memory name = NameCoder.addLabel(getWrappedName, label);
        return
            MockWrapperRegistry(
                VF.deployProxy(
                    impl,
                    uint256(NameCoder.namehash(name, 0)),
                    abi.encodeCall(MockWrapperRegistry.init, (name))
                )
            );
    }
    function init(bytes memory name) external {
        getWrappedName = name;
    }
}
