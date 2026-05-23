// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseAccount} from "account-abstraction/core/BaseAccount.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockSwap} from "../src/mocks/MockSwap.sol";

library AAFlowHelpers {
    function packUint128128(uint256 high128, uint256 low128) internal pure returns (bytes32) {
        return bytes32((high128 << 128) | low128);
    }

    function paymasterStatic(address pm, uint128 validationGas, uint128 postOpGas)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encodePacked(pm, bytes16(validationGas), bytes16(postOpGas));
    }

    function buildApproveSwapBatch(address token, address paymaster, address swap, uint256 swapAmount)
        internal
        pure
        returns (bytes memory)
    {
        BaseAccount.Call[] memory calls = new BaseAccount.Call[](3);
        calls[0] = BaseAccount.Call({
            target: token,
            value: 0,
            data: abi.encodeWithSelector(IERC20.approve.selector, paymaster, type(uint256).max)
        });
        calls[1] = BaseAccount.Call({
            target: token,
            value: 0,
            data: abi.encodeWithSelector(IERC20.approve.selector, swap, swapAmount)
        });
        calls[2] = BaseAccount.Call({
            target: swap,
            value: 0,
            data: abi.encodeWithSelector(MockSwap.swapExactIn.selector, swapAmount)
        });
        return abi.encodeCall(BaseAccount.executeBatch, (calls));
    }
}
