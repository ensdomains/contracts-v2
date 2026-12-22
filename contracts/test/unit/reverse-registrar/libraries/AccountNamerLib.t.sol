// SPDX-License-Identifier: MIT
pragma solidity ^0.8.13;

import {Test} from "forge-std/Test.sol";

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {MockContractNamer} from "~test/mocks/MockContractNamer.sol";
import {MockAccessControl} from "~test/mocks/MockAccessControl.sol";
import {AccountNamerLib} from "~src/reverse-registrar/libraries/AccountNamerLib.sol";

contract AccountNamerLibTest is Test {
    address user1 = makeAddr("user1");
    address user2 = makeAddr("user2");
    MockCode code = new MockCode();
    address ownableOwner = makeAddr("ownableOwner");
    MockOwnable ownable = new MockOwnable(ownableOwner);
    address accessAdmin = makeAddr("accessAdmin");
    MockAccessControl access = new MockAccessControl(accessAdmin);
    address namerNamer = makeAddr("namerNamer");
    MockContractNamer namer = new MockContractNamer(namerNamer);

    function test_eoa() external view {
        assertTrue(AccountNamerLib.isNamer(user1, user1), "11");
        assertTrue(AccountNamerLib.isNamer(user2, user2), "22");
        assertFalse(AccountNamerLib.isNamer(user1, user2), "12");
        assertFalse(AccountNamerLib.isNamer(user2, user1), "21");
    }

    function test_code() external view {
        address a = address(code);
        assertTrue(AccountNamerLib.isNamer(a, a), "self");
        assertFalse(AccountNamerLib.isNamer(a, user1), "user1");
        assertFalse(AccountNamerLib.isNamer(a, user2), "user2");
        assertFalse(AccountNamerLib.isNamer(a, ownableOwner), "ownable");
        assertFalse(AccountNamerLib.isNamer(a, accessAdmin), "access");
        assertFalse(AccountNamerLib.isNamer(a, namerNamer), "namer");
    }

    function test_ownable() external {
        address a = address(ownable);
        assertTrue(AccountNamerLib.isNamer(a, a), "self");
        assertFalse(AccountNamerLib.isNamer(a, user1), "user1");
        assertFalse(AccountNamerLib.isNamer(a, user2), "user2");
        assertTrue(AccountNamerLib.isNamer(a, ownableOwner), "ownable");
        assertFalse(AccountNamerLib.isNamer(a, accessAdmin), "access");
        assertFalse(AccountNamerLib.isNamer(a, namerNamer), "namer");

        vm.prank(ownableOwner);
        ownable.transferOwnership(user1);
        assertFalse(AccountNamerLib.isNamer(a, ownableOwner), "before");
        assertTrue(AccountNamerLib.isNamer(a, user1), "after");

        vm.prank(user1);
        ownable.renounceOwnership();
        assertFalse(AccountNamerLib.isNamer(a, user1), "renounce");
    }

    function test_access() external {
        address a = address(access);
        assertTrue(AccountNamerLib.isNamer(a, a), "self");
        assertFalse(AccountNamerLib.isNamer(a, user1), "user1");
        assertFalse(AccountNamerLib.isNamer(a, user2), "user2");
        assertFalse(AccountNamerLib.isNamer(a, ownableOwner), "ownable");
        assertTrue(AccountNamerLib.isNamer(a, accessAdmin), "access");
        assertFalse(AccountNamerLib.isNamer(a, namerNamer), "namer");
    }

    function test_access_adminRole() external {
        address a = address(access);
        assertFalse(AccountNamerLib.isNamer(a, user1), "before");

        vm.prank(accessAdmin);
        access.grantRole(AccountNamerLib.ACCESS_CONTROL_ROLE_ADMIN, user1);
        assertTrue(AccountNamerLib.isNamer(a, user1), "grant");

        vm.prank(accessAdmin);
        access.revokeRole(AccountNamerLib.ACCESS_CONTROL_ROLE_ADMIN, user1);
        assertFalse(AccountNamerLib.isNamer(a, user1), "revoke");
    }

    function test_access_ensRole() external {
        address a = address(access);
        assertFalse(AccountNamerLib.isNamer(a, user1), "before");

        vm.prank(accessAdmin);
        access.grantRole(AccountNamerLib.ACCESS_CONTROL_ROLE_NAMER, user1);
        assertTrue(AccountNamerLib.isNamer(a, user1), "grant");

        vm.prank(accessAdmin);
        access.revokeRole(AccountNamerLib.ACCESS_CONTROL_ROLE_NAMER, user1);
        assertFalse(AccountNamerLib.isNamer(a, user1), "revoke");
    }

    function test_namer() external view {
        address a = address(namer);
        assertTrue(AccountNamerLib.isNamer(a, a), "self");
        assertFalse(AccountNamerLib.isNamer(a, user1), "user1");
        assertFalse(AccountNamerLib.isNamer(a, user2), "user2");
        assertFalse(AccountNamerLib.isNamer(a, ownableOwner), "ownable");
        assertFalse(AccountNamerLib.isNamer(a, accessAdmin), "access");
        assertTrue(AccountNamerLib.isNamer(a, namerNamer), "namer");
    }

    function test_emptyFallback() external {
        address a = address(new MockEmptyFallback());
        assertTrue(AccountNamerLib.isNamer(a, a), "self");
        assertFalse(AccountNamerLib.isNamer(a, user1), "user1");
        assertFalse(AccountNamerLib.isNamer(a, address(0)), "null");
    }

    function test_emptyFallback_namer() external {
        address a = address(new MockEmptyFallbackNamer(namerNamer));
        assertTrue(AccountNamerLib.isNamer(a, namerNamer), "namer");
        assertFalse(AccountNamerLib.isNamer(a, user1), "user1");
    }

    function test_emptyFallback_access() external {
        MockEmptyFallbackAccessControl c = new MockEmptyFallbackAccessControl(accessAdmin);
        address a = address(c);
        assertTrue(AccountNamerLib.isNamer(a, accessAdmin), "admin");
        assertFalse(AccountNamerLib.isNamer(a, user1), "before");

        vm.prank(accessAdmin);
        c.grantRole(AccountNamerLib.ACCESS_CONTROL_ROLE_NAMER, user1);
        assertTrue(AccountNamerLib.isNamer(a, user1), "grant");
    }

    function test_shortReturn() external {
        // one byte less than a word
        address a = address(new MockFixedReturn(new bytes(31)));
        assertFalse(AccountNamerLib.isNamer(a, user1), "user1");
        assertFalse(AccountNamerLib.isNamer(a, address(0)), "null");
    }

    function testFuzz_malformedReturn(address account, uint256 word) external {
        vm.assume(account != address(0));
        // neither a valid address nor a valid boolean
        word = bound(word, uint256(type(uint160).max) + 1, type(uint256).max);
        address a = address(new MockFixedReturn(abi.encode(word)));
        vm.assume(account != a);
        assertFalse(AccountNamerLib.isNamer(a, account), "account");
        assertFalse(AccountNamerLib.isNamer(a, address(uint160(word))), "truncated");
    }
}


contract MockCode {}


/// @dev Accepts any call and returns nothing.
contract MockEmptyFallback {
    fallback() external {}
}


/// @dev `IContractNamer` without `owner()` that accepts any other call and returns nothing.
contract MockEmptyFallbackNamer is MockContractNamer {
    constructor(address namer) MockContractNamer(namer) {}
    fallback() external {}
}


/// @dev `AccessControl` without `owner()` that accepts any other call and returns nothing.
contract MockEmptyFallbackAccessControl is MockAccessControl {
    constructor(address account) MockAccessControl(account) {}
    fallback() external {}
}


/// @dev Accepts any call and returns the same data.
contract MockFixedReturn {
    bytes internal _data;
    constructor(bytes memory data) {
        _data = data;
    }
    fallback(bytes calldata) external returns (bytes memory) {
        return _data;
    }
}


contract MockOwnable is Ownable {
    constructor(address _owner) Ownable(_owner) {}
}
