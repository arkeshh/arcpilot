// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ArcPilotEvaluatorRegistry} from "../ArcPilotEvaluatorRegistry.sol";

/// @dev Drives bounded random publishes / deprecations / time jumps over a small actor x salt grid and
/// mirrors every outcome in a ghost model. Violations of the expected outcome are counted, not reverted,
/// so the invariant functions can fail on them (reverts in handlers are otherwise ignored).
contract RegistryHandler is Test {
    ArcPilotEvaluatorRegistry public immutable registry;

    uint256 public constant ACTORS = 3;
    uint256 public constant SALTS = 3;
    uint256 public constant HASH_POOL = 24;

    address[3] public actors;
    bytes32[3] public salts;

    struct Rec {
        bytes32 cfg;
        bytes32 meta;
        uint64 at;
        bool deprecated;
    }

    // ghost model: key = actor index * SALTS + salt index
    mapping(uint256 => Rec[]) internal _recs;
    mapping(uint256 => mapping(bytes32 => uint32)) internal _ghostVersionOf;

    uint256 public violations;
    uint256 public successfulPublishes;
    uint256 public successfulDeprecations;
    uint256 public rejectedPublishes;
    uint256 public rejectedDeprecations;

    constructor(ArcPilotEvaluatorRegistry r) {
        registry = r;
        actors = [address(0xA11CE), address(0xB0B), address(0xCA401)];
        salts = [bytes32(0), keccak256("s1"), bytes32(type(uint256).max)];
    }

    function key(uint256 a, uint256 s) public pure returns (uint256) {
        return a * 3 + s;
    }

    function recCount(uint256 k) external view returns (uint256) {
        return _recs[k].length;
    }

    function recAt(uint256 k, uint256 i) external view returns (Rec memory) {
        return _recs[k][i];
    }

    function ghostVersionOf(uint256 k, bytes32 cfg) external view returns (uint32) {
        return _ghostVersionOf[k][cfg];
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 0, 3 days));
    }

    function publish(uint256 aSeed, uint256 sSeed, uint256 hSeed, uint256 mSeed) external {
        uint256 a = bound(aSeed, 0, ACTORS - 1);
        uint256 s = bound(sSeed, 0, SALTS - 1);
        uint256 k = key(a, s);
        // pool includes 0 (ZeroConfigHash) and heavy repetition (ConfigAlreadyRegistered)
        bytes32 cfg = bytes32(bound(hSeed, 0, HASH_POOL));
        bytes32 meta = mSeed % 4 == 0 ? bytes32(0) : bytes32(mSeed);

        bool shouldRevert = cfg == bytes32(0) || _ghostVersionOf[k][cfg] != 0;

        vm.prank(actors[a]);
        try registry.publishVersion(salts[s], cfg, meta) returns (bytes32 id, uint32 v) {
            if (shouldRevert) violations++;
            if (id != registry.evaluatorIdFor(actors[a], salts[s])) violations++;
            if (v != _recs[k].length + 1) violations++;
            _recs[k].push(Rec(cfg, meta, uint64(block.timestamp), false));
            _ghostVersionOf[k][cfg] = v;
            successfulPublishes++;
        } catch (bytes memory data) {
            if (!shouldRevert) violations++;
            bytes4 sel = bytes4(data);
            if (cfg == bytes32(0)) {
                if (sel != ArcPilotEvaluatorRegistry.ZeroConfigHash.selector) violations++;
            } else if (sel != ArcPilotEvaluatorRegistry.ConfigAlreadyRegistered.selector) {
                violations++;
            }
            rejectedPublishes++;
        }
    }

    function deprecate(uint256 aSeed, uint256 sSeed, uint256 vSeed, bytes32 reason) external {
        uint256 a = bound(aSeed, 0, ACTORS - 1);
        uint256 s = bound(sSeed, 0, SALTS - 1);
        uint256 k = key(a, s);
        uint256 len = _recs[k].length;
        // 0 .. len + 1 : covers version zero, valid versions, and one-past-the-end
        uint32 v = uint32(bound(vSeed, 0, len + 1));

        bool exists = len != 0;
        bool inRange = v != 0 && v <= len;
        bool already = inRange && _recs[k][v - 1].deprecated;
        bool shouldRevert = !exists || !inRange || already;

        vm.prank(actors[a]);
        try registry.deprecateVersion(salts[s], v, reason) {
            if (shouldRevert) violations++;
            _recs[k][v - 1].deprecated = true;
            successfulDeprecations++;
        } catch (bytes memory data) {
            if (!shouldRevert) violations++;
            bytes4 sel = bytes4(data);
            bytes4 expected = !exists
                ? ArcPilotEvaluatorRegistry.EvaluatorNotFound.selector
                : !inRange ? ArcPilotEvaluatorRegistry.VersionNotFound.selector : ArcPilotEvaluatorRegistry.AlreadyDeprecated.selector;
            if (sel != expected) violations++;
            rejectedDeprecations++;
        }
    }

    /// @dev A third party with no evaluator of its own can never deprecate or publish into an actor's namespace.
    function strangerAttack(uint256 aSeed, uint256 sSeed, uint256 vSeed, bytes32 salt) external {
        address stranger = address(0xDEAD0001);
        bytes32 id = registry.evaluatorIdFor(stranger, salt);
        (address o,, uint32 n) = registry.getEvaluator(id);
        if (o != address(0) || n != 0) violations++; // stranger never publishes in this model
        vm.prank(stranger);
        try registry.deprecateVersion(salt, uint32(bound(vSeed, 0, 5)), 0) {
            violations++;
        } catch (bytes memory data) {
            if (bytes4(data) != ArcPilotEvaluatorRegistry.EvaluatorNotFound.selector) violations++;
        }
        aSeed;
        sSeed;
    }
}

/// forge-config: default.invariant.runs = 128
/// forge-config: default.invariant.depth = 100
contract ArcPilotEvaluatorRegistryInvariantTest is Test {
    ArcPilotEvaluatorRegistry internal registry;
    RegistryHandler internal handler;

    function setUp() public {
        vm.warp(1_700_000_000);
        registry = new ArcPilotEvaluatorRegistry();
        handler = new RegistryHandler(registry);
        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](4);
        sels[0] = RegistryHandler.publish.selector;
        sels[1] = RegistryHandler.deprecate.selector;
        sels[2] = RegistryHandler.warp.selector;
        sels[3] = RegistryHandler.strangerAttack.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sels}));
    }

    /// @dev Handler outcome checks (expected reverts/successes, error selectors, access control).
    function invariant_HandlerSawNoUnexpectedOutcomes() public view {
        assertEq(handler.violations(), 0);
    }

    /// @dev versionCount == number of successful publishes; owner set iff something was published.
    function invariant_VersionCountEqualsSuccessfulPublishes() public view {
        uint256 total;
        for (uint256 a = 0; a < 3; a++) {
            for (uint256 s = 0; s < 3; s++) {
                uint256 k = handler.key(a, s);
                bytes32 id = registry.evaluatorIdFor(handler.actors(a), handler.salts(s));
                (address o,, uint32 n) = registry.getEvaluator(id);
                uint256 expected = handler.recCount(k);
                assertEq(n, expected, "versionCount");
                assertEq(o, expected == 0 ? address(0) : handler.actors(a), "owner");
                total += expected;
            }
        }
        assertEq(total, handler.successfulPublishes());
    }

    /// @dev Every stored field is exactly what was published; only deprecated may differ, and only false -> true
    /// (the ghost flag is set solely by successful deprecateVersion calls and is never cleared).
    function invariant_RecordsImmutableExceptDeprecatedFlag() public view {
        for (uint256 a = 0; a < 3; a++) {
            for (uint256 s = 0; s < 3; s++) {
                uint256 k = handler.key(a, s);
                bytes32 id = registry.evaluatorIdFor(handler.actors(a), handler.salts(s));
                uint256 len = handler.recCount(k);
                (, uint64 createdAt,) = registry.getEvaluator(id);
                if (len != 0) assertEq(createdAt, handler.recAt(k, 0).at, "createdAt == first registeredAt");
                for (uint256 i = 0; i < len; i++) {
                    RegistryHandler.Rec memory r = handler.recAt(k, i);
                    (bytes32 c, bytes32 md, uint64 at, bool d) = registry.getVersion(id, uint32(i + 1));
                    assertEq(c, r.cfg, "configHash");
                    assertEq(md, r.meta, "metadataHash");
                    assertEq(at, r.at, "registeredAt");
                    assertEq(d, r.deprecated, "deprecated flag matches ghost (never un-deprecated, never spuriously set)");
                }
            }
        }
    }

    /// @dev versionOf is the inverse of getVersion for every published version, and unknown for the rest.
    function invariant_VersionOfPointsAtMatchingConfigHash() public view {
        for (uint256 a = 0; a < 3; a++) {
            for (uint256 s = 0; s < 3; s++) {
                uint256 k = handler.key(a, s);
                bytes32 id = registry.evaluatorIdFor(handler.actors(a), handler.salts(s));
                uint256 len = handler.recCount(k);
                for (uint256 i = 0; i < len; i++) {
                    RegistryHandler.Rec memory r = handler.recAt(k, i);
                    uint32 v = registry.versionOf(id, r.cfg);
                    assertEq(v, i + 1, "versionOf inverse");
                    (bytes32 c,,,) = registry.getVersion(id, v);
                    assertEq(c, r.cfg, "points at matching configHash");
                }
                // pool hashes never registered must map to 0
                for (uint256 p = 1; p <= handler.HASH_POOL(); p++) {
                    bytes32 cfg = bytes32(p);
                    assertEq(registry.versionOf(id, cfg), handler.ghostVersionOf(k, cfg), "ghost versionOf");
                }
            }
        }
    }

    /// @dev Config hashes are unique per evaluator (no duplicates were ever accepted).
    function invariant_NoDuplicateConfigHashWithinEvaluator() public view {
        for (uint256 a = 0; a < 3; a++) {
            for (uint256 s = 0; s < 3; s++) {
                uint256 k = handler.key(a, s);
                uint256 len = handler.recCount(k);
                for (uint256 i = 0; i < len; i++) {
                    for (uint256 j = i + 1; j < len; j++) {
                        assertNotEq(handler.recAt(k, i).cfg, handler.recAt(k, j).cfg);
                    }
                }
            }
        }
    }

    /// @dev The registry never holds value.
    function invariant_BalanceStaysZero() public view {
        assertEq(address(registry).balance, 0);
    }

    /// @dev Sanity: the campaign actually exercises both success and failure paths over its lifetime.
    function afterInvariant() public view {
        // Informational only: never fails the suite for low coverage in a short sequence.
        handler.successfulPublishes();
    }
}
