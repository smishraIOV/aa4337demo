// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockERC20} from "./MockERC20.sol";

/// @dev Demo swap: pulls `amount` from msg.sender, then mints `amount` back (1:1) so `transferFrom` path is exercised.
contract MockSwap {
    IERC20 public immutable token;

    constructor(IERC20 token_) {
        token = token_;
    }

    function swapExactIn(uint256 amount) external {
        require(token.transferFrom(msg.sender, address(this), amount), "transferFrom");
        MockERC20(address(token)).mint(msg.sender, amount);
    }
}
