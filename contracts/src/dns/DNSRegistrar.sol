// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {IGatewayProvider} from "@ens/contracts/ccipRead/IGatewayProvider.sol";
import {PublicSuffixList} from "@ens/contracts/dnsregistrar/PublicSuffixList.sol";
import {DNSSEC} from "@ens/contracts/dnssec-oracle/DNSSEC.sol";
import {RRUtils} from "@ens/contracts/dnssec-oracle/RRUtils.sol";
import {ENS} from "@ens/contracts/registry/ENS.sol";
import {HexUtils} from "@ens/contracts/utils/HexUtils.sol";
import {NameCoder} from "@ens/contracts/utils/NameCoder.sol";
import {IVerifiableFactory} from "@ensdomains/verifiable-factory/IVerifiableFactory.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {
    IEACGrantInitializable,
    Grant
} from "../access-control/interfaces/IEACGrantInitializable.sol";
import {EACBaseRolesLib} from "../access-control/libraries/EACBaseRolesLib.sol";
import {InvalidOwner} from "../CommonErrors.sol";
import {IPermissionedRegistry} from "../registry/interfaces/IPermissionedRegistry.sol";
import {IRegistry} from "../registry/interfaces/IRegistry.sol";
import {IContractNamer} from "../reverse-registrar/interfaces/IContractNamer.sol";
import {DelegatedContractNamer} from "../utils/DelegatedContractNamer.sol";
import {LibLabel} from "../utils/LibLabel.sol";

import {IDNSRegistrar} from "./interfaces/IDNSRegistrar.sol";
import {LibDNSSEC} from "./libraries/LibDNSSEC.sol";

/// @notice Register ENS names from authenticated DNS ownership records.
contract DNSRegistrar is Ownable, DelegatedContractNamer, IDNSRegistrar {
    ////////////////////////////////////////////////////////////////////////
    // Types
    ////////////////////////////////////////////////////////////////////////

    /// @dev Dependencies and initial settings for DNS registration.
    struct ConstructorArgs {
        /// @param ensRegistryV1 ENSv1 global registry.
        ENS ensRegistryV1;
        /// @param fallbackResolver ENSv2 fallback resolver.
        address fallbackResolver;
        /// @param rootRegistry ENSv2 root registry.
        IPermissionedRegistry rootRegistry;
        /// @param dnssecOracle DNSSEC oracle contract.
        DNSSEC dnssecOracle;
        /// @param oracleGatewayProvider The gateway provider for the DNSSEC oracle CCIP-Read queries.
        IGatewayProvider oracleGatewayProvider;
        /// @param verifiableFactory The shared factory for verifiable deployments.
        IVerifiableFactory verifiableFactory;
        /// @param contractNamer Delegated contract namer.
        IContractNamer contractNamer;
        /// @param suffixes Shared public suffix list.
        PublicSuffixList suffixes;
        /// @param implementation Implementation for new registries.
        address implementation;
        /// @param tokenOwner Safe that approves registry attachment.
        address tokenOwner;
        /// @param owner Contract owner.
        address owner;
    }

    ////////////////////////////////////////////////////////////////////////
    // Immutables
    ////////////////////////////////////////////////////////////////////////

    /// @notice ENSv1 global registry.
    ENS public immutable ENS_REGISTRY_V1;

    /// @notice ENSv2 root registry.
    IPermissionedRegistry public immutable ROOT_REGISTRY;

    /// @notice The DNSSEC oracle contract that verifies signed DNS resource-record sets.
    DNSSEC public immutable DNSSEC_ORACLE;

    /// @notice Gateway provider for the DNSSEC oracle CCIP-Read queries.
    IGatewayProvider public immutable ORACLE_GATEWAY_PROVIDER;

    /// @notice The shared factory for verifiable deployments.
    IVerifiableFactory public immutable VERIFIABLE_FACTORY;

    /// @notice Implementation for new user registries.
    address public immutable IMPLEMENTATION;

    /// @notice Safe that holds public TLD tokens.
    address public immutable TOKEN_OWNER;

    /// @notice Shared list of public suffixes.
    PublicSuffixList public immutable SUFFIXES;

    ////////////////////////////////////////////////////////////////////////
    // Storage
    ////////////////////////////////////////////////////////////////////////

    /// @notice Resolver for imports with default settings.
    address public defaultResolver;

    /// @notice Most recent signature time for each claimed domain.
    mapping(bytes name => uint32 inception) public inceptions;

    ////////////////////////////////////////////////////////////////////////
    // Errors
    ////////////////////////////////////////////////////////////////////////

    /// @notice The name cannot be imported.
    /// @dev Error selector: `0xb0ef9c4c`
    error UnsupportedName(bytes name);

    /// @notice No usable registry exists for the parent.
    /// @dev Error selector: `0x11d07a47`
    error MissingRegistry();

    /// @notice A newer proof has already been accepted.
    /// @dev Error selector: `0x2dd6a7af`
    error StaleProof();

    ////////////////////////////////////////////////////////////////////////
    // Initialization
    ////////////////////////////////////////////////////////////////////////

    /// @param args Dependencies and initial settings.
    constructor(ConstructorArgs memory args)
        Ownable(args.owner)
        DelegatedContractNamer(args.contractNamer)
    {
        SUFFIXES = args.suffixes;
        IMPLEMENTATION = args.implementation;
        TOKEN_OWNER = args.tokenOwner;
        defaultResolver = args.fallbackResolver;
        ENS_REGISTRY_V1 = args.ensRegistryV1;
        ROOT_REGISTRY = args.rootRegistry;
        DNSSEC_ORACLE = args.dnssecOracle;
        ORACLE_GATEWAY_PROVIDER = args.oracleGatewayProvider;
        VERIFIABLE_FACTORY = args.verifiableFactory;
    }

    ////////////////////////////////////////////////////////////////////////
    // Implementation
    ////////////////////////////////////////////////////////////////////////

    /// @inheritdoc IDNSRegistrar
    function claim(
        bytes calldata name,
        IRegistry subregistry,
        address resolver,
        DNSSEC.RRSetWithSignature[] calldata rrs
    )
        external
        returns (IPermissionedRegistry parentRegistry, uint256 tokenId)
    {
        if (!isClaimable(name)) {
            revert UnsupportedName(name);
        }
        (bytes memory data, uint32 inception) = DNSSEC_ORACLE.verifyRRSet(rrs);
        address account = _parseOwner(name, data);
        if (account == address(0)) {
            revert InvalidOwner();
        }
        if (!RRUtils.serialNumberGte(inception, inceptions[name])) {
            revert StaleProof();
        }
        inceptions[name] = inception;

        (string memory label, uint256 offset) = NameCoder.extractLabel(name, 0);
        (parentRegistry, ) = _claim(name, offset);
        if (parentRegistry.findOwner(label) != address(0)) {
            parentRegistry.unregister(LibLabel.id(label));
        }
        tokenId = parentRegistry.register(
            label,
            account,
            subregistry,
            resolver,
            EACBaseRolesLib.ALL_ROLES,
            type(uint64).max
        );
    }

    /// @notice Check whether the suffix allows a claim.
    /// @param name DNS-encoded name to check.
    /// @return True if the name has a listed suffix.
    function isClaimable(bytes calldata name) public view returns (bool) {
        return _findSuffix(name, 0) < name.length;
    }

    ////////////////////////////////////////////////////////////////////////
    // Internal Functions
    ////////////////////////////////////////////////////////////////////////

    /// @dev Walk from the root and attach a missing registry only to a Safe-held TLD.
    function _claim(bytes calldata name, uint256 offset)
        internal
        returns (IPermissionedRegistry parentRegistry, bytes32 node)
    {
        (string memory label, uint256 next) = NameCoder.extractLabel(name, offset);
        if (bytes(label).length == 0) {
            return (ROOT_REGISTRY, bytes32(0));
        }
        (parentRegistry, node) = _claim(name, next);
        node = NameCoder.namehash(node, keccak256(bytes(label)));
        IRegistry child = parentRegistry.getSubregistry(label);
        if (address(child) == address(0)) {
            if (parentRegistry != ROOT_REGISTRY || parentRegistry.findOwner(label) != TOKEN_OWNER) {
                revert MissingRegistry();
            }
            uint256 salt = uint256(keccak256(abi.encode("TemporaryRegistry", node)));
            Grant[] memory grants = new Grant[](1);
            grants[0] = Grant(address(this), EACBaseRolesLib.ALL_ROLES);
            address proxy =
                VERIFIABLE_FACTORY.deployProxy(
                    IMPLEMENTATION,
                    salt,
                    abi.encodeCall(IEACGrantInitializable.initialize, (grants))
                );
            IPermissionedRegistry(proxy).setParent(parentRegistry, label);
            child = IRegistry(proxy);
            parentRegistry.setSubregistry(LibLabel.id(label), child);
        }
        _validate(parentRegistry, label, child);
        parentRegistry = IPermissionedRegistry(address(child));
    }

    /// @dev Find the first public suffix or return the name length.
    function _findSuffix(bytes calldata name, uint256 offset) internal view returns (uint256) {
        if (SUFFIXES.isPublicSuffix(name[offset:])) {
            return offset;
        }
        (uint8 size, uint256 next) = NameCoder.nextLabel(name, offset);
        return size == 0 ? name.length : _findSuffix(name, next);
    }

    /// @dev Read the owner address from a matching TXT record.
    function _parseOwner(bytes memory name, bytes memory data) internal pure returns (address) {
        bytes memory txtName = NameCoder.addLabel(name, "_ens");
        for (
            RRUtils.RRIterator memory iter = RRUtils.iterateRRs(data, 0);
            !RRUtils.done(iter);
            RRUtils.next(iter)
        ) {
            if (LibDNSSEC.isTXTForName(iter, txtName)) {
                bytes memory txt = LibDNSSEC.decodeTXT(iter.data, iter.rdataOffset, iter.nextOffset);
                if (txt.length == 44 && bytes4(txt) == "a=0x") {
                    (address addr, bool ok) = HexUtils.hexToAddress(txt, 4, 44);
                    if (ok) {
                        return addr;
                    }
                }
            }
        }
    }

    ////////////////////////////////////////////////////////////////////////
    // Private Functions
    ////////////////////////////////////////////////////////////////////////

    /// @dev Check the registry address, parent and label.
    function _validate(IRegistry parent, string memory label, IRegistry child) private view {
        if (address(child).code.length == 0 || child == ROOT_REGISTRY)
            revert MissingRegistry();
        try child.getParent() returns (IRegistry back, string memory bound) {
            if (back != parent || LibLabel.id(bound) != LibLabel.id(label))
                revert MissingRegistry();
        } catch {
            revert MissingRegistry();
        }
    }
}
