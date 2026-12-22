// SPDX-License-Identifier: MIT
pragma solidity ^0.8.13;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {IContractNamer} from "../interfaces/IContractNamer.sol";

/// @dev Determine if an address is nameable.
library AccountNamerLib {
    ////////////////////////////////////////////////////////////////////////
    // Constants
    ////////////////////////////////////////////////////////////////////////

    /// @dev Same as `AccessControl.DEFAULT_ADMIN_ROLE`
    bytes32 internal constant ACCESS_CONTROL_ROLE_ADMIN = 0;

    /// @dev `AccessControl` role for naming.
    bytes32 internal constant ACCESS_CONTROL_ROLE_NAMER = keccak256("ENS_NAMER_ROLE");

    ////////////////////////////////////////////////////////////////////////
    // Errors
    ////////////////////////////////////////////////////////////////////////

    /// @dev Error selector: `0x0d1b7e4e`
    error UnauthorizedNamer(address namer);

    ////////////////////////////////////////////////////////////////////////
    // Internal Functions
    ////////////////////////////////////////////////////////////////////////

    /// @dev Check if an address can be named.
    ///      Checks that revert or return malformed data are treated as unauthorized.
    /// @param account The address to name.
    /// @param namer The address of the namer.
    /// @return canName `true` if `namer` can name `account`.
    function isNamer(address account, address namer) internal view returns (bool canName) {
        canName = account == namer;
        if (!canName && account.code.length > 0) {
            bytes32 yes = bytes32(uint256(1)); // abi-encoded `true`
            canName =
                _returnsWord(
                    account,
                    abi.encodeCall(Ownable.owner, ()),
                    bytes32(uint256(uint160(namer)))
                ) ||
                _returnsWord(account, abi.encodeCall(IContractNamer.isContractNamer, (namer)), yes) ||
                _returnsWord(
                    account,
                    abi.encodeCall(IAccessControl.hasRole, (ACCESS_CONTROL_ROLE_ADMIN, namer)),
                    yes
                ) ||
                _returnsWord(
                    account,
                    abi.encodeCall(IAccessControl.hasRole, (ACCESS_CONTROL_ROLE_NAMER, namer)),
                    yes
                );
        }
    }

    /// @dev Ensure `namer` can name `account`.
    /// @param account The address to name.
    /// @param namer The address of the namer.
    function requireNamer(address account, address namer) internal view {
        if (!isNamer(account, namer)) {
            revert UnauthorizedNamer(namer);
        }
    }

    ////////////////////////////////////////////////////////////////////////
    // Private Functions
    ////////////////////////////////////////////////////////////////////////

    /// @dev Check if a call succeeds and returns the expected word.
    ///      Unlike `try/catch`, which reverts if the return data cannot be decoded, this never reverts
    ///      because of the response, eg. an empty `fallback()` succeeds without returning anything.
    /// @param target The contract to call.
    /// @param data The abi-encoded call.
    /// @param expected The expected abi-encoded return value.
    /// @return `true` if the expected word was returned.
    function _returnsWord(address target, bytes memory data, bytes32 expected)
        private
        view
        returns (bool)
    {
        (bool ok, bytes memory v) = target.staticcall(data);
        return ok && v.length >= 32 && bytes32(v) == expected;
    }
}
