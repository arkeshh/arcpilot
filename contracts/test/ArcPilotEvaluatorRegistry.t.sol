// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {console} from "forge-std/console.sol";
import {ArcPilotEvaluatorRegistry} from "../ArcPilotEvaluatorRegistry.sol";

/// @dev Sends native value to a target via selfdestruct (the only way to force value into the registry).
contract ForceSender {
    constructor(address payable target) payable {
        selfdestruct(target);
    }
}

contract ArcPilotEvaluatorRegistryTest is Test {
    ArcPilotEvaluatorRegistry internal registry;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    bytes32 internal constant SALT = keccak256("salt-A");
    bytes32 internal constant SALT2 = keccak256("salt-B");
    bytes32 internal constant MAXB = bytes32(type(uint256).max);

    uint256 internal constant T0 = 1_700_000_000;

    event EvaluatorCreated(bytes32 indexed evaluatorId, address indexed owner, bytes32 salt);
    event VersionPublished(
        bytes32 indexed evaluatorId, uint32 indexed version, bytes32 indexed configHash, bytes32 metadataHash
    );
    event VersionDeprecated(bytes32 indexed evaluatorId, uint32 indexed version, bytes32 reasonHash);

    function setUp() public {
        vm.warp(T0);
        registry = new ArcPilotEvaluatorRegistry();
    }

    // ------------------------------------------------------------------ helpers

    function h(uint256 i) internal pure returns (bytes32) {
        return keccak256(abi.encode("cfg", i));
    }

    function m(uint256 i) internal pure returns (bytes32) {
        return keccak256(abi.encode("meta", i));
    }

    function _pub(address who, bytes32 salt, bytes32 cfg, bytes32 meta) internal returns (bytes32 id, uint32 v) {
        vm.prank(who);
        (id, v) = registry.publishVersion(salt, cfg, meta);
    }

    function _dep(address who, bytes32 salt, uint32 v, bytes32 reason) internal {
        vm.prank(who);
        registry.deprecateVersion(salt, v, reason);
    }

    function _id(address who, bytes32 salt) internal view returns (bytes32) {
        return registry.evaluatorIdFor(who, salt);
    }

    /// @dev Storage slot of _evaluators[id] (mapping at slot 0).
    function _evSlot(bytes32 id) internal pure returns (bytes32) {
        return keccak256(abi.encode(id, uint256(0)));
    }

    /// @dev First storage slot of _versions[id][version] (outer mapping at slot 1).
    function _verSlot(bytes32 id, uint32 version) internal pure returns (bytes32) {
        bytes32 inner = keccak256(abi.encode(id, uint256(1)));
        return keccak256(abi.encode(uint256(version), inner));
    }

    /// @dev Overwrites the packed uint32 versionCount (bytes 28..31 of the evaluator slot).
    function _setCount(bytes32 id, uint32 count) internal {
        bytes32 raw = vm.load(address(registry), _evSlot(id));
        bytes32 mask = bytes32(uint256(type(uint32).max) << 224);
        raw = (raw & ~mask) | bytes32(uint256(count) << 224);
        vm.store(address(registry), _evSlot(id), raw);
    }

    /// @dev Counts distinct registry storage slots written in a recorded state diff.
    function _slotsWritten(VmSafe.AccountAccess[] memory d) internal view returns (uint256 n) {
        bytes32[] memory seen = new bytes32[](64);
        for (uint256 i = 0; i < d.length; i++) {
            for (uint256 j = 0; j < d[i].storageAccesses.length; j++) {
                VmSafe.StorageAccess memory sa = d[i].storageAccesses[j];
                if (!sa.isWrite || sa.account != address(registry)) continue;
                bool dup;
                for (uint256 k = 0; k < n; k++) {
                    if (seen[k] == sa.slot) dup = true;
                }
                if (!dup) seen[n++] = sa.slot;
            }
        }
    }

    function _revertSelector(bytes memory data) internal pure returns (bytes4 sel) {
        if (data.length >= 4) {
            assembly {
                sel := mload(add(data, 32))
            }
        }
    }

    function _assertVersion(
        bytes32 id,
        uint32 v,
        bytes32 cfg,
        bytes32 meta,
        uint64 at,
        bool deprecated_
    ) internal view {
        (bytes32 c, bytes32 md, uint64 r, bool d) = registry.getVersion(id, v);
        assertEq(c, cfg, "configHash");
        assertEq(md, meta, "metadataHash");
        assertEq(r, at, "registeredAt");
        assertEq(d, deprecated_, "deprecated");
    }

    // ------------------------------------------------------------------ deployment / ids

    function test_UnknownEvaluatorReadsEmpty() public view {
        (address o, uint64 c, uint32 n) = registry.getEvaluator(bytes32(uint256(1)));
        assertEq(o, address(0));
        assertEq(c, 0);
        assertEq(n, 0);
        assertEq(registry.versionOf(bytes32(uint256(1)), h(1)), 0);
    }

    function test_EvaluatorIdFor_IsKeccakOfAbiEncode() public view {
        assertEq(registry.evaluatorIdFor(alice, SALT), keccak256(abi.encode(alice, SALT)));
        assertNotEq(registry.evaluatorIdFor(alice, SALT), keccak256(abi.encodePacked(alice, SALT)));
    }

    // ------------------------------------------------------------------ publishVersion happy path

    function test_Publish_FirstVersionCreatesEvaluator() public {
        bytes32 id = _id(alice, SALT);
        (bytes32 rid, uint32 v) = _pub(alice, SALT, h(1), m(1));
        assertEq(rid, id);
        assertEq(v, 1);
        (address o, uint64 c, uint32 n) = registry.getEvaluator(id);
        assertEq(o, alice);
        assertEq(c, T0);
        assertEq(n, 1);
        _assertVersion(id, 1, h(1), m(1), uint64(T0), false);
        assertEq(registry.versionOf(id, h(1)), 1);
    }

    function test_Publish_EmitsCreatedThenPublished() public {
        bytes32 id = _id(alice, SALT);
        vm.expectEmit(true, true, false, true, address(registry));
        emit EvaluatorCreated(id, alice, SALT);
        vm.expectEmit(true, true, true, true, address(registry));
        emit VersionPublished(id, 1, h(1), m(1));
        _pub(alice, SALT, h(1), m(1));
    }

    function test_Publish_SecondVersionEmitsOnlyVersionPublished() public {
        bytes32 id = _id(alice, SALT);
        _pub(alice, SALT, h(1), m(1));

        vm.recordLogs();
        _pub(alice, SALT, h(2), m(2));
        VmSafe.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1, "exactly one log");
        assertEq(logs[0].emitter, address(registry));
        assertEq(logs[0].topics[0], VersionPublished.selector);
        assertEq(logs[0].topics[1], id);
        assertEq(uint256(logs[0].topics[2]), 2);
        assertEq(logs[0].topics[3], h(2));
        assertEq(abi.decode(logs[0].data, (bytes32)), m(2));
    }

    function test_Publish_SequentialVersionsAndCreatedAtStable() public {
        bytes32 id = _id(alice, SALT);
        _pub(alice, SALT, h(1), m(1));
        vm.warp(T0 + 100);
        (, uint32 v2) = _pub(alice, SALT, h(2), m(2));
        vm.warp(T0 + 200);
        (, uint32 v3) = _pub(alice, SALT, h(3), m(3));
        assertEq(v2, 2);
        assertEq(v3, 3);
        (, uint64 createdAt, uint32 n) = registry.getEvaluator(id);
        assertEq(createdAt, T0, "createdAt fixed at first publish");
        assertEq(n, 3);
        _assertVersion(id, 1, h(1), m(1), uint64(T0), false);
        _assertVersion(id, 2, h(2), m(2), uint64(T0 + 100), false);
        _assertVersion(id, 3, h(3), m(3), uint64(T0 + 200), false);
    }

    function test_Publish_ZeroMetadataAllowed() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), bytes32(0));
        _assertVersion(id, 1, h(1), bytes32(0), uint64(T0), false);
    }

    function test_Publish_SameHashInTwoEvaluatorsOfSameOwner() public {
        (bytes32 a,) = _pub(alice, SALT, h(1), 0);
        (bytes32 b, uint32 v) = _pub(alice, SALT2, h(1), 0);
        assertNotEq(a, b);
        assertEq(v, 1);
        assertEq(registry.versionOf(a, h(1)), 1);
        assertEq(registry.versionOf(b, h(1)), 1);
    }

    function test_Publish_SameHashAndSaltFromTwoOwners() public {
        (bytes32 a, uint32 va) = _pub(alice, SALT, h(1), 0);
        (bytes32 b, uint32 vb) = _pub(bob, SALT, h(1), 0);
        assertNotEq(a, b);
        assertEq(va, 1);
        assertEq(vb, 1);
        (address ao,,) = registry.getEvaluator(a);
        (address bo,,) = registry.getEvaluator(b);
        assertEq(ao, alice);
        assertEq(bo, bob);
    }

    // ------------------------------------------------------------------ publishVersion reverts

    function test_RevertPublish_ZeroConfigHash() public {
        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.ZeroConfigHash.selector);
        registry.publishVersion(SALT, bytes32(0), m(1));
    }

    function test_RevertPublish_ZeroConfigHashDoesNotCreateEvaluator() public {
        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.ZeroConfigHash.selector);
        registry.publishVersion(SALT, bytes32(0), m(1));
        (address o,, uint32 n) = registry.getEvaluator(_id(alice, SALT));
        assertEq(o, address(0));
        assertEq(n, 0);
    }

    function test_RevertPublish_DuplicateHashReportsExistingVersion() public {
        _pub(alice, SALT, h(1), m(1));
        _pub(alice, SALT, h(2), m(2));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcPilotEvaluatorRegistry.ConfigAlreadyRegistered.selector, uint32(2)));
        registry.publishVersion(SALT, h(2), m(99));
        (,, uint32 n) = registry.getEvaluator(_id(alice, SALT));
        assertEq(n, 2, "count unchanged");
    }

    function test_RevertPublish_DuplicateEvenWhenDeprecated() public {
        _pub(alice, SALT, h(1), m(1));
        _dep(alice, SALT, 1, bytes32(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcPilotEvaluatorRegistry.ConfigAlreadyRegistered.selector, uint32(1)));
        registry.publishVersion(SALT, h(1), m(2));
    }

    // ------------------------------------------------------------------ deprecateVersion

    function test_Deprecate_SetsFlagOnlyAndEmits() public {
        bytes32 id = _id(alice, SALT);
        _pub(alice, SALT, h(1), m(1));
        _pub(alice, SALT, h(2), m(2));
        vm.warp(T0 + 50);

        bytes32 reason = keccak256("reason");
        vm.expectEmit(true, true, false, true, address(registry));
        emit VersionDeprecated(id, 1, reason);
        _dep(alice, SALT, 1, reason);

        _assertVersion(id, 1, h(1), m(1), uint64(T0), true);
        _assertVersion(id, 2, h(2), m(2), uint64(T0), false);
        assertEq(registry.versionOf(id, h(1)), 1, "versionOf still resolves deprecated");
        (, , uint32 n) = registry.getEvaluator(id);
        assertEq(n, 2);
    }

    function test_Deprecate_ZeroReasonAllowed() public {
        bytes32 id = _id(alice, SALT);
        _pub(alice, SALT, h(1), 0);
        vm.expectEmit(true, true, false, true, address(registry));
        emit VersionDeprecated(id, 1, bytes32(0));
        _dep(alice, SALT, 1, bytes32(0));
    }

    function test_RevertDeprecate_EvaluatorNotFound() public {
        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.EvaluatorNotFound.selector);
        registry.deprecateVersion(SALT, 1, 0);
    }

    function test_RevertDeprecate_EvaluatorCheckBeforeVersionCheck() public {
        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.EvaluatorNotFound.selector);
        registry.deprecateVersion(SALT, 0, 0);
    }

    function test_RevertDeprecate_VersionNotFound() public {
        _pub(alice, SALT, h(1), 0);
        vm.startPrank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.deprecateVersion(SALT, 0, 0);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.deprecateVersion(SALT, 2, 0);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.deprecateVersion(SALT, type(uint32).max, 0);
        vm.stopPrank();
    }

    function test_RevertDeprecate_AlreadyDeprecated() public {
        _pub(alice, SALT, h(1), 0);
        _dep(alice, SALT, 1, bytes32(0));
        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.AlreadyDeprecated.selector);
        registry.deprecateVersion(SALT, 1, keccak256("again"));
        // flag remains set
        (,,, bool d) = registry.getVersion(_id(alice, SALT), 1);
        assertTrue(d);
    }

    // ------------------------------------------------------------------ reads

    function test_RevertGetVersion_ZeroAndOutOfRange() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), 0);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.getVersion(id, 0);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.getVersion(id, 2);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.getVersion(id, type(uint32).max);
    }

    function test_RevertGetVersion_UnknownEvaluator() public {
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.getVersion(bytes32(uint256(7)), 1);
    }

    function test_VersionOf_UnknownHashIsZero() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), 0);
        assertEq(registry.versionOf(id, h(2)), 0);
        assertEq(registry.versionOf(id, bytes32(0)), 0);
    }

    // ------------------------------------------------------------------ access

    function test_Access_OtherAddressCannotDeprecate() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        vm.prank(bob);
        vm.expectRevert(ArcPilotEvaluatorRegistry.EvaluatorNotFound.selector);
        registry.deprecateVersion(SALT, 1, 0);
        _assertVersion(id, 1, h(1), m(1), uint64(T0), false);
    }

    function test_Access_OtherAddressWithSameSaltOnlyAffectsOwnEvaluator() public {
        (bytes32 aid,) = _pub(alice, SALT, h(1), m(1));
        _pub(bob, SALT, h(7), m(7)); // bob's own evaluator, same salt
        // bob targets version 1 (his own, h(7)) - alice's version 1 untouched
        _dep(bob, SALT, 1, 0);
        _assertVersion(aid, 1, h(1), m(1), uint64(T0), false);
        _assertVersion(_id(bob, SALT), 1, h(7), m(7), uint64(T0), true);
        // bob cannot reach alice's version 2 either
        _pub(alice, SALT, h(2), m(2));
        vm.prank(bob);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
        registry.deprecateVersion(SALT, 2, 0);
    }

    function test_Access_OtherAddressCannotAppendToSomeoneElsesEvaluator() public {
        bytes32 aid = _id(alice, SALT);
        _pub(alice, SALT, h(1), m(1));
        (bytes32 bid, uint32 v) = _pub(bob, SALT, h(2), m(2));
        assertNotEq(aid, bid);
        assertEq(v, 1);
        (address o,, uint32 n) = registry.getEvaluator(aid);
        assertEq(o, alice);
        assertEq(n, 1, "alice's evaluator untouched");
        assertEq(registry.versionOf(aid, h(2)), 0);
    }

    // ------------------------------------------------------------------ value handling

    function test_Value_NoFunctionAcceptsValue() public {
        vm.deal(alice, 10 ether);
        bytes[4] memory calls = [
            abi.encodeCall(registry.publishVersion, (SALT, h(1), m(1))),
            abi.encodeCall(registry.deprecateVersion, (SALT, uint32(1), bytes32(0))),
            abi.encodeCall(registry.evaluatorIdFor, (alice, SALT)),
            abi.encodeCall(registry.versionOf, (bytes32(uint256(1)), h(1)))
        ];
        for (uint256 i = 0; i < calls.length; i++) {
            vm.prank(alice);
            (bool ok,) = address(registry).call{value: 1}(calls[i]);
            assertFalse(ok, "value call must revert");
        }
        vm.prank(alice);
        (bool ok2,) = address(registry).call{value: 1}(abi.encodeCall(registry.getEvaluator, (bytes32(0))));
        assertFalse(ok2);
        vm.prank(alice);
        (bool ok3,) = address(registry).call{value: 1}(abi.encodeCall(registry.getVersion, (bytes32(0), 1)));
        assertFalse(ok3);
        assertEq(address(registry).balance, 0);
        assertEq(alice.balance, 10 ether);
    }

    function test_Value_DirectSendReverts() public {
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        (bool ok,) = address(registry).call{value: 1 wei}("");
        assertFalse(ok, "plain send must revert (no receive)");
        vm.prank(alice);
        (ok,) = address(registry).call{value: 1 wei}(hex"deadbeef");
        assertFalse(ok, "send with unknown selector must revert (no fallback)");
        vm.prank(alice);
        (ok,) = address(registry).call(hex"deadbeef");
        assertFalse(ok, "unknown selector without value must revert");
        vm.prank(alice);
        (ok,) = address(registry).call("");
        assertFalse(ok, "empty call must revert");
        assertEq(address(registry).balance, 0);
    }

    function test_Value_BalanceStaysZeroAcrossUse() public {
        assertEq(address(registry).balance, 0);
        _pub(alice, SALT, h(1), m(1));
        _dep(alice, SALT, 1, 0);
        assertEq(address(registry).balance, 0);
    }

    function test_Value_ForcedSendDoesNotAffectBehaviour() public {
        new ForceSender{value: 1 ether}(payable(address(registry)));
        assertEq(address(registry).balance, 1 ether);
        (bytes32 id, uint32 v) = _pub(alice, SALT, h(1), m(1));
        assertEq(v, 1);
        _dep(alice, SALT, 1, 0);
        _assertVersion(id, 1, h(1), m(1), uint64(T0), true);
        assertEq(address(registry).balance, 1 ether, "forced value is inert");
    }

    // ------------------------------------------------------------------ boundary: version counter

    function test_Boundary_VersionCounterMax() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        _setCount(id, type(uint32).max - 1);
        (,, uint32 n0) = registry.getEvaluator(id);
        assertEq(n0, type(uint32).max - 1, "vm.store hit the packed versionCount");
        (address o0, uint64 c0,) = registry.getEvaluator(id);
        assertEq(o0, alice, "owner untouched by store");
        assertEq(c0, T0, "createdAt untouched by store");

        vm.expectEmit(true, true, true, true, address(registry));
        emit VersionPublished(id, type(uint32).max, h(2), m(2));
        (, uint32 v) = _pub(alice, SALT, h(2), m(2));
        assertEq(v, type(uint32).max);
        (,, uint32 n1) = registry.getEvaluator(id);
        assertEq(n1, type(uint32).max);
        _assertVersion(id, type(uint32).max, h(2), m(2), uint64(T0), false);
        assertEq(registry.versionOf(id, h(2)), type(uint32).max);
    }

    function test_Boundary_VersionLimitReachedWritesNothing() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        _setCount(id, type(uint32).max - 1);
        _pub(alice, SALT, h(2), m(2));
        bytes32 evRaw = vm.load(address(registry), _evSlot(id));

        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.VersionLimitReached.selector);
        registry.publishVersion(SALT, h(3), m(3));

        // low-level: failing call performs zero storage writes
        vm.startStateDiffRecording();
        vm.prank(alice);
        (bool ok, bytes memory data) =
            address(registry).call(abi.encodeCall(registry.publishVersion, (SALT, h(3), m(3))));
        VmSafe.AccountAccess[] memory d = vm.stopAndReturnStateDiff();
        assertFalse(ok);
        assertEq(_revertSelector(data), ArcPilotEvaluatorRegistry.VersionLimitReached.selector);
        assertEq(_slotsWritten(d), 0, "no slots written by failing call");

        assertEq(vm.load(address(registry), _evSlot(id)), evRaw, "evaluator slot unchanged");
        assertEq(registry.versionOf(id, h(3)), 0, "hash not recorded");
        (,, uint32 n) = registry.getEvaluator(id);
        assertEq(n, type(uint32).max);
    }

    function test_Boundary_DuplicateCheckPrecedesVersionLimit() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        _setCount(id, type(uint32).max - 1);
        _pub(alice, SALT, h(2), m(2));
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(ArcPilotEvaluatorRegistry.ConfigAlreadyRegistered.selector, type(uint32).max)
        );
        registry.publishVersion(SALT, h(2), m(9));
    }

    function test_Boundary_DeprecateAtMaxVersion() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        _setCount(id, type(uint32).max - 1);
        _pub(alice, SALT, h(2), m(2));
        _dep(alice, SALT, type(uint32).max, bytes32(0));
        _assertVersion(id, type(uint32).max, h(2), m(2), uint64(T0), true);
    }

    // ------------------------------------------------------------------ boundary: version 0 / out of range

    function test_Boundary_VersionZeroAndOutOfRange() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), 0);
        _pub(alice, SALT, h(2), 0);
        uint32[3] memory bad = [uint32(0), 3, type(uint32).max];
        for (uint256 i = 0; i < bad.length; i++) {
            vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
            registry.getVersion(id, bad[i]);
            vm.prank(alice);
            vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
            registry.deprecateVersion(SALT, bad[i], 0);
        }
    }

    // ------------------------------------------------------------------ boundary: timestamps

    function test_Boundary_TimestampUint64Max() public {
        vm.warp(type(uint64).max);
        (bytes32 id, uint32 v) = _pub(alice, SALT, h(1), m(1));
        assertEq(v, 1);
        (, uint64 createdAt,) = registry.getEvaluator(id);
        assertEq(createdAt, type(uint64).max);
        _assertVersion(id, 1, h(1), m(1), type(uint64).max, false);
    }

    function test_Boundary_TimestampAboveUint64MaxReverts() public {
        vm.warp(uint256(type(uint64).max) + 1);
        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.TimestampOutOfRange.selector);
        registry.publishVersion(SALT, h(1), m(1));
        (address o,, uint32 n) = registry.getEvaluator(_id(alice, SALT));
        assertEq(o, address(0));
        assertEq(n, 0);
    }

    function test_Boundary_TimestampOutOfRangeDoesNotBlockDeprecate() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        vm.warp(uint256(type(uint64).max) + 1);
        _dep(alice, SALT, 1, 0);
        _assertVersion(id, 1, h(1), m(1), uint64(T0), true);
    }

    // ------------------------------------------------------------------ boundary: hashes and salts

    function test_Boundary_MaxConfigHashWorks() public {
        (bytes32 id,) = _pub(alice, SALT, MAXB, MAXB);
        _assertVersion(id, 1, MAXB, MAXB, uint64(T0), false);
        assertEq(registry.versionOf(id, MAXB), 1);
    }

    function test_Boundary_SaltsGiveDistinctIds() public {
        bytes32[3] memory salts = [bytes32(0), MAXB, keccak256("x")];
        bytes32[3] memory ids;
        for (uint256 i = 0; i < 3; i++) {
            (ids[i],) = _pub(alice, salts[i], h(1), 0);
            assertEq(ids[i], _id(alice, salts[i]));
            (, , uint32 n) = registry.getEvaluator(ids[i]);
            assertEq(n, 1);
        }
        assertNotEq(ids[0], ids[1]);
        assertNotEq(ids[0], ids[2]);
        assertNotEq(ids[1], ids[2]);
        assertNotEq(_id(bob, bytes32(0)), ids[0]);
        assertNotEq(_id(bob, MAXB), ids[1]);
    }

    // ------------------------------------------------------------------ many versions

    function test_Many_ThousandVersionsKeepEarlierRecordsUnchanged() public {
        bytes32 id = _id(alice, SALT);
        for (uint256 i = 1; i <= 1000; i++) {
            vm.warp(T0 + i * 7);
            bytes32 meta = i % 2 == 0 ? bytes32(0) : m(i);
            (, uint32 v) = _pub(alice, SALT, h(i), meta);
            assertEq(v, i);
            if (i % 100 == 0) _verifyRange(id, i);
        }
        (address o, uint64 c, uint32 n) = registry.getEvaluator(id);
        assertEq(o, alice);
        assertEq(c, T0 + 7);
        assertEq(n, 1000);

        // deprecate a spread, then re-verify everything else is unchanged
        for (uint256 i = 3; i <= 1000; i += 97) {
            _dep(alice, SALT, uint32(i), bytes32(i));
        }
        for (uint256 i = 1; i <= 1000; i++) {
            bool dep = i >= 3 && (i - 3) % 97 == 0;
            _assertVersion(id, uint32(i), h(i), i % 2 == 0 ? bytes32(0) : m(i), uint64(T0 + i * 7), dep);
            assertEq(registry.versionOf(id, h(i)), i);
        }
    }

    function _verifyRange(bytes32 id, uint256 upTo) internal view {
        for (uint256 j = 1; j <= upTo; j++) {
            (bytes32 c, bytes32 md, uint64 r, bool d) = registry.getVersion(id, uint32(j));
            assertEq(c, h(j));
            assertEq(md, j % 2 == 0 ? bytes32(0) : m(j));
            assertEq(r, T0 + j * 7);
            assertFalse(d);
        }
    }

    // ------------------------------------------------------------------ fuzz

    function testFuzz_ManyVersionsEarlierRecordsUnchanged(bytes32 salt, uint256 seed, uint8 countRaw) public {
        uint256 n = bound(countRaw, 1, 120);
        bytes32 id = _id(alice, salt);
        for (uint256 i = 1; i <= n; i++) {
            vm.warp(T0 + i);
            _pub(alice, salt, keccak256(abi.encode(seed, i)), keccak256(abi.encode(i, seed)));
        }
        (,, uint32 count) = registry.getEvaluator(id);
        assertEq(count, n, "versionCount equals successful publishes");
        for (uint256 i = 1; i <= n; i++) {
            _assertVersion(id, uint32(i), keccak256(abi.encode(seed, i)), keccak256(abi.encode(i, seed)), uint64(T0 + i), false);
            assertEq(registry.versionOf(id, keccak256(abi.encode(seed, i))), i, "versionOf inverts getVersion");
        }
    }

    function testFuzz_IdIsFunctionOfOwnerAndSaltOnly(address a, address b, bytes32 s1, bytes32 s2) public view {
        bytes32 ida = registry.evaluatorIdFor(a, s1);
        assertEq(ida, registry.evaluatorIdFor(a, s1));
        if (a != b || s1 != s2) assertNotEq(ida, registry.evaluatorIdFor(b, s2));
        else assertEq(ida, registry.evaluatorIdFor(b, s2));
    }

    function testFuzz_TwoOwnersSameSaltNeverCollide(address a, address b, bytes32 salt, bytes32 cfg) public {
        vm.assume(uint160(a) > 0xffff && uint160(b) > 0xffff && a != b);
        vm.assume(a != address(vm) && b != address(vm) && cfg != bytes32(0));
        (bytes32 ia, uint32 va) = _pub(a, salt, cfg, 0);
        (bytes32 ib, uint32 vb) = _pub(b, salt, cfg, 0);
        assertNotEq(ia, ib);
        assertEq(va, 1);
        assertEq(vb, 1);
        (address oa,,) = registry.getEvaluator(ia);
        (address ob,,) = registry.getEvaluator(ib);
        assertEq(oa, a);
        assertEq(ob, b);
    }

    function testFuzz_PublishStoresInputsExactly(bytes32 salt, bytes32 cfg, bytes32 meta, uint64 ts) public {
        vm.assume(cfg != bytes32(0));
        vm.warp(ts);
        (bytes32 id, uint32 v) = _pub(alice, salt, cfg, meta);
        assertEq(v, 1);
        _assertVersion(id, 1, cfg, meta, ts, false);
        (, uint64 createdAt,) = registry.getEvaluator(id);
        assertEq(createdAt, ts);
    }

    function testFuzz_TimestampAboveUint64Reverts(uint256 ts) public {
        ts = bound(ts, uint256(type(uint64).max) + 1, type(uint256).max);
        vm.warp(ts);
        vm.prank(alice);
        vm.expectRevert(ArcPilotEvaluatorRegistry.TimestampOutOfRange.selector);
        registry.publishVersion(SALT, h(1), 0);
    }

    function testFuzz_DeprecateAffectsOnlyTarget(uint8 nRaw, uint8 kRaw) public {
        uint256 n = bound(nRaw, 1, 40);
        uint32 k = uint32(bound(kRaw, 1, n));
        bytes32 id = _id(alice, SALT);
        for (uint256 i = 1; i <= n; i++) _pub(alice, SALT, h(i), m(i));
        _dep(alice, SALT, k, bytes32(0));
        for (uint256 i = 1; i <= n; i++) {
            _assertVersion(id, uint32(i), h(i), m(i), uint64(T0), i == k);
        }
    }

    function testFuzz_NonOwnerCannotDeprecate(address stranger, uint32 version) public {
        vm.assume(stranger != alice && uint160(stranger) > 0xffff && stranger != address(vm));
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        vm.prank(stranger);
        vm.expectRevert(ArcPilotEvaluatorRegistry.EvaluatorNotFound.selector);
        registry.deprecateVersion(SALT, version, 0);
        _assertVersion(id, 1, h(1), m(1), uint64(T0), false);
    }

    function testFuzz_ForeignVersionReadsNeverExceedCount(uint32 version) public {
        (bytes32 id,) = _pub(alice, SALT, h(1), 0);
        _pub(alice, SALT, h(2), 0);
        if (version == 0 || version > 2) {
            vm.expectRevert(ArcPilotEvaluatorRegistry.VersionNotFound.selector);
            registry.getVersion(id, version);
        } else {
            (bytes32 c,,,) = registry.getVersion(id, version);
            assertEq(c, h(version));
        }
    }

    // ------------------------------------------------------------------ storage slots written per call

    function _wrote(VmSafe.AccountAccess[] memory d, bytes32 slot) internal view returns (bool) {
        for (uint256 i = 0; i < d.length; i++) {
            for (uint256 j = 0; j < d[i].storageAccesses.length; j++) {
                VmSafe.StorageAccess memory sa = d[i].storageAccesses[j];
                if (sa.isWrite && sa.account == address(registry) && sa.slot == slot) return true;
            }
        }
        return false;
    }

    function _recordPublish(address who, bytes32 salt, bytes32 cfg, bytes32 meta)
        internal
        returns (VmSafe.AccountAccess[] memory d)
    {
        vm.startStateDiffRecording();
        _pub(who, salt, cfg, meta);
        d = vm.stopAndReturnStateDiff();
    }

    function test_Storage_FirstPublishWritesFiveExpectedSlots() public {
        bytes32 id = _id(alice, SALT);
        VmSafe.AccountAccess[] memory d = _recordPublish(alice, SALT, h(1), m(1));
        uint256 n = _slotsWritten(d);
        console.log("slots written, first publish:", n);
        assertEq(n, 5, "1 evaluator + 3 version + 1 hash-index slots");
        bytes32 base = _verSlot(id, 1);
        assertTrue(_wrote(d, _evSlot(id)), "evaluator slot");
        assertTrue(_wrote(d, base), "version slot 0");
        assertTrue(_wrote(d, bytes32(uint256(base) + 1)), "version slot 1");
        assertTrue(_wrote(d, bytes32(uint256(base) + 2)), "version slot 2");
        bytes32 idx = keccak256(abi.encode(h(1), keccak256(abi.encode(id, uint256(2)))));
        assertTrue(_wrote(d, idx), "hash index slot");
    }

    function test_Storage_SecondPublishWritesFiveSlots() public {
        _pub(alice, SALT, h(1), m(1));
        uint256 n = _slotsWritten(_recordPublish(alice, SALT, h(2), m(2)));
        console.log("slots written, second publish:", n);
        assertEq(n, 5);
    }

    function test_Storage_DeprecateWritesOneSlot() public {
        bytes32 id = _id(alice, SALT);
        _pub(alice, SALT, h(1), m(1));
        vm.startStateDiffRecording();
        _dep(alice, SALT, 1, bytes32(0));
        VmSafe.AccountAccess[] memory d = vm.stopAndReturnStateDiff();
        uint256 n = _slotsWritten(d);
        console.log("slots written, deprecate:", n);
        assertEq(n, 1);
        assertTrue(_wrote(d, bytes32(uint256(_verSlot(id, 1)) + 2)), "only the registeredAt/deprecated slot");
    }

    function test_Storage_FailingCallsAndReadsWriteNothing() public {
        _pub(alice, SALT, h(1), m(1));
        bytes[8] memory calls = [
            abi.encodeCall(registry.publishVersion, (SALT, bytes32(0), m(1))), // ZeroConfigHash
            abi.encodeCall(registry.publishVersion, (SALT, h(1), m(1))), // duplicate
            abi.encodeCall(registry.deprecateVersion, (SALT2, uint32(1), bytes32(0))), // EvaluatorNotFound
            abi.encodeCall(registry.deprecateVersion, (SALT, uint32(9), bytes32(0))), // VersionNotFound
            abi.encodeCall(registry.getEvaluator, (_id(alice, SALT))),
            abi.encodeCall(registry.getVersion, (_id(alice, SALT), uint32(1))),
            abi.encodeCall(registry.versionOf, (_id(alice, SALT), h(1))),
            abi.encodeCall(registry.evaluatorIdFor, (alice, SALT))
        ];
        for (uint256 i = 0; i < calls.length; i++) {
            vm.startStateDiffRecording();
            vm.prank(alice);
            (bool ignored,) = address(registry).call(calls[i]);
            ignored;
            assertEq(_slotsWritten(vm.stopAndReturnStateDiff()), 0, "no writes");
        }
        // already-deprecated
        _dep(alice, SALT, 1, 0);
        vm.startStateDiffRecording();
        vm.prank(alice);
        (bool ok,) = address(registry).call(abi.encodeCall(registry.deprecateVersion, (SALT, uint32(1), bytes32(0))));
        assertFalse(ok);
        assertEq(_slotsWritten(vm.stopAndReturnStateDiff()), 0);
    }

    // ------------------------------------------------------------------ gas benchmarks

    /// @dev Tolerance for "publish gas is flat": 1% of the second-publish cost.
    uint256 internal constant TOL_BPS = 100;

    function _gasPublish(address who, bytes32 salt, bytes32 cfg, bytes32 meta) internal returns (uint256 used) {
        ArcPilotEvaluatorRegistry r = registry;
        vm.cool(address(r));
        vm.prank(who);
        uint256 g = gasleft();
        r.publishVersion(salt, cfg, meta);
        used = g - gasleft();
    }

    function _gasDeprecate(address who, bytes32 salt, uint32 v) internal returns (uint256 used) {
        ArcPilotEvaluatorRegistry r = registry;
        vm.cool(address(r));
        vm.prank(who);
        uint256 g = gasleft();
        r.deprecateVersion(salt, v, bytes32(uint256(1)));
        used = g - gasleft();
    }

    function _fill(address who, bytes32 salt, uint256 from, uint256 to) internal {
        for (uint256 i = from; i <= to; i++) _pub(who, salt, h(i), m(i));
    }

    function _assertFlat(string memory label, uint256 got, uint256 base) internal pure {
        _assertFlatBps(label, got, base, TOL_BPS);
    }

    function _assertFlatBps(string memory label, uint256 got, uint256 base, uint256 bps) internal pure {
        uint256 diff = got > base ? got - base : base - got;
        assertLe(diff * 10_000, base * bps, label);
    }

    function test_Gas_PublishDoesNotGrowWithVersionCount() public {
        uint256 g1 = _gasPublish(alice, SALT, h(1), m(1));
        uint256 g2 = _gasPublish(alice, SALT, h(2), m(2));
        _fill(alice, SALT, 3, 9);
        uint256 g10 = _gasPublish(alice, SALT, h(10), m(10));
        _fill(alice, SALT, 11, 99);
        uint256 g100 = _gasPublish(alice, SALT, h(100), m(100));
        _fill(alice, SALT, 101, 999);
        uint256 g1000 = _gasPublish(alice, SALT, h(1000), m(1000));

        // last version before the limit: evaluator with count forced to max-1, publish yields version max
        bytes32 id2 = _id(alice, SALT2);
        _pub(alice, SALT2, h(1), m(1));
        _setCount(id2, type(uint32).max - 1);
        uint256 gLast = _gasPublish(alice, SALT2, h(2), m(2));
        (,, uint32 n) = registry.getEvaluator(id2);
        assertEq(n, type(uint32).max);

        console.log("GAS publish #1 (new evaluator):", g1);
        console.log("GAS publish #2:", g2);
        console.log("GAS publish #10:", g10);
        console.log("GAS publish #100:", g100);
        console.log("GAS publish #1000:", g1000);
        console.log("GAS publish #uint32.max (last before limit):", gLast);
        console.log("GAS tolerance (bps of publish #2):", TOL_BPS);

        assertGt(g1, g2, "creating an evaluator costs more than appending");
        _assertFlat("#10 vs #2", g10, g2);
        _assertFlat("#100 vs #2", g100, g2);
        _assertFlat("#1000 vs #2", g1000, g2);
        _assertFlat("#max vs #2", gLast, g2);
    }

    function test_Gas_RevertedPublishAtLimit() public {
        (bytes32 id,) = _pub(alice, SALT, h(1), m(1));
        _setCount(id, type(uint32).max - 1);
        _pub(alice, SALT, h(2), m(2));
        ArcPilotEvaluatorRegistry r = registry;
        vm.cool(address(r));
        vm.prank(alice);
        uint256 g = gasleft();
        try r.publishVersion(SALT, h(3), 0) {
            fail();
        } catch {}
        g -= gasleft();
        console.log("GAS publish reverting VersionLimitReached:", g);
        // ~5.9k normally; ~28k under --gas-report tracing (cold-access accounting). Still far below a real publish.
        assertLt(g, 40_000, "limit revert is cheap and writes nothing");
    }

    function test_Gas_DeprecateAndReads() public {
        _fill(alice, SALT, 1, 1000);
        bytes32 id = _id(alice, SALT);

        uint256 d1 = _gasDeprecate(alice, SALT, 1);
        uint256 d500 = _gasDeprecate(alice, SALT, 500);
        uint256 d1000 = _gasDeprecate(alice, SALT, 1000);
        console.log("GAS deprecate v1:", d1);
        console.log("GAS deprecate v500:", d500);
        console.log("GAS deprecate v1000:", d1000);
        // v500 vs v1000 are both "later" calls: strict tolerance. v1 is the first call in the test and gets a
        // wider 10% band, because `forge test --gas-report` (tracing mode) adds a one-off first-call cost.
        _assertFlat("deprecate v1000 vs v500", d1000, d500);
        _assertFlatBps("deprecate v500 vs v1", d500, d1, 1000);

        ArcPilotEvaluatorRegistry r = registry;
        vm.cool(address(r));
        uint256 g = gasleft();
        r.getEvaluator(id);
        uint256 rEval = g - gasleft();

        vm.cool(address(r));
        g = gasleft();
        r.getVersion(id, 1);
        uint256 rVer1 = g - gasleft();

        vm.cool(address(r));
        g = gasleft();
        r.getVersion(id, 1000);
        uint256 rVer1000 = g - gasleft();

        vm.cool(address(r));
        g = gasleft();
        r.versionOf(id, h(1));
        uint256 rOf1 = g - gasleft();

        vm.cool(address(r));
        g = gasleft();
        r.versionOf(id, h(1000));
        uint256 rOf1000 = g - gasleft();

        vm.cool(address(r));
        g = gasleft();
        r.evaluatorIdFor(alice, SALT);
        uint256 rId = g - gasleft();

        console.log("GAS getEvaluator:", rEval);
        console.log("GAS getVersion v1:", rVer1);
        console.log("GAS getVersion v1000:", rVer1000);
        console.log("GAS versionOf (hash 1):", rOf1);
        console.log("GAS versionOf (hash 1000):", rOf1000);
        console.log("GAS evaluatorIdFor:", rId);

        _assertFlat("getVersion v1000 vs v1", rVer1000, rVer1);
        _assertFlat("versionOf h1000 vs h1", rOf1000, rOf1);
    }
}
