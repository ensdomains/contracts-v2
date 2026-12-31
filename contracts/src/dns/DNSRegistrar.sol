// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {IGatewayProvider} from "@ens/contracts/ccipRead/IGatewayProvider.sol";
import {DNSClaimChecker} from "@ens/contracts/dnsregistrar/DNSClaimChecker.sol";
import {PublicSuffixList} from "@ens/contracts/dnsregistrar/PublicSuffixList.sol";
import {DNSSEC} from "@ens/contracts/dnssec-oracle/DNSSEC.sol";
import {RRUtils} from "@ens/contracts/dnssec-oracle/RRUtils.sol";
import {ENS} from "@ens/contracts/registry/ENS.sol";
import {NameCoder} from "@ens/contracts/utils/NameCoder.sol";
import {IVerifiableFactory} from "@ensdomains/verifiable-factory/IVerifiableFactory.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {
    IEACGrantInitializable,
    Grant
} from "../access-control/interfaces/IEACGrantInitializable.sol";
import {EACBaseRolesLib} from "../access-control/libraries/EACBaseRolesLib.sol";
import {IPermissionedRegistry} from "../registry/interfaces/IPermissionedRegistry.sol";
import {IRegistry} from "../registry/interfaces/IRegistry.sol";
import {RegistryRolesLib as Roles} from "../registry/libraries/RegistryRolesLib.sol";
import {IContractNamer} from "../reverse-registrar/interfaces/IContractNamer.sol";
import {DelegatedContractNamer} from "../utils/DelegatedContractNamer.sol";
import {LibLabel} from "../utils/LibLabel.sol";

import {IDNSRegistrar} from "./interfaces/IDNSRegistrar.sol";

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
        /// @param previous Registrar with both v1 inception getters, or zero.
        IDNSRegistrar previous;
    }

    /// @dev Pack the parent inception and record digest into one slot.
    struct Seen {
        uint32 inception;
        bytes28 digest;
    }

    ////////////////////////////////////////////////////////////////////////
    // Constants & Immutables
    ////////////////////////////////////////////////////////////////////////

    /// @dev Oldest signature in a proof. DNS times wrap after 2^31 seconds, so an older first
    ///      inception could make each newer proof look stale.
    uint32 private constant MAX_SIGNATURE_AGE = 7300 days;

    /// @dev Registry management rights for the DAO.
    uint256 private constant DAO_ROLES =
        Roles.ROLE_REGISTRAR |
        Roles.ROLE_REGISTER_RESERVED |
        Roles.ROLE_SET_PARENT |
        Roles.ROLE_RENEW |
        Roles.ROLE_SET_URI |
        Roles.ROLE_CAN_NAME;

    /// @dev Admin rights for all management and import roles.
    uint256 private constant ADMIN = (DAO_ROLES | Roles.ROLE_UNREGISTER) << 128;

    /// @dev Rights to import, promote and replace names.
    uint256 private constant WORKER =
        Roles.ROLE_REGISTRAR | Roles.ROLE_REGISTER_RESERVED | Roles.ROLE_UNREGISTER;

    /// @dev Allow the registrar to revoke the parent right after setup.
    uint256 private constant TEMP = Roles.ROLE_SET_PARENT;

    /// @dev Rights for a DNS owner on an imported name.
    uint256 private constant OWNER_ROLES =
        Roles.ROLE_SET_RESOLVER |
        Roles.ROLE_SET_RESOLVER_ADMIN |
        Roles.ROLE_SET_SUBREGISTRY |
        Roles.ROLE_SET_SUBREGISTRY_ADMIN |
        Roles.ROLE_CAN_TRANSFER_ADMIN;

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

    /// @notice Source of earlier owner signature times and parent records.
    IDNSRegistrar public immutable PREVIOUS_REGISTRAR;

    ////////////////////////////////////////////////////////////////////////
    // Storage
    ////////////////////////////////////////////////////////////////////////

    /// @notice Resolver for default imports, reservations and synchronized TLDs.
    address public defaultResolver;

    /// @notice Oracle authorized to take registry administration.
    address public tldOracle;

    /// @notice Last registry created or validated for each TLD labelhash.
    mapping(uint256 id => IRegistry child) public registry;

    /// @dev Last local owner proof for each imported name.
    mapping(bytes32 node => uint32 inception) private _times;

    /// @dev Accepted parent records by name and record type.
    mapping(bytes32 node => mapping(uint16 kind => Seen record) byType) private _parents;

    ////////////////////////////////////////////////////////////////////////
    // Errors
    ////////////////////////////////////////////////////////////////////////

    /// @notice The label is not a public TLD.
    /// @dev Error selector: `0x0afb8b28`
    error TLDNotPublic(string label);

    /// @notice The name cannot be imported.
    /// @dev Error selector: `0xb0ef9c4c`
    error UnsupportedName(bytes name);

    /// @notice The Safe does not hold the TLD.
    /// @dev Error selector: `0x9dc4246e`
    error NotSafe();

    /// @notice The name has no ENSv1 owner.
    /// @dev Error selector: `0x48d8b1cf`
    error NoV1Owner();

    /// @notice Only the current Oracle can take registry administration.
    /// @dev Error selector: `0x5b2be842`
    error OnlyTLDOracle();

    /// @notice The TLD already has a stored or attached registry.
    /// @dev Error selector: `0xfb6a64b3`
    error RegistryExists();

    /// @notice Only the DNS owner can select custom settings, and only the TLD holder can disable a name.
    /// @dev Error selector: `0xe03f6024`
    error PermissionDenied(address caller, address owner);

    /// @notice No usable registry exists for the TLD or parent name.
    /// @dev Error selector: `0x11d07a47`
    error MissingRegistry();

    /// @notice The proof has no usable owner record for this name.
    /// @dev Error selector: `0x6260f6f8`
    error NoOwnerRecordFound();

    /// @notice A signature is too old or conflicts with accepted owner or parent history.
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
        PREVIOUS_REGISTRAR = args.previous;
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
        (address account, uint32 inception) = _verify(name, rrs);
        if (
            msg.sender != account &&
            (address(subregistry) != address(0) || resolver != defaultResolver)
        ) {
            revert PermissionDenied(msg.sender, account);
        }
        (string memory label, uint256 offset) = NameCoder.extractLabel(name, 0);
        parentRegistry = _claim(name, offset, false);
        address current = parentRegistry.findOwner(label);
        _accept(NameCoder.namehash(name, 0), inception, current, account);
        if (current == account) {
            return (parentRegistry, parentRegistry.getTokenId(LibLabel.id(label)));
        }
        if (current != address(0)) {
            parentRegistry.unregister(LibLabel.id(label));
        }
        tokenId = parentRegistry.register(
            label,
            account,
            subregistry,
            resolver,
            OWNER_ROLES,
            type(uint64).max
        );
    }

    /// @inheritdoc IDNSRegistrar
    function reserve(bytes calldata name) external {
        if (!isClaimable(name))
            revert UnsupportedName(name);
        (string memory label, uint256 offset) = NameCoder.extractLabel(name, 0);
        IPermissionedRegistry parent = _claim(name, offset, true);
        if (ENS_REGISTRY_V1.owner(NameCoder.namehash(name, 0)) == address(0))
            revert NoV1Owner();
        parent.register(
            label,
            address(0),
            IRegistry(address(0)),
            defaultResolver,
            0,
            type(uint64).max
        );
    }

    /// @inheritdoc IDNSRegistrar
    function disable(bytes calldata name) external {
        if (!isClaimable(name))
            revert UnsupportedName(name);
        (string memory label, uint256 offset) = NameCoder.extractLabel(name, 0);
        string memory tld;
        for (uint256 next = offset; name[next] != 0; ) {
            (tld, next) = NameCoder.extractLabel(name, next);
        }
        address holder = ROOT_REGISTRY.findOwner(tld);
        if (msg.sender != holder || holder == TOKEN_OWNER) {
            revert PermissionDenied(msg.sender, holder);
        }
        IPermissionedRegistry parent = _claim(name, offset, false);
        uint256 id = LibLabel.id(label);
        if (parent.getStatus(id) != IPermissionedRegistry.Status.AVAILABLE) {
            parent.unregister(id);
        }
        // This contract is not a resolver, so the name and its subdomains have no answer.
        // A zero resolver would let the resolver of the TLD answer.
        parent.register(label, address(0), IRegistry(address(0)), address(this), 0, type(uint64).max);
        // A later registrar accepts an equal time for a name without an owner, so store the next second.
        unchecked {
            _times[NameCoder.namehash(name, 0)] = uint32(block.timestamp) + 1;
        }
    }

    /// @inheritdoc IDNSRegistrar
    function setDefaultResolver(address resolver) external onlyOwner {
        defaultResolver = resolver;
    }

    /// @inheritdoc IDNSRegistrar
    function setTLDOracle(address oracle) external onlyOwner {
        tldOracle = oracle;
    }

    /// @inheritdoc IDNSRegistrar
    function handoverTLD(string calldata label) external {
        if (msg.sender != tldOracle)
            revert OnlyTLDOracle();
        IPermissionedRegistry child =
            IPermissionedRegistry(address(ROOT_REGISTRY.getSubregistry(label)));
        _validate(ROOT_REGISTRY, label, child);
        registry[LibLabel.id(label)] = child;
        child.grantRootRoles(ADMIN, msg.sender);
        child.revokeRootRoles(ADMIN, address(this));
    }

    /// @inheritdoc IDNSRegistrar
    function syncTLDs(string[] calldata labels) external {
        for (uint256 i; i < labels.length; ++i) {
            syncTLD(labels[i]);
        }
    }

    /// @inheritdoc IDNSRegistrar
    function makeRegistry(string memory label) public returns (IPermissionedRegistry child) {
        uint256 id = _checkTLD(label);
        if (ROOT_REGISTRY.findOwner(label) != TOKEN_OWNER)
            revert NotSafe();
        if (
            address(registry[id]) != address(0) ||
            address(ROOT_REGISTRY.getSubregistry(label)) != address(0)
        ) {
            revert RegistryExists();
        }
        bytes32 node = NameCoder.namehash(bytes32(0), bytes32(id));
        uint256 salt = uint256(keccak256(abi.encode("TemporaryRegistry", node)));
        Grant[] memory grants = new Grant[](2);
        grants[0] = Grant(owner(), DAO_ROLES | ADMIN);
        grants[1] = Grant(address(this), WORKER | ADMIN | TEMP);
        address proxy =
            VERIFIABLE_FACTORY.deployProxy(
                IMPLEMENTATION,
                salt,
                abi.encodeCall(IEACGrantInitializable.initialize, (grants))
            );
        child = IPermissionedRegistry(proxy);
        child.setParent(ROOT_REGISTRY, label);
        child.revokeRootRoles(TEMP, address(this));
        ROOT_REGISTRY.setSubregistry(id, child);
        registry[id] = child;
    }

    /// @inheritdoc IDNSRegistrar
    function syncTLD(string calldata label) public {
        uint256 id = _checkTLD(label);
        IRegistry child = ROOT_REGISTRY.getSubregistry(label);
        bool attached = address(child) != address(0);
        if (!attached)
            child = registry[id];
        if (address(child) != address(0)) {
            _validate(ROOT_REGISTRY, label, child);
            if (attached)
                registry[id] = child;
        }
        if (ROOT_REGISTRY.getStatus(id) == IPermissionedRegistry.Status.REGISTERED) {
            if (ROOT_REGISTRY.findOwner(label) != TOKEN_OWNER)
                return;
            if (!attached && address(child) != address(0))
                ROOT_REGISTRY.setSubregistry(id, child);
            if (ROOT_REGISTRY.getResolver(label) != defaultResolver) {
                ROOT_REGISTRY.setResolver(id, defaultResolver);
            }
        } else {
            ROOT_REGISTRY.register(
                label,
                TOKEN_OWNER,
                child,
                defaultResolver,
                EACBaseRolesLib.ALL_ROLES,
                type(uint64).max
            );
        }
    }

    /// @inheritdoc IDNSRegistrar
    function inceptions(bytes32 node) public view returns (uint32) {
        if (_times[node] == 0 && address(PREVIOUS_REGISTRAR) != address(0)) {
            return PREVIOUS_REGISTRAR.inceptions(node);
        }
        return _times[node];
    }

    /// @inheritdoc IDNSRegistrar
    function getInception(bytes memory name, uint16 typeCovered)
        public
        view
        returns (uint32 inception, bytes28 recordHash)
    {
        Seen storage last = _parents[NameCoder.namehash(name, 0)][typeCovered];
        (inception, recordHash) = (last.inception, last.digest);
        if (inception == 0 && recordHash == 0 && address(PREVIOUS_REGISTRAR) != address(0)) {
            return PREVIOUS_REGISTRAR.getInception(name, typeCovered);
        }
    }

    /// @inheritdoc IDNSRegistrar
    function isClaimable(bytes calldata name) public view returns (bool) {
        (uint8 size, uint256 offset) = NameCoder.nextLabel(name, 0);
        if (size == 0 || name[offset] == 0 || SUFFIXES.isPublicSuffix(name))
            return false;
        return SUFFIXES.isPublicSuffix(name[offset:]);
    }

    ////////////////////////////////////////////////////////////////////////
    // Internal Functions
    ////////////////////////////////////////////////////////////////////////

    /// @dev Walk from the root and attach a missing registry only to a Safe-held TLD.
    function _claim(bytes calldata name, uint256 offset, bool reserving)
        internal
        returns (IPermissionedRegistry)
    {
        (string memory label, uint256 next) = NameCoder.extractLabel(name, offset);
        if (bytes(label).length == 0)
            return ROOT_REGISTRY;
        IPermissionedRegistry parent = _claim(name, next, reserving);
        IRegistry child = parent.getSubregistry(label);
        if (parent == ROOT_REGISTRY) {
            bool held = parent.findOwner(label) == TOKEN_OWNER;
            if (reserving && !held)
                revert NotSafe();
            if (
                held &&
                address(child) == address(0) &&
                address(registry[LibLabel.id(label)]) == address(0)
            ) {
                return makeRegistry(label);
            }
        }
        _validate(parent, label, child);
        if (parent == ROOT_REGISTRY)
            registry[LibLabel.id(label)] = child;
        return IPermissionedRegistry(address(child));
    }

    ////////////////////////////////////////////////////////////////////////
    // Private Functions
    ////////////////////////////////////////////////////////////////////////

    /// @dev Equal times can confirm an existing owner or import a time from an earlier registrar,
    ///      but cannot replace an owner or recreate an entry that this registrar imported.
    function _accept(bytes32 node, uint32 time, address current, address account) private {
        uint32 last = inceptions(node);
        bool canTie = current == account || (current == address(0) && _times[node] == 0);
        if (last != 0 && (!RRUtils.serialNumberGte(time, last) || (time == last && !canTie)))
            revert StaleProof();
        _times[node] = time;
    }

    /// @dev Authenticate every set before recording any signature time.
    function _verify(bytes calldata name, DNSSEC.RRSetWithSignature[] calldata proof)
        private
        returns (address account, uint32 inception)
    {
        if (proof.length == 0)
            revert NoOwnerRecordFound();
        RRUtils.SignedSet[] memory sets = DNSSEC_ORACLE.verifyRRSetNow(proof);
        RRUtils.SignedSet memory leaf = sets[sets.length - 1];
        for (uint256 i; i < sets.length; ++i) {
            unchecked {
                if (uint32(block.timestamp) - sets[i].inception > MAX_SIGNATURE_AGE)
                    revert StaleProof();
            }
            if (i + 1 < sets.length)
                _remember(sets[i]);
        }
        bool found;
        (account, found) = DNSClaimChecker.getOwnerAddress(name, leaf.data);
        if (!found || account == address(0))
            revert NoOwnerRecordFound();
        inception = leaf.inception;
    }

    /// @dev Keep the first digest on a tie. Older signatures must cover unchanged data.
    function _remember(RRUtils.SignedSet memory s) private {
        (uint32 last, bytes28 lastDigest) = getInception(s.name, s.typeCovered);
        bytes28 digest = bytes28(DNSClaimChecker.computeRecordHash(s.data));
        if ((last != 0 || lastDigest != 0) && RRUtils.serialNumberGte(last, s.inception)) {
            if (last == s.inception || lastDigest == digest)
                return;
            revert StaleProof();
        }
        _parents[NameCoder.namehash(s.name, 0)][s.typeCovered] = Seen(s.inception, digest);
    }

    /// @dev Restrict creation and synchronization to public TLDs.
    function _checkTLD(string memory label) private view returns (uint256 id) {
        id = LibLabel.id(label);
        if (!SUFFIXES.isPublicSuffix(NameCoder.addLabel(hex"00", label)))
            revert TLDNotPublic(label);
    }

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
