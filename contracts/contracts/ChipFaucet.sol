// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

interface IMintableERC20 {
    function mint(address to, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
}

interface IConfidentialWrapper {
    function wrap(address to, uint256 amount) external returns (bytes32);
}

/**
 * @title ChipFaucet
 * @notice One transaction gives a player confidential test tokens. It mints the public mock underlying (anyone can
 * mint it on Sepolia) to itself and wraps it straight to the caller. This replaces a mint, approve, wrap sequence.
 * @dev Testnet convenience only. Holds no funds between calls.
 */
contract ChipFaucet {
    IMintableERC20 public immutable underlying;
    IConfidentialWrapper public immutable wrapper;
    uint256 public immutable amount;
    uint256 public constant COOLDOWN = 1 hours;

    mapping(address account => uint256 timestamp) public lastDrip;

    event Dripped(address indexed to, uint256 amount);

    error CoolingDown(uint256 availableAt);

    constructor(IMintableERC20 underlying_, IConfidentialWrapper wrapper_, uint256 amount_) {
        underlying = underlying_;
        wrapper = wrapper_;
        amount = amount_;
        underlying_.approve(address(wrapper_), type(uint256).max);
    }

    function drip() external {
        uint256 last = lastDrip[msg.sender];
        if (last != 0 && block.timestamp < last + COOLDOWN) revert CoolingDown(last + COOLDOWN);
        lastDrip[msg.sender] = block.timestamp;
        underlying.mint(address(this), amount);
        wrapper.wrap(msg.sender, amount);
        emit Dripped(msg.sender, amount);
    }
}
