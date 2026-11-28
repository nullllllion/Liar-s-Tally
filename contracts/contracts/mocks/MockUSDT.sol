// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test-only stand-in for Sepolia's "Tether USD (Mock)": 6 decimals and a public mint.
contract MockUSDT is ERC20 {
    constructor() ERC20("Tether USD (Mock)", "USDTMock") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
