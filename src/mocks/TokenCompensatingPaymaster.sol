// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BasePaymaster} from "account-abstraction/core/BasePaymaster.sol";
import {SIG_VALIDATION_SUCCESS} from "account-abstraction/core/Helpers.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @dev Sponsors gas from the EntryPoint deposit, then pulls ERC-20 from the sender in `postOp` to compensate.
/// The sender must approve this paymaster on `token` before `postOp` runs (e.g. first inner call in `executeBatch`).
/// Pricing: token amount = ceil(actualGasCost * tokenWeiPerGasWei / 1e18); use `1e18` for 1:1 wei gas cost to token base units.
contract TokenCompensatingPaymaster is BasePaymaster {
    IERC20 public immutable token;
    uint256 public immutable tokenWeiPerGasWei;

    /// @param _tokenWeiPerGasWei fixed-point scale for `_gasCostToTokens` (1e18 = one token wei per one wei of gas cost).
    constructor(IEntryPoint _entryPoint, IERC20 _token, uint256 _tokenWeiPerGasWei) BasePaymaster(_entryPoint) {
        require(address(_token) != address(0), "TokenCompensatingPaymaster: zero token");
        require(_tokenWeiPerGasWei != 0, "TokenCompensatingPaymaster: zero rate");
        token = _token;
        tokenWeiPerGasWei = _tokenWeiPerGasWei;
    }

    function _validatePaymasterUserOp(PackedUserOperation calldata userOp, bytes32, uint256 maxCost)
        internal
        view
        override
        returns (bytes memory context, uint256 validationData)
    {
        uint256 maxTokenCharge = _gasCostToTokens(maxCost);
        require(token.balanceOf(userOp.sender) >= maxTokenCharge, "TokenCompensatingPaymaster: balance");
        return (abi.encode(userOp.sender), SIG_VALIDATION_SUCCESS);
    }

    function _postOp(PostOpMode, bytes calldata context, uint256 actualGasCost, uint256)
        internal
        override
    {
        address sender = abi.decode(context, (address));
        uint256 charge = _gasCostToTokens(actualGasCost);
        if (charge == 0) return;
        require(token.transferFrom(sender, address(this), charge), "TokenCompensatingPaymaster: transferFrom");
    }

    function _gasCostToTokens(uint256 gasCostWei) private view returns (uint256) {
        if (gasCostWei == 0) return 0;
        return (gasCostWei * tokenWeiPerGasWei + 1e18 - 1) / 1e18;
    }
}

