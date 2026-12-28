// SPDX-License-Identifier: MIT
pragma solidity >=0.8.13;

import {DNSSEC} from "@ens/contracts/dnssec-oracle/DNSSEC.sol";

import {IPermissionedRegistry} from "../../registry/interfaces/IPermissionedRegistry.sol";
import {IRegistry} from "../../registry/interfaces/IRegistry.sol";

/// @dev Interface selector: `0xf62b9ce5`
interface IDNSRegistrar {
    /// @notice Import the DNS owner and return the parent registry and token ID.
    /// @param name DNS-encoded name to import.
    /// @param subregistry Registry to attach to the imported name.
    /// @param resolver Resolver to use for a new entry.
    /// @param rrs DNSSEC proof of the owner record.
    /// @return parentRegistry Registry that contains the name.
    /// @return tokenId Token for the name.
    function claim(
        bytes calldata name,
        IRegistry subregistry,
        address resolver,
        DNSSEC.RRSetWithSignature[] calldata rrs
    )
        external
        returns (IPermissionedRegistry parentRegistry, uint256 tokenId);

    /// @notice Return the last accepted DNS owner signature time for this node.
    /// @param node Namehash of the imported name.
    /// @return The accepted signature time, or zero if unknown.
    function inceptions(bytes32 node) external view returns (uint32);
}
