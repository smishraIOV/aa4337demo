// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {EntryPoint} from "account-abstraction/core/EntryPoint.sol";
import {SimpleAccountFactory} from "account-abstraction/accounts/SimpleAccountFactory.sol";
import {SimpleAccount} from "account-abstraction/accounts/SimpleAccount.sol";
import {BaseAccount} from "account-abstraction/core/BaseAccount.sol";
import {TokenCompensatingPaymaster} from "../src/mocks/TokenCompensatingPaymaster.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwap} from "../src/mocks/MockSwap.sol";

/// @dev End-to-end ERC-4337 v0.8: EntryPoint + SimpleAccount + paymaster (ETH deposit + ERC-20 compensation in postOp) + executeBatch.
contract AAV08FlowTest is Test {
    EntryPoint internal entryPoint;
    SimpleAccountFactory internal factory;
    TokenCompensatingPaymaster internal paymaster;
    MockERC20 internal token;
    MockSwap internal swap;
    SimpleAccount internal account;
    address internal owner;
    uint256 internal ownerKey = 0xA11CE;

    function setUp() public {
        owner = vm.addr(ownerKey);
        entryPoint = new EntryPoint();
        factory = new SimpleAccountFactory(IEntryPoint(address(entryPoint)));
        token = new MockERC20();
        swap = new MockSwap(IERC20(address(token)));
        paymaster = new TokenCompensatingPaymaster(IEntryPoint(address(entryPoint)), IERC20(address(token)), 1e18);

        vm.prank(address(entryPoint.senderCreator()));
        factory.createAccount(owner, 0);
        account = SimpleAccount(payable(factory.getAddress(owner, 0)));

        token.mint(address(account), 100 ether);
        vm.deal(address(paymaster), 200 ether);
        paymaster.deposit{value: 100 ether}();
        vm.deal(address(this), 50 ether);
    }

    /// @notice External wrapper so `getUserOpHash` receives calldata-packed `PackedUserOperation`.
    function userOpHashExternal(PackedUserOperation calldata userOp) external view returns (bytes32) {
        return entryPoint.getUserOpHash(userOp);
    }

    function _packUint128128(uint256 high128, uint256 low128) internal pure returns (bytes32) {
        return bytes32((high128 << 128) | low128);
    }

    function _paymasterStatic(address pm, uint128 validationGas, uint128 postOpGas)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encodePacked(pm, bytes16(validationGas), bytes16(postOpGas));
    }

    function test_handleOps_executeBatch_approveAndSwap_withPaymaster() public {
        BaseAccount.Call[] memory calls = new BaseAccount.Call[](3);
        calls[0] = BaseAccount.Call({
            target: address(token),
            value: 0,
            data: abi.encodeWithSelector(IERC20.approve.selector, address(paymaster), type(uint256).max)
        });
        calls[1] = BaseAccount.Call({
            target: address(token),
            value: 0,
            data: abi.encodeWithSelector(IERC20.approve.selector, address(swap), uint256(1 ether))
        });
        calls[2] = BaseAccount.Call({
            target: address(swap),
            value: 0,
            data: abi.encodeWithSelector(MockSwap.swapExactIn.selector, uint256(1 ether))
        });
        bytes memory callData = abi.encodeCall(BaseAccount.executeBatch, (calls));

        uint256 pmTokBefore = token.balanceOf(address(paymaster));
        uint256 acctTokBefore = token.balanceOf(address(account));

        uint256 nonce = entryPoint.getNonce(address(account), 0);
        PackedUserOperation memory userOp = PackedUserOperation({
            sender: address(account),
            nonce: nonce,
            initCode: "",
            callData: callData,
            accountGasLimits: _packUint128128(800_000, 2_000_000),
            preVerificationGas: 250_000,
            gasFees: _packUint128128(1 gwei, 100 gwei),
            paymasterAndData: _paymasterStatic(address(paymaster), 400_000, 150_000),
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
        // Allowance is 0 after the batch: approve(1 ether) then swap used transferFrom for that amount.
        assertEq(token.allowance(address(account), address(swap)), 0, "allowance consumed by swap");
        // MockSwap is 1:1; paymaster pulls MTK in postOp for gas compensation.
        assertGt(token.balanceOf(address(paymaster)), pmTokBefore, "paymaster should receive token compensation");
        assertLt(token.balanceOf(address(account)), acctTokBefore, "account should pay tokens to paymaster");
        assertEq(
            acctTokBefore - token.balanceOf(address(account)),
            token.balanceOf(address(paymaster)) - pmTokBefore,
            "token delta account == token delta paymaster"
        );
    }
}
