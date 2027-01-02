// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

/// @title ArcPilot Evaluator Registry
/// @notice Permissionless, immutable, append-only evaluator hash registry intended for Arc Testnet.
/// @dev A registration proves only that an address registered a hash at a time, not authorship or quality.
/// Hashes are opaque: canonicalization, content verification and trust decisions belong off-chain.
/// Each caller controls only its own salt-derived namespace; ownership cannot be transferred.
/// Only the deprecated flag may change after publication, and only from false to true.
/// There are no privileged roles, external calls, value-accepting entry points or upgrade mechanisms.
/// Forced native-value transfers cannot be prevented; any such value has no effect on the registry.
contract ArcPilotEvaluatorRegistry {
    /// @dev All evaluator fields fit in one storage slot.
    struct Evaluator {
        address owner;
        uint64 createdAt;
        uint32 versionCount;
    }

    /// @dev Three storage slots; registeredAt and deprecated share the final slot.
    struct Version {
        bytes32 configHash;
        bytes32 metadataHash;
        uint64 registeredAt;
        bool deprecated;
    }

    mapping(bytes32 evaluatorId => Evaluator) private _evaluators;
    mapping(bytes32 evaluatorId => mapping(uint32 version => Version)) private _versions;
    mapping(bytes32 evaluatorId => mapping(bytes32 configHash => uint32 version)) private _versionByHash;

    /// @notice The supplied config hash is zero.
    error ZeroConfigHash();

    /// @notice The config hash is already registered in this evaluator, even if deprecated.
    /// @param version The existing version number.
    error ConfigAlreadyRegistered(uint32 version);

    /// @notice No evaluator exists in the caller's namespace for the supplied salt.
    error EvaluatorNotFound();

    /// @notice The requested version is zero or exceeds the evaluator's version count.
    error VersionNotFound();

    /// @notice The requested version is already deprecated.
    error AlreadyDeprecated();

    /// @notice The evaluator already has the maximum uint32 version count.
    error VersionLimitReached();

    /// @notice The block timestamp cannot be represented exactly as uint64.
    error TimestampOutOfRange();

    /// @notice Emitted once, when an evaluator receives its first version.
    /// @param evaluatorId The hash of ABI-encoded owner and salt.
    /// @param owner The publishing address, which permanently controls this evaluator.
    /// @param salt The owner's chosen namespace salt.
    event EvaluatorCreated(bytes32 indexed evaluatorId, address indexed owner, bytes32 salt);

    /// @notice Emitted for each appended version; it does not attest to authorship or quality.
    /// @param evaluatorId The evaluator receiving the version.
    /// @param version The sequential version number, starting at one.
    /// @param configHash The nonzero, opaque configuration hash.
    /// @param metadataHash The optional, opaque metadata hash; zero is permitted.
    event VersionPublished(
        bytes32 indexed evaluatorId,
        uint32 indexed version,
        bytes32 indexed configHash,
        bytes32 metadataHash
    );

    /// @notice Emitted when the caller permanently deprecates one of its versions.
    /// @param evaluatorId The evaluator containing the version.
    /// @param version The version permanently marked deprecated.
    /// @param reasonHash An optional opaque reason hash, stored only in this event; zero is permitted.
    event VersionDeprecated(bytes32 indexed evaluatorId, uint32 indexed version, bytes32 reasonHash);

    /// @notice Appends a configuration hash, creating the caller's evaluator on first publication.
    /// @dev Records only that the caller registered a hash at the block time, not authorship or quality.
    /// Duplicate hashes are rejected within this evaluator, including deprecated versions.
    /// Reverts for a zero config hash, duplicate hash, exhausted version count or out-of-range timestamp.
    /// All checks precede storage changes; there are no external interactions.
    /// @param salt The caller's chosen namespace salt; zero is permitted.
    /// @param configHash The nonzero, opaque configuration hash to register.
    /// @param metadataHash The optional metadata hash; zero is permitted.
    /// @return evaluatorId The evaluator ID derived from msg.sender and salt.
    /// @return version The assigned sequential version number, starting at one.
    function publishVersion(bytes32 salt, bytes32 configHash, bytes32 metadataHash)
        external
        returns (bytes32 evaluatorId, uint32 version)
    {
        if (configHash == bytes32(0)) revert ZeroConfigHash();

        evaluatorId = evaluatorIdFor(msg.sender, salt);
        uint32 existingVersion = _versionByHash[evaluatorId][configHash];
        if (existingVersion != 0) revert ConfigAlreadyRegistered(existingVersion);

        Evaluator memory evaluator = _evaluators[evaluatorId];
        uint32 count = evaluator.versionCount;
        if (count == type(uint32).max) revert VersionLimitReached();

        uint256 timestamp = block.timestamp;
        if (timestamp > type(uint64).max) revert TimestampOutOfRange();
        uint64 registeredAt = uint64(timestamp);
        version = count + 1;
        bool isNew = evaluator.owner == address(0);

        if (isNew) {
            evaluator.owner = msg.sender;
            evaluator.createdAt = registeredAt;
        }
        evaluator.versionCount = version;
        _evaluators[evaluatorId] = evaluator;
        _versions[evaluatorId][version] = Version(configHash, metadataHash, registeredAt, false);
        _versionByHash[evaluatorId][configHash] = version;

        if (isNew) emit EvaluatorCreated(evaluatorId, msg.sender, salt);
        emit VersionPublished(evaluatorId, version, configHash, metadataHash);
    }

    /// @notice Permanently marks a version in the caller's evaluator as deprecated.
    /// @dev The ID is derived from msg.sender, so another owner's evaluator cannot be targeted.
    /// An absent caller-derived evaluator reverts EvaluatorNotFound; an invalid version reverts
    /// VersionNotFound; a second deprecation reverts AlreadyDeprecated. No historical hash is changed.
    /// @param salt The caller's evaluator salt.
    /// @param version The existing version number to deprecate, starting at one.
    /// @param reasonHash An optional reason hash emitted but not stored; zero is permitted.
    function deprecateVersion(bytes32 salt, uint32 version, bytes32 reasonHash) external {
        bytes32 evaluatorId = evaluatorIdFor(msg.sender, salt);
        Evaluator memory evaluator = _evaluators[evaluatorId];
        if (evaluator.owner == address(0)) revert EvaluatorNotFound();
        if (version == 0 || version > evaluator.versionCount) revert VersionNotFound();

        Version storage record = _versions[evaluatorId][version];
        if (record.deprecated) revert AlreadyDeprecated();

        record.deprecated = true;
        emit VersionDeprecated(evaluatorId, version, reasonHash);
    }

    /// @notice Computes an evaluator ID without requiring a registration.
    /// @dev Uses keccak256(abi.encode(owner, salt)), not packed encoding; makes no external call.
    /// @param owner The address whose namespace is being identified.
    /// @param salt The owner's chosen namespace salt.
    /// @return evaluatorId The deterministic evaluator ID.
    function evaluatorIdFor(address owner, bytes32 salt) public pure returns (bytes32 evaluatorId) {
        return keccak256(abi.encode(owner, salt));
    }

    /// @notice Reads evaluator ownership, creation time and current version count.
    /// @param evaluatorId The evaluator ID to look up.
    /// @return owner The permanent owner, or address(0) if the evaluator is unknown.
    /// @return createdAt The first publication's block timestamp, or zero if unknown.
    /// @return versionCount The number of published versions, or zero if unknown.
    function getEvaluator(bytes32 evaluatorId)
        external
        view
        returns (address owner, uint64 createdAt, uint32 versionCount)
    {
        Evaluator memory evaluator = _evaluators[evaluatorId];
        return (evaluator.owner, evaluator.createdAt, evaluator.versionCount);
    }

    /// @notice Reads an existing version, including versions marked deprecated.
    /// @dev Reverts VersionNotFound for version zero or a number above the evaluator's count,
    /// including all version requests for an unknown evaluator.
    /// @param evaluatorId The evaluator ID to look up.
    /// @param version The version number, starting at one.
    /// @return configHash The immutable registered configuration hash.
    /// @return metadataHash The immutable optional metadata hash, which may be zero.
    /// @return registeredAt The immutable block timestamp at publication.
    /// @return deprecated Whether the owner has permanently deprecated this version.
    function getVersion(bytes32 evaluatorId, uint32 version)
        external
        view
        returns (bytes32 configHash, bytes32 metadataHash, uint64 registeredAt, bool deprecated)
    {
        if (version == 0 || version > _evaluators[evaluatorId].versionCount) revert VersionNotFound();
        Version storage record = _versions[evaluatorId][version];
        return (record.configHash, record.metadataHash, record.registeredAt, record.deprecated);
    }

    /// @notice Looks up the version assigned to a config hash, including deprecated versions.
    /// @param evaluatorId The evaluator ID to look up.
    /// @param configHash The configuration hash to find.
    /// @return version The registered version number, or zero if no matching registration exists.
    function versionOf(bytes32 evaluatorId, bytes32 configHash) external view returns (uint32 version) {
        return _versionByHash[evaluatorId][configHash];
    }
}
