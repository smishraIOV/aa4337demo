// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {EntryPoint} from "account-abstraction/core/EntryPoint.sol";
import {TokenCompensatingPaymaster} from "../src/mocks/TokenCompensatingPaymaster.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwap} from "../src/mocks/MockSwap.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TestSimple7702Delegate} from "./TestSimple7702Delegate.sol";
import {AAFlowHelpers} from "./AAFlowHelpers.sol";

/// @dev ERC-4337 v0.8 + EIP-7702: EOA delegates to Simple7702Account, same approve/swap/paymaster batch as AAV08Flow.
contract AA7702FlowTest is Test {
    bytes2 internal constant INITCODE_EIP7702_MARKER = 0x7702;

    EntryPoint internal entryPoint;
    TestSimple7702Delegate internal delegate;
    TokenCompensatingPaymaster internal paymaster;
    MockERC20 internal token;
    MockSwap internal swap;
    address internal owner;
    uint256 internal ownerKey = 0xA11CE;

    function setUp() public {
        owner = vm.addr(ownerKey);
        entryPoint = new EntryPoint();
        delegate = new TestSimple7702Delegate(IEntryPoint(address(entryPoint)));
        token = new MockERC20();
        swap = new MockSwap(IERC20(address(token)));
        paymaster = new TokenCompensatingPaymaster(IEntryPoint(address(entryPoint)), IERC20(address(token)), 1e18);

        _apply7702Delegation(owner, address(delegate), ownerKey);

        token.mint(owner, 100 ether);
        vm.deal(address(paymaster), 200 ether);
        paymaster.deposit{value: 100 ether}();
        vm.deal(address(this), 50 ether);
    }

    function userOpHashExternal(PackedUserOperation calldata userOp) external view returns (bytes32) {
        return entryPoint.getUserOpHash(userOp);
    }

  /// @dev Faithful EIP-7702: sign and attach delegation, then broadcast from the EOA to set code.
    function _apply7702Delegation(address eoa, address delegateImpl, uint256 eoaKey) internal {
        vm.startBroadcast(eoaKey);
        Vm.SignedDelegation memory sig = vm.signDelegation(delegateImpl, eoaKey);
        vm.attachDelegation(sig);
        (bool ok,) = eoa.call("");
        require(ok, "7702 delegation tx failed");
        vm.stopBroadcast();
        assertEq(eoa.code.length, 23, "EOA should have 7702 delegate code");
    }

    function test_handleOps_executeBatch_approveAndSwap_withPaymaster() public {
        bytes memory callData = AAFlowHelpers.buildApproveSwapBatch(
            address(token), address(paymaster), address(swap), 1 ether
        );

        uint256 pmTokBefore = token.balanceOf(address(paymaster));
        uint256 acctTokBefore = token.balanceOf(owner);

        uint256 nonce = entryPoint.getNonce(owner, 0);
        PackedUserOperation memory userOp = PackedUserOperation({
            sender: owner,
            nonce: nonce,
            initCode: abi.encodePacked(INITCODE_EIP7702_MARKER),
            callData: callData,
            accountGasLimits: AAFlowHelpers.packUint128128(800_000, 2_000_000),
            preVerificationGas: 250_000,
            gasFees: AAFlowHelpers.packUint128128(1 gwei, 100 gwei),
            paymasterAndData: AAFlowHelpers.paymasterStatic(address(paymaster), 400_000, 150_000),
            signature: ""
        });

        bytes32 hash = this.userOpHashExternal(userOp);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerKey, hash);
        userOp.signature = abi.encodePacked(r, s, v);

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = userOp;

        address payable beneficiary = payable(address(0xB00));

        uint256 balBefore = beneficiary.balance;
        entryPoint.handleOps(ops, beneficiary);
        uint256 balAfter = beneficiary.balance;

        assertGt(balAfter, balBefore, "beneficiary should receive gas refund");
        assertEq(token.allowance(owner, address(swap)), 0, "allowance consumed by swap");
        assertGt(token.balanceOf(address(paymaster)), pmTokBefore, "paymaster should receive token compensation");
        assertLt(token.balanceOf(owner), acctTokBefore, "account should pay tokens to paymaster");
        assertEq(
            acctTokBefore - token.balanceOf(owner),
            token.balanceOf(address(paymaster)) - pmTokBefore,
            "token delta account == token delta paymaster"
        );
    }
}
