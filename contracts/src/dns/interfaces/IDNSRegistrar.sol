// SPDX-License-Identifier: MIT
pragma solidity >=0.8.13;

import {DNSSEC} from "@ens/contracts/dnssec-oracle/DNSSEC.sol";

import {IPermissionedRegistry} from "../../registry/interfaces/IPermissionedRegistry.sol";
import {IRegistry} from "../../registry/interfaces/IRegistry.sol";

/// @dev Interface selector: `0x95b68dc9`
interface IDNSRegistrar {
    /// @notice Set the default resolver for imports, reservations and TLD synchronization.
    /// @param resolver Resolver for default imports, reservations and synchronized TLDs.
    function setDefaultResolver(address resolver) external;

    /// @notice Reserve a name with an ENSv1 owner under a Safe-held TLD.
    /// @param name DNS-encoded name to reserve.
    function reserve(bytes calldata name) external;

    /// @notice Stop resolution of a name below a TLD that the caller holds. The Safe cannot call it.
    ///         Only an owner proof signed after this call can import the name again.
    /// @param name DNS-encoded name to disable, with or without an entry.
    function disable(bytes calldata name) external;

    /// @notice Select the Oracle for future TLD handovers. Set zero to disable them.
    /// @param oracle Account authorized to request handovers.
    function setTLDOracle(address oracle) external;

    /// @notice Transfer registry administration to the current TLD Oracle.
    /// @param label TLD label of the attached registry.
    function handoverTLD(string calldata label) external;

    /// @notice Create a registry for a Safe-held TLD before the first import or reservation.
    /// @param label TLD label for the new registry.
    /// @return The new registry.
    function makeRegistry(string calldata label) external returns (IPermissionedRegistry);

    /// @notice Enable a public TLD, update its resolver and restore its stored registry.
    ///         A TLD that the Safe does not hold keeps its resolver and registry.
    /// @param label TLD label to synchronize.
    function syncTLD(string calldata label) external;

    /// @notice Synchronize a list of public TLDs.
    /// @param labels TLD labels to synchronize.
    function syncTLDs(string[] calldata labels) external;

    /// @notice Import the DNS owner and return the parent registry and token ID.
    /// @param name DNS-encoded name to import.
    /// @param subregistry Registry to attach to the imported name.
    /// @param resolver Resolver to use for a new entry or a new owner.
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

    /// @notice Check whether the suffix allows a claim.
    /// @param name DNS-encoded name to check.
    /// @return True for a non-suffix name directly below a listed suffix.
    function isClaimable(bytes calldata name) external view returns (bool);

    /// @notice Return the last accepted DNS owner signature time for this node.
    /// @param node Namehash of the imported name.
    /// @return The accepted signature time, or zero if unknown.
    function inceptions(bytes32 node) external view returns (uint32);

    /// @notice Return the last accepted DS or DNSKEY set for this name.
    /// @param name DNS-encoded name of the record set.
    /// @param typeCovered DNS resource record type.
    /// @return inception The accepted signature time, or zero if unknown.
    /// @return recordHash The digest of the record data, or zero if unknown.
    function getInception(bytes calldata name, uint16 typeCovered)
        external
        view
        returns (uint32 inception, bytes28 recordHash);
}
