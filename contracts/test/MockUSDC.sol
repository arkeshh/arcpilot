// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Standard 6-decimal ERC-20 used ONLY on a local anvil fork, as a stand-in for Arc's native-USDC token.
/// anvil cannot execute Arc's native-USDC precompile, so token transfers through the real token revert on a plain fork.
/// This contract is never deployed to any network.
contract MockUSDC is ERC20 {
    constructor() ERC20("Mock USDC", "mUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
