// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {Simple7702Account} from "account-abstraction/accounts/Simple7702Account.sol";

/// @dev Deploy Simple7702Account delegate only; merge into existing demo addresses json when present.
contract Deploy7702Delegate is Script {
    using stdJson for string;

    function run() external {
        vm.startBroadcast();
        Simple7702Account delegate = new Simple7702Account();
        vm.stopBroadcast();

        string memory defaultPath = string.concat(vm.projectRoot(), "/cache/demo-addresses.json");
        string memory path = vm.envOr("DEMO_ADDRESSES_JSON", defaultPath);
        string memory obj = "demo_addresses";
        string memory jsonOut;

        if (vm.exists(path)) {
            string memory existing = vm.readFile(path);
            jsonOut = vm.serializeAddress(obj, "token", existing.readAddress(".token"));
            jsonOut = vm.serializeAddress(obj, "swap", existing.readAddress(".swap"));
            jsonOut = vm.serializeAddress(obj, "paymaster", existing.readAddress(".paymaster"));
            jsonOut = vm.serializeAddress(obj, "simple7702Delegate", address(delegate));
        } else {
            jsonOut = vm.serializeAddress(obj, "simple7702Delegate", address(delegate));
        }

        vm.writeJson(jsonOut, path);
        console2.log("Wrote", path);
        console2.log("simple7702Delegate", address(delegate));
    }
}
