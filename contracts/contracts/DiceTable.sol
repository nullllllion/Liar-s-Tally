// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint32, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

/**
 * @title DiceTable
 * @notice Confidential Liar's Dice on the Zama Protocol.
 *
 * Every die is an encrypted value that only its owner can decrypt. A challenge counts the matching dice across all
 * hands under FHE and reveals only the verdict (or the exact count, if the table chose that), which anyone finalizes
 * onchain with the threshold-KMS decryption proof. No hand is ever opened.
 *
 * Money is an ERC-7984 confidential token (cUSDT on Sepolia). Buy-ins arrive encrypted, so the contract cannot know in
 * plaintext whether a buy-in really moved. Each seat therefore keeps an encrypted paid flag and only the AND of all
 * flags is publicly decrypted before the first roll. If anyone underpaid, the table is cancelled and refunded.
 *
 * @dev Immutable and ownerless. There is no admin path that can read, grant or alter dice.
 */
contract DiceTable is ZamaEthereumConfig, IERC7984Receiver {
    uint8 public constant MAX_PLAYERS = 6;
    uint8 public constant MAX_DICE = 5;
    uint32 public constant MIN_TURN_TIMEOUT = 30;
    uint32 public constant MAX_TURN_TIMEOUT = 1 days;
    /// @notice How long a pending public decryption may stay unanswered before anyone can abandon the table.
    uint32 public constant DECRYPTION_TIMEOUT = 1 hours;

    enum Phase {
        None,
        Open,
        PaymentCheck,
        Bidding,
        Revealing,
        Finished,
        Cancelled
    }

    struct Config {
        uint64 buyIn; // in token base units, 0 = free table
        uint8 maxPlayers; // 2..6, the table starts by itself when full
        uint8 dicePerPlayer; // 1..5
        uint32 turnTimeout; // seconds a player has to act
        bool onesWild; // ones count as any face and cannot be bid
        bool revealCount; // reveal the exact count instead of only the verdict
    }

    struct Table {
        Config cfg;
        Phase phase;
        uint8 round;
        uint8 turn; // seat whose move it is
        uint8 bidder; // seat of the current bid
        uint8 challenger; // seat that called the current challenge
        uint8 bidQuantity; // 0 = no bid yet this round
        uint8 bidFace; // 1..6
        uint8 activePlayers;
        uint64 deadline; // turn deadline, or decryption deadline while a reveal is pending
        uint64 createdBlock; // lets frontends fetch a table's history without scanning the whole chain
        address creator;
        address winner;
        bytes32 pending; // handle waiting for public decryption
        euint64 pot;
    }

    struct Seat {
        address player;
        uint8 dice;
        ebool paid;
        euint64 contribution;
        euint8[MAX_DICE] hand; // die values 0..5 mean faces 1..6
    }

    /// @notice Read-only snapshot of a table for frontends and bots.
    struct TableView {
        Config cfg;
        Phase phase;
        uint8 round;
        uint8 turn;
        uint8 bidder;
        uint8 challenger;
        uint8 bidQuantity;
        uint8 bidFace;
        uint8 activePlayers;
        uint64 deadline;
        uint64 createdBlock;
        address creator;
        address winner;
        bytes32 pending;
        address[] players;
        uint8[] dice;
    }

    IERC7984 public immutable token;
    uint256 public tableCount;

    mapping(uint256 tableId => Table table) private _tables;
    mapping(uint256 tableId => Seat[] seats) private _seats;
    mapping(uint256 tableId => mapping(address player => uint8 seatPlusOne)) private _seatOf;

    event TableCreated(uint256 indexed tableId, address indexed creator, Config cfg);
    event PlayerJoined(uint256 indexed tableId, address indexed player, uint8 seat);
    event PlayerLeft(uint256 indexed tableId, address indexed player);
    event PaymentCheckRequested(uint256 indexed tableId, bytes32 allPaidHandle);
    event PaymentChecked(uint256 indexed tableId, bool allPaid);
    event GameStarted(uint256 indexed tableId, uint8 players);
    event RoundStarted(uint256 indexed tableId, uint8 round, uint8 starter);
    event DiceRolled(uint256 indexed tableId, uint8 round, address indexed player, bytes32[] handles);
    event BidPlaced(uint256 indexed tableId, uint8 round, uint8 seat, uint8 quantity, uint8 face);
    event ChallengeMade(
        uint256 indexed tableId,
        uint8 round,
        uint8 challenger,
        uint8 bidder,
        uint8 quantity,
        uint8 face,
        bytes32 resultHandle
    );
    event ChallengeResolved(uint256 indexed tableId, uint8 round, bool bidStands, uint8 revealed, uint8 loser);
    event TurnTimedOut(uint256 indexed tableId, uint8 round, uint8 seat);
    event PlayerEliminated(uint256 indexed tableId, address indexed player, uint8 seat);
    event GameFinished(uint256 indexed tableId, address indexed winner);
    event TableCancelled(uint256 indexed tableId);

    error InvalidConfig();
    error UnknownTable();
    error WrongPhase(Phase expected, Phase actual);
    error NotFreeTable();
    error NotStakedTable();
    error OnlyToken();
    error AlreadySeated();
    error NotSeated();
    error NotEnoughPlayers();
    error NotYourTurn();
    error InvalidBid();
    error NoBidToChallenge();
    error DeadlineNotReached();

    constructor(IERC7984 token_) {
        token = token_;
    }

    // ───────────────────────────── table lifecycle ─────────────────────────────

    function createTable(Config calldata cfg) external returns (uint256 tableId) {
        if (
            cfg.maxPlayers < 2 ||
            cfg.maxPlayers > MAX_PLAYERS ||
            cfg.dicePerPlayer == 0 ||
            cfg.dicePerPlayer > MAX_DICE ||
            cfg.turnTimeout < MIN_TURN_TIMEOUT ||
            cfg.turnTimeout > MAX_TURN_TIMEOUT ||
            (cfg.buyIn != 0 && address(token) == address(0))
        ) revert InvalidConfig();

        tableId = ++tableCount;
        Table storage t = _tables[tableId];
        t.cfg = cfg;
        t.phase = Phase.Open;
        t.createdBlock = uint64(block.number);
        t.creator = msg.sender;
        emit TableCreated(tableId, msg.sender, cfg);
    }

    /// @notice Sit at a free table. The table starts by itself once it is full.
    function joinFree(uint256 tableId) external {
        Table storage t = _table(tableId);
        if (t.cfg.buyIn != 0) revert NotFreeTable();
        _addSeat(tableId, t, msg.sender);
        _startIfFull(tableId, t);
    }

    /**
     * @notice Staked join for humans: call `token.confidentialTransferAndCall(this, encBuyIn, proof, abi.encode(id))`.
     * @dev The token may deliver an encrypted 0 if the sender's balance is short. The returned flag tells the token to
     * refund anything that is not exactly the buy-in, and the flag is kept for the aggregate check at start.
     */
    function onConfidentialTransferReceived(
        address,
        address from,
        euint64 amount,
        bytes calldata data
    ) external returns (ebool) {
        if (msg.sender != address(token)) revert OnlyToken();
        uint256 tableId = abi.decode(data, (uint256));
        Table storage t = _table(tableId);
        if (t.cfg.buyIn == 0) revert NotStakedTable();

        ebool ok = FHE.eq(amount, t.cfg.buyIn);
        _addStakedSeat(tableId, t, from, ok, FHE.select(ok, amount, FHE.asEuint64(0)));
        FHE.allowTransient(ok, msg.sender);
        _startIfFull(tableId, t);
        return ok;
    }

    /**
     * @notice Staked join for accounts that made this contract an operator on the token (used by bots, which then
     * never need to encrypt). Pulls exactly the buy-in and books whatever actually moved.
     */
    function joinWithOperator(uint256 tableId) external {
        Table storage t = _table(tableId);
        if (t.cfg.buyIn == 0) revert NotStakedTable();
        _requireCanSeat(tableId, t, msg.sender);

        euint64 want = FHE.asEuint64(t.cfg.buyIn);
        FHE.allowTransient(want, address(token));
        euint64 got = token.confidentialTransferFrom(msg.sender, address(this), want);
        _addStakedSeat(tableId, t, msg.sender, FHE.eq(got, t.cfg.buyIn), got);
        _startIfFull(tableId, t);
    }

    /// @notice Leave a table that has not started. Staked seats get their contribution back.
    function leave(uint256 tableId) external {
        Table storage t = _table(tableId);
        _requirePhase(t, Phase.Open);
        uint8 idx = _seatIndex(tableId, msg.sender);
        Seat[] storage seats = _seats[tableId];

        if (t.cfg.buyIn != 0) {
            euint64 c = seats[idx].contribution;
            t.pot = FHE.sub(t.pot, c);
            FHE.allowThis(t.pot);
            _pay(msg.sender, c);
        }

        uint256 last = seats.length - 1;
        if (idx != last) {
            seats[idx] = seats[last];
            _seatOf[tableId][seats[idx].player] = idx + 1;
        }
        seats.pop();
        delete _seatOf[tableId][msg.sender];
        emit PlayerLeft(tableId, msg.sender);
    }

    /// @notice Any seated player can start once at least two players sit.
    function start(uint256 tableId) external {
        Table storage t = _table(tableId);
        _requirePhase(t, Phase.Open);
        _seatIndex(tableId, msg.sender);
        if (_seats[tableId].length < 2) revert NotEnoughPlayers();
        _start(tableId, t);
    }

    /// @notice Finalize the staked-table payment check with the KMS proof. Anyone can call it.
    function finalizePayment(uint256 tableId, bool allPaid, bytes calldata decryptionProof) external {
        Table storage t = _table(tableId);
        _requirePhase(t, Phase.PaymentCheck);
        _checkProof(t.pending, abi.encode(allPaid), decryptionProof);
        t.pending = bytes32(0);
        emit PaymentChecked(tableId, allPaid);
        if (allPaid) _beginGame(tableId, t);
        else _cancel(tableId, t);
    }

    // ───────────────────────────── play ─────────────────────────────

    /// @notice Raise the bid: higher quantity, or same quantity with a higher face. Faces are 1..6.
    function bid(uint256 tableId, uint8 quantity, uint8 face) external {
        Table storage t = _table(tableId);
        _requirePhase(t, Phase.Bidding);
        _requireTurn(tableId, t);
        if (!isValidRaise(t.cfg.onesWild, totalDice(tableId), t.bidQuantity, t.bidFace, quantity, face)) {
            revert InvalidBid();
        }

        t.bidQuantity = quantity;
        t.bidFace = face;
        t.bidder = t.turn;
        emit BidPlaced(tableId, t.round, t.turn, quantity, face);
        t.turn = _nextActive(tableId, t.turn);
        t.deadline = uint64(block.timestamp) + t.cfg.turnTimeout;
    }

    /**
     * @notice Call the current bid a lie. The count of matching dice is computed under FHE over every die in play, and
     * only the verdict (or the count) is made publicly decryptable. Nobody's dice are opened.
     */
    function challenge(uint256 tableId) external {
        Table storage t = _table(tableId);
        _requirePhase(t, Phase.Bidding);
        _requireTurn(tableId, t);
        if (t.bidQuantity == 0) revert NoBidToChallenge();

        euint8 count = _countMatches(tableId, t.bidFace - 1, t.cfg.onesWild);
        bytes32 result;
        if (t.cfg.revealCount) {
            FHE.allowThis(count);
            FHE.makePubliclyDecryptable(count);
            result = euint8.unwrap(count);
        } else {
            ebool stands = FHE.ge(count, t.bidQuantity);
            FHE.allowThis(stands);
            FHE.makePubliclyDecryptable(stands);
            result = ebool.unwrap(stands);
        }

        t.pending = result;
        t.challenger = t.turn;
        t.phase = Phase.Revealing;
        t.deadline = uint64(block.timestamp) + DECRYPTION_TIMEOUT;
        emit ChallengeMade(tableId, t.round, t.turn, t.bidder, t.bidQuantity, t.bidFace, result);
    }

    /**
     * @notice Settle a challenge with the public decryption and its KMS proof. Anyone can call it.
     * @param revealed The verdict as 0 or 1, or the exact count on tables with `revealCount`.
     */
    function resolve(uint256 tableId, uint8 revealed, bytes calldata decryptionProof) external {
        Table storage t = _table(tableId);
        _requirePhase(t, Phase.Revealing);
        _checkProof(t.pending, abi.encode(revealed), decryptionProof);
        t.pending = bytes32(0);

        bool stands = t.cfg.revealCount ? revealed >= t.bidQuantity : revealed == 1;
        uint8 loser = stands ? t.challenger : t.bidder;
        Seat storage s = _seats[tableId][loser];
        s.dice -= 1;
        emit ChallengeResolved(tableId, t.round, stands, revealed, loser);

        if (s.dice == 0) _eliminate(tableId, t, loser);
        if (t.activePlayers == 1) return _finish(tableId, t);
        _newRound(tableId, t, s.dice > 0 ? loser : _nextActive(tableId, loser));
    }

    /// @notice If the player to move lets the turn clock run out, anyone can eliminate them. A new round is rolled.
    function claimTimeout(uint256 tableId) external {
        Table storage t = _table(tableId);
        _requirePhase(t, Phase.Bidding);
        if (block.timestamp <= t.deadline) revert DeadlineNotReached();

        uint8 absent = t.turn;
        emit TurnTimedOut(tableId, t.round, absent);
        _seats[tableId][absent].dice = 0;
        _eliminate(tableId, t, absent);
        if (t.activePlayers == 1) return _finish(tableId, t);
        _newRound(tableId, t, _nextActive(tableId, absent));
    }

    /// @notice If a public decryption never arrives, anyone can void the table after the timeout. Everyone is refunded.
    function abandon(uint256 tableId) external {
        Table storage t = _table(tableId);
        if (t.phase != Phase.PaymentCheck && t.phase != Phase.Revealing) revert WrongPhase(Phase.Revealing, t.phase);
        if (block.timestamp <= t.deadline) revert DeadlineNotReached();
        _cancel(tableId, t);
    }

    // ───────────────────────────── views ─────────────────────────────

    function isValidRaise(
        bool onesWild,
        uint256 diceInPlay,
        uint8 prevQuantity,
        uint8 prevFace,
        uint8 quantity,
        uint8 face
    ) public pure returns (bool) {
        if (face < (onesWild ? 2 : 1) || face > 6 || quantity == 0 || quantity > diceInPlay) return false;
        if (prevQuantity == 0) return true;
        return quantity > prevQuantity || (quantity == prevQuantity && face > prevFace);
    }

    function getTable(uint256 tableId) external view returns (TableView memory v) {
        Table storage t = _tables[tableId];
        Seat[] storage seats = _seats[tableId];
        v.cfg = t.cfg;
        v.phase = t.phase;
        v.round = t.round;
        v.turn = t.turn;
        v.bidder = t.bidder;
        v.challenger = t.challenger;
        v.bidQuantity = t.bidQuantity;
        v.bidFace = t.bidFace;
        v.activePlayers = t.activePlayers;
        v.deadline = t.deadline;
        v.createdBlock = t.createdBlock;
        v.creator = t.creator;
        v.winner = t.winner;
        v.pending = t.pending;
        v.players = new address[](seats.length);
        v.dice = new uint8[](seats.length);
        for (uint256 i = 0; i < seats.length; i++) {
            v.players[i] = seats[i].player;
            v.dice[i] = seats[i].dice;
        }
    }

    /// @notice Handles of a player's dice in play. Only that player can decrypt them.
    function diceOf(uint256 tableId, address player) external view returns (euint8[] memory hand) {
        Seat storage s = _seats[tableId][_seatIndex(tableId, player)];
        hand = new euint8[](s.dice);
        for (uint256 i = 0; i < s.dice; i++) hand[i] = s.hand[i];
    }

    function seatOf(uint256 tableId, address player) external view returns (bool seated, uint8 seat) {
        uint8 plusOne = _seatOf[tableId][player];
        return (plusOne != 0, plusOne == 0 ? 0 : plusOne - 1);
    }

    function totalDice(uint256 tableId) public view returns (uint256 n) {
        Seat[] storage seats = _seats[tableId];
        for (uint256 i = 0; i < seats.length; i++) n += seats[i].dice;
    }

    function potHandle(uint256 tableId) external view returns (bytes32) {
        return euint64.unwrap(_tables[tableId].pot);
    }

    // ───────────────────────────── internals ─────────────────────────────

    /// @dev Uniform 30-bit random value scaled to 0..5. Distance from uniform about 1.2e-9.
    function _rollDie() private returns (euint8) {
        euint32 r = FHE.randEuint32(uint32(1) << 30);
        return FHE.asEuint8(FHE.shr(FHE.mul(r, uint32(3)), uint8(29)));
    }

    /// @dev Same operations for every die in play whatever the hidden values are, so the op trace leaks nothing.
    function _countMatches(uint256 tableId, uint8 dieValue, bool onesWild) private returns (euint8) {
        Seat[] storage seats = _seats[tableId];
        euint8[] memory matches = new euint8[](totalDice(tableId));
        euint8[] memory targets;
        if (onesWild) {
            targets = new euint8[](2);
            targets[0] = FHE.asEuint8(0);
            targets[1] = FHE.asEuint8(dieValue);
        }
        uint256 k;
        for (uint256 i = 0; i < seats.length; i++) {
            Seat storage s = seats[i];
            for (uint256 d = 0; d < s.dice; d++) {
                ebool m = onesWild ? FHE.isIn(s.hand[d], targets) : FHE.eq(s.hand[d], dieValue);
                matches[k++] = FHE.asEuint8(m);
            }
        }
        return FHE.sum(matches);
    }

    function _start(uint256 tableId, Table storage t) private {
        if (t.cfg.buyIn == 0) return _beginGame(tableId, t);

        Seat[] storage seats = _seats[tableId];
        ebool allPaid = seats[0].paid;
        for (uint256 i = 1; i < seats.length; i++) allPaid = FHE.and(allPaid, seats[i].paid);
        FHE.allowThis(allPaid);
        FHE.makePubliclyDecryptable(allPaid);
        t.pending = ebool.unwrap(allPaid);
        t.phase = Phase.PaymentCheck;
        t.deadline = uint64(block.timestamp) + DECRYPTION_TIMEOUT;
        emit PaymentCheckRequested(tableId, t.pending);
    }

    function _startIfFull(uint256 tableId, Table storage t) private {
        if (_seats[tableId].length == t.cfg.maxPlayers) _start(tableId, t);
    }

    function _beginGame(uint256 tableId, Table storage t) private {
        Seat[] storage seats = _seats[tableId];
        for (uint256 i = 0; i < seats.length; i++) seats[i].dice = t.cfg.dicePerPlayer;
        t.activePlayers = uint8(seats.length);
        emit GameStarted(tableId, uint8(seats.length));
        _newRound(tableId, t, 0);
    }

    /// @dev Rolls every die in play at once, inside the tx that locks the round, and grants each die to its owner only.
    function _newRound(uint256 tableId, Table storage t, uint8 starter) private {
        t.round += 1;
        t.bidQuantity = 0;
        t.bidFace = 0;
        t.turn = starter;
        t.phase = Phase.Bidding;
        t.deadline = uint64(block.timestamp) + t.cfg.turnTimeout;

        Seat[] storage seats = _seats[tableId];
        for (uint256 i = 0; i < seats.length; i++) {
            Seat storage s = seats[i];
            if (s.dice == 0) continue;
            bytes32[] memory handles = new bytes32[](s.dice);
            for (uint256 d = 0; d < s.dice; d++) {
                euint8 die = _rollDie();
                FHE.allowThis(die);
                FHE.allow(die, s.player);
                s.hand[d] = die;
                handles[d] = euint8.unwrap(die);
            }
            emit DiceRolled(tableId, t.round, s.player, handles);
        }
        emit RoundStarted(tableId, t.round, starter);
    }

    function _eliminate(uint256 tableId, Table storage t, uint8 seat) private {
        t.activePlayers -= 1;
        emit PlayerEliminated(tableId, _seats[tableId][seat].player, seat);
    }

    function _finish(uint256 tableId, Table storage t) private {
        Seat[] storage seats = _seats[tableId];
        address winner;
        for (uint256 i = 0; i < seats.length; i++) {
            if (seats[i].dice > 0) winner = seats[i].player;
        }
        t.phase = Phase.Finished;
        t.winner = winner;
        emit GameFinished(tableId, winner);
        if (t.cfg.buyIn != 0) _pay(winner, t.pot);
    }

    function _cancel(uint256 tableId, Table storage t) private {
        t.phase = Phase.Cancelled;
        t.pending = bytes32(0);
        emit TableCancelled(tableId);
        if (t.cfg.buyIn == 0) return;
        Seat[] storage seats = _seats[tableId];
        for (uint256 i = 0; i < seats.length; i++) _pay(seats[i].player, seats[i].contribution);
    }

    function _pay(address to, euint64 amount) private {
        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(to, amount);
    }

    function _addSeat(uint256 tableId, Table storage t, address player) private returns (Seat storage s) {
        _requireCanSeat(tableId, t, player);
        Seat[] storage seats = _seats[tableId];
        s = seats.push();
        s.player = player;
        _seatOf[tableId][player] = uint8(seats.length);
        emit PlayerJoined(tableId, player, uint8(seats.length - 1));
    }

    function _addStakedSeat(uint256 tableId, Table storage t, address player, ebool ok, euint64 kept) private {
        Seat storage s = _addSeat(tableId, t, player);
        s.paid = ok;
        s.contribution = kept;
        t.pot = FHE.add(t.pot, kept);
        FHE.allowThis(ok);
        FHE.allowThis(kept);
        FHE.allowThis(t.pot);
    }

    /// @dev A table is never full while Open: the join that fills it also starts it.
    function _requireCanSeat(uint256 tableId, Table storage t, address player) private view {
        _requirePhase(t, Phase.Open);
        if (_seatOf[tableId][player] != 0) revert AlreadySeated();
    }

    function _checkProof(bytes32 handle, bytes memory cleartexts, bytes calldata proof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = handle;
        FHE.checkSignatures(handles, cleartexts, proof);
    }

    function _nextActive(uint256 tableId, uint8 from) private view returns (uint8) {
        Seat[] storage seats = _seats[tableId];
        uint256 n = seats.length;
        for (uint256 step = 1; step <= n; step++) {
            uint8 idx = uint8((from + step) % n);
            if (seats[idx].dice > 0) return idx;
        }
        return from;
    }

    function _table(uint256 tableId) private view returns (Table storage t) {
        t = _tables[tableId];
        if (t.phase == Phase.None) revert UnknownTable();
    }

    function _seatIndex(uint256 tableId, address player) private view returns (uint8) {
        uint8 plusOne = _seatOf[tableId][player];
        if (plusOne == 0) revert NotSeated();
        return plusOne - 1;
    }

    function _requirePhase(Table storage t, Phase expected) private view {
        if (t.phase != expected) revert WrongPhase(expected, t.phase);
    }

    function _requireTurn(uint256 tableId, Table storage t) private view {
        if (_seats[tableId][t.turn].player != msg.sender) revert NotYourTurn();
    }
}
