// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwap} from "../src/mocks/MockSwap.sol";
import {TokenCompensatingPaymaster} from "../src/mocks/TokenCompensatingPaymaster.sol";

/// @dev Deploy MockERC20, MockSwap, and TokenCompensatingPaymaster on Anvil after EntryPoint + factory exist.
/// Writes `cache/anvil-demo-addresses.json` for `client/send-rundler-demo.mjs` (see readme).
contract DeployAnvilDemo is Script {
    address internal constant DEFAULT_ENTRY_POINT = 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108;

    function run() external {
        address ep = vm.envOr("ENTRY_POINT", DEFAULT_ENTRY_POINT);
        vm.startBroadcast();
        MockERC20 token = new MockERC20();
        MockSwap swap = new MockSwap(IERC20(address(token)));
        TokenCompensatingPaymaster paymaster =
            new TokenCompensatingPaymaster(IEntryPoint(ep), IERC20(address(token)), 1e18);
        vm.deal(address(paymaster), 20 ether);
        paymaster.deposit{value: 10 ether}();
        vm.stopBroadcast();

        string memory obj = "anvil_demo_addresses";
        vm.serializeAddress(obj, "token", address(token));
        vm.serializeAddress(obj, "swap", address(swap));
        string memory jsonOut = vm.serializeAddress(obj, "paymaster", address(paymaster));
        string memory path = string.concat(vm.projectRoot(), "/cache/anvil-demo-addresses.json");
        vm.writeJson(jsonOut, path);
        console2.log("Wrote", path);
        console2.log("token", address(token));
        console2.log("swap", address(swap));
        console2.log("paymaster", address(paymaster));
    }
}
