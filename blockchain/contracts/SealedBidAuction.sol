// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title SealedBidAuction
 * @author Senior Blockchain Engineer
 * @notice A production-ready sealed-bid auction contract implementing commit-reveal scheme
 * @dev This contract implements a secure sealed-bid auction mechanism with the following features:
 *      - Commit-Reveal scheme for bid privacy until reveal phase
 *      - On-chain escrow requiring ETH deposit at commit time
 *      - Reserve price enforcement to protect seller interests
 *      - Secure withdrawal pattern for refunds (pull over push)
 *      - Reentrancy protection following checks-effects-interactions pattern
 *      - Deadline enforcement with block.timestamp (suitable for auctions)
 * 
 * AUCTION PHASES:
 * 1. COMMIT PHASE: Bidders submit hashed commitments with ETH deposits
 * 2. REVEAL PHASE: Bidders reveal their actual bids
 * 3. FINALIZATION: Winner determined, funds distributed
 * 4. WITHDRAWAL: Losing bidders and (if applicable) winner reclaim funds
 * 
 * SECURITY CONSIDERATIONS:
 * - Commitment scheme prevents front-running and bid manipulation
 * - Escrow prevents fake/unbacked bids
 * - Pull pattern for withdrawals prevents reentrancy
 * - Phase-based access control ensures proper auction flow
 */

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract SealedBidAuction is ReentrancyGuard {
    // ============================================================
    // EVENTS
    // ============================================================
    
    /**
     * @notice Emitted when a bidder commits to a bid
     * @param bidder Address of the bidder
     * @param commitment Hashed commitment (keccak256 of amount + secret)
     * @param deposit Amount of ETH deposited as escrow
     */
    event BidCommitted(
        address indexed bidder, 
        bytes32 indexed commitment, 
        uint256 deposit
    );
    
    /**
     * @notice Emitted when a bidder reveals their bid
     * @param bidder Address of the bidder
     * @param amount Revealed bid amount
     * @param isHighestBid Whether this bid became the new highest bid
     */
    event BidRevealed(
        address indexed bidder, 
        uint256 amount, 
        bool isHighestBid
    );
    
    /**
     * @notice Emitted when the auction is finalized
     * @param winner Address of the winning bidder (address(0) if no valid bids)
     * @param winningBid The winning bid amount (0 if reserve not met)
     * @param reserveMet Whether the reserve price was met
     */
    event AuctionFinalized(
        address indexed winner, 
        uint256 winningBid, 
        bool reserveMet
    );
    
    /**
     * @notice Emitted when a bidder withdraws their refund
     * @param bidder Address of the bidder
     * @param amount Amount of ETH withdrawn
     */
    event Withdrawal(
        address indexed bidder, 
        uint256 amount
    );
    
    /**
     * @notice Emitted when seller withdraws auction proceeds
     * @param seller Address of the seller
     * @param amount Amount of ETH withdrawn
     */
    event SellerWithdrawal(
        address indexed seller, 
        uint256 amount
    );

    // ============================================================
    // CUSTOM ERRORS (Gas-efficient error handling)
    // ============================================================
    
    /// @notice Thrown when caller is not the seller
    error OnlySeller();
    
    /// @notice Thrown when function is called outside commit phase
    error NotCommitPhase();
    
    /// @notice Thrown when function is called outside reveal phase
    error NotRevealPhase();
    
    /// @notice Thrown when auction has not ended yet
    error AuctionNotEnded();
    
    /// @notice Thrown when auction is already finalized
    error AuctionAlreadyFinalized();
    
    /// @notice Thrown when auction is not finalized yet
    error AuctionNotFinalized();
    
    /// @notice Thrown when bidder has already committed
    error AlreadyCommitted();
    
    /// @notice Thrown when bidder has not committed
    error NotCommitted();
    
    /// @notice Thrown when bidder has already revealed
    error AlreadyRevealed();
    
    /// @notice Thrown when commitment verification fails
    error InvalidCommitment();
    
    /// @notice Thrown when bid amount exceeds deposit
    error InsufficientDeposit();
    
    /// @notice Thrown when there are no funds to withdraw
    error NothingToWithdraw();
    
    /// @notice Thrown when ETH transfer fails
    error TransferFailed();
    
    /// @notice Thrown when deposit is zero
    error ZeroDeposit();
    
    /// @notice Thrown when deadlines are invalid
    error InvalidDeadlines();

    // ============================================================
    // STATE VARIABLES
    // ============================================================
    
    /**
     * @notice The seller who created this auction
     * @dev Set in constructor, cannot be changed
     */
    address payable public immutable seller;
    
    /**
     * @notice Minimum acceptable bid amount
     * @dev If highest bid < reservePrice, auction fails and winner is refunded
     */
    uint256 public immutable reservePrice;
    
    /**
     * @notice Deadline for submitting bid commitments
     * @dev After this timestamp, no new commitments accepted
     */
    uint256 public immutable commitDeadline;
    
    /**
     * @notice Deadline for revealing bids
     * @dev After this timestamp, auction can be finalized
     */
    uint256 public immutable revealDeadline;
    
    /**
     * @notice Current highest valid bid
     * @dev Updated during reveal phase when higher valid bids are revealed
     */
    uint256 public highestBid;
    
    /**
     * @notice Address of current highest bidder
     * @dev address(0) if no valid bids yet
     */
    address public highestBidder;
    
    /**
     * @notice Whether the auction has been finalized
     * @dev Prevents double finalization and enables withdrawals
     */
    bool public finalized;
    
    /**
     * @notice Seller's pending withdrawal amount
     * @dev Set during finalization if reserve is met
     */
    uint256 public sellerPendingWithdrawal;

    /**
     * @notice Structure to store bid information
     * @param commitment Keccak256 hash of (bidder, amount, secret)
     * @param deposit Amount of ETH deposited with the bid
     * @param revealed Whether the bid has been revealed
     */
    struct Bid {
        bytes32 commitment;  // Hash commitment: keccak256(abi.encodePacked(bidder, amount, secret))
        uint256 deposit;     // ETH deposited as escrow
        bool revealed;       // Whether bid has been revealed
    }
    
    /**
     * @notice Mapping of bidder addresses to their bids
     * @dev Each address can only have one active bid
     */
    mapping(address => Bid) public bids;
    
    /**
     * @notice Mapping of pending refunds for bidders
     * @dev Uses pull pattern - bidders must call withdraw()
     */
    mapping(address => uint256) public pendingWithdrawals;

    // ============================================================
    // MODIFIERS
    // ============================================================
    
    /**
     * @notice Ensures function is called during commit phase
     * @dev Commit phase: from deployment until commitDeadline
     */
    modifier onlyDuringCommitPhase() {
        if (block.timestamp >= commitDeadline) {
            revert NotCommitPhase();
        }
        _;
    }
    
    /**
     * @notice Ensures function is called during reveal phase
     * @dev Reveal phase: from commitDeadline until revealDeadline
     */
    modifier onlyDuringRevealPhase() {
        if (block.timestamp < commitDeadline || block.timestamp >= revealDeadline) {
            revert NotRevealPhase();
        }
        _;
    }
    
    /**
     * @notice Ensures auction has ended (past reveal deadline)
     */
    modifier onlyAfterRevealPhase() {
        if (block.timestamp < revealDeadline) {
            revert AuctionNotEnded();
        }
        _;
    }
    
    /**
     * @notice Ensures auction has been finalized
     */
    modifier onlyWhenFinalized() {
        if (!finalized) {
            revert AuctionNotFinalized();
        }
        _;
    }
    
    /**
     * @notice Ensures caller is the seller
     */
    modifier onlySeller() {
        if (msg.sender != seller) {
            revert OnlySeller();
        }
        _;
    }

    // ============================================================
    // CONSTRUCTOR
    // ============================================================
    
    /**
     * @notice Creates a new sealed-bid auction
     * @param _seller Address of the seller (the one who owns the item)
     * @param _reservePrice Minimum acceptable bid (in wei)
     * @param _commitDuration Duration of commit phase in seconds
     * @param _revealDuration Duration of reveal phase in seconds
     * 
     * @dev Validates that:
     *      - Seller address is valid
     *      - Commit deadline is in the future
     *      - Reveal deadline is after commit deadline
     *      - Reserve price can be 0 (no minimum)
     * 
     * Example:
     *   - _seller: 0x1234... (seller's wallet address)
     *   - _reservePrice: 1 ether (1000000000000000000 wei)
     *   - _commitDuration: 3600 (1 hour for commits)
     *   - _revealDuration: 1800 (30 minutes for reveals)
     */
    constructor(
        address payable _seller,
        uint256 _reservePrice,
        uint256 _commitDuration,
        uint256 _revealDuration
    ) {
        // Validate seller address
        require(_seller != address(0), "Invalid seller address");
        
        // Validate durations are positive and reasonable
        if (_commitDuration == 0 || _revealDuration == 0) {
            revert InvalidDeadlines();
        }
        
        // Set immutable state variables
        seller = _seller;
        reservePrice = _reservePrice;
        
        // Calculate absolute deadlines from block timestamp
        // Using block.timestamp is acceptable for auction deadlines (not security-critical precision)
        commitDeadline = block.timestamp + _commitDuration;
        revealDeadline = commitDeadline + _revealDuration;
    }

    // ============================================================
    // EXTERNAL FUNCTIONS
    // ============================================================
    
    /**
     * @notice Submit a sealed bid commitment with ETH deposit
     * @param _commitment Keccak256 hash of (msg.sender, bidAmount, secret)
     * 
     * @dev SECURITY: The commitment includes the sender's address to prevent
     *      one bidder from copying another's commitment.
     * 
     *      To create a valid commitment off-chain:
     *      commitment = keccak256(abi.encodePacked(bidderAddress, bidAmount, secret))
     * 
     * REQUIREMENTS:
     * - Must be during commit phase
     * - Must send ETH >= intended bid amount (enforced during reveal)
     * - Each address can only commit once
     * 
     * @custom:security CEI pattern: Checks before state changes
     */
    function commitBid(bytes32 _commitment) 
        external 
        payable 
        onlyDuringCommitPhase 
    {
        // CHECKS
        // Ensure bidder hasn't already committed
        if (bids[msg.sender].commitment != bytes32(0)) {
            revert AlreadyCommitted();
        }
        
        // Ensure deposit is non-zero (prevents empty bids)
        if (msg.value == 0) {
            revert ZeroDeposit();
        }
        
        // EFFECTS
        // Store the bid commitment and deposit
        // Note: We don't know the actual bid amount yet - that's revealed later
        bids[msg.sender] = Bid({
            commitment: _commitment,
            deposit: msg.value,
            revealed: false
        });
        
        // INTERACTIONS (none - ETH already received via payable)
        
        emit BidCommitted(msg.sender, _commitment, msg.value);
    }
    
    /**
     * @notice Reveal a previously committed bid
     * @param _amount The actual bid amount in wei
     * @param _secret The secret used to create the commitment
     * 
     * @dev The commitment is verified by recomputing the hash:
     *      keccak256(abi.encodePacked(msg.sender, _amount, _secret)) == stored commitment
     * 
     * REQUIREMENTS:
     * - Must be during reveal phase (after commit deadline, before reveal deadline)
     * - Caller must have a valid commitment
     * - Bid must not have been revealed already
     * - Revealed amount must not exceed deposited amount
     * - Commitment hash must match
     * 
     * EFFECTS:
     * - If this is the new highest bid:
     *   - Previous highest bidder's deposit goes to pending withdrawals
     *   - New highest bid/bidder is recorded
     * - If this is not the highest bid:
     *   - Bidder's deposit goes to their pending withdrawals
     * 
     * @custom:security Double-reveal prevention via revealed flag
     */
    function revealBid(uint256 _amount, bytes32 _secret) 
        external 
        onlyDuringRevealPhase 
    {
        // CHECKS
        Bid storage bid = bids[msg.sender];
        
        // Ensure bidder has committed
        if (bid.commitment == bytes32(0)) {
            revert NotCommitted();
        }
        
        // Prevent double reveal (critical security check)
        if (bid.revealed) {
            revert AlreadyRevealed();
        }
        
        // Verify the commitment matches
        // The commitment must be created with the same parameters off-chain
        bytes32 expectedCommitment = keccak256(
            abi.encodePacked(msg.sender, _amount, _secret)
        );
        if (bid.commitment != expectedCommitment) {
            revert InvalidCommitment();
        }
        
        // Ensure bid amount doesn't exceed deposit (prevents phantom bids)
        if (_amount > bid.deposit) {
            revert InsufficientDeposit();
        }
        
        // EFFECTS
        // Mark as revealed to prevent double reveal
        bid.revealed = true;
        
        // Determine if this is a valid higher bid
        bool isHighestBid = _amount > highestBid;
        
        if (isHighestBid) {
            // This is the new highest bid
            
            // If there was a previous highest bidder, refund their bid amount
            if (highestBidder != address(0)) {
                // Add previous winner's BID AMOUNT to their pending withdrawals
                // Note: We only add the bid amount, NOT the full deposit, because
                // their excess deposit (deposit - bid) was already credited when they revealed
                pendingWithdrawals[highestBidder] += highestBid;
            }
            
            // Update highest bid tracking
            highestBid = _amount;
            highestBidder = msg.sender;
            
            // Calculate excess deposit for current bidder
            // They get back deposit - bidAmount immediately available
            uint256 excessDeposit = bid.deposit - _amount;
            if (excessDeposit > 0) {
                pendingWithdrawals[msg.sender] += excessDeposit;
            }
        } else {
            // Not the highest bid - full deposit goes to pending withdrawals
            pendingWithdrawals[msg.sender] += bid.deposit;
        }
        
        emit BidRevealed(msg.sender, _amount, isHighestBid);
    }
    
    /**
     * @notice Finalize the auction after reveal phase ends
     * 
     * @dev Can be called by anyone after the reveal deadline.
     *      This function determines the final outcome:
     * 
     *      CASE 1: Reserve price met
     *      - highestBid >= reservePrice
     *      - Seller receives the winning bid amount
     *      - Winner's excess deposit (if any) goes to pending withdrawals
     * 
     *      CASE 2: Reserve price NOT met
     *      - highestBid < reservePrice
     *      - Winner is refunded their full deposit
     *      - Seller receives nothing
     * 
     *      CASE 3: No valid bids
     *      - highestBidder == address(0)
     *      - Auction ends with no sale
     * 
     * @custom:security Only callable once via finalized flag
     */
    function finalizeAuction() 
        external 
        onlyAfterRevealPhase 
        nonReentrant 
    {
        // CHECKS
        if (finalized) {
            revert AuctionAlreadyFinalized();
        }
        
        // EFFECTS
        finalized = true;
        
        bool reserveMet = highestBid >= reservePrice && highestBidder != address(0);
        
        if (reserveMet) {
            // Success: Reserve price was met
            // Seller gets the winning bid amount (not the full deposit)
            sellerPendingWithdrawal = highestBid;
            
            // Note: Winner's excess deposit was already handled during reveal
            // Winner "pays" their bid amount to the seller
        } else if (highestBidder != address(0)) {
            // Failure: Bids received but reserve not met
            // Refund the highest bidder their full deposit
            // (They already have excess in pending withdrawals from reveal)
            pendingWithdrawals[highestBidder] += highestBid;
        }
        // If no bids at all (highestBidder == address(0)), nothing to distribute
        
        emit AuctionFinalized(
            reserveMet ? highestBidder : address(0), 
            reserveMet ? highestBid : 0, 
            reserveMet
        );
    }
    
    /**
     * @notice Withdraw available funds (for losing bidders and unrevealed bids)
     * 
     * @dev Implements the pull pattern for secure withdrawals:
     *      - Bidder calls this function to receive their refund
     *      - Prevents reentrancy by clearing balance before transfer
     * 
     * ELIGIBLE WITHDRAWERS:
     * - Losing bidders (after reveal or finalization)
     * - Winners whose reserve wasn't met (after finalization)
     * - Bidders who didn't reveal (after finalization - they forfeit, but can still claim)
     * 
     * NOTE: Bidders who commit but don't reveal can still withdraw their deposit
     *       after finalization. This is a design choice - some auctions may
     *       penalize non-revealers, but we allow withdrawal for simplicity.
     * 
     * @custom:security Uses nonReentrant and checks-effects-interactions
     */
    function withdraw() 
        external 
        nonReentrant 
        onlyWhenFinalized 
    {
        // CHECKS
        uint256 amount = pendingWithdrawals[msg.sender];
        
        // Handle unrevealed bids - they can still withdraw their deposit
        Bid storage bid = bids[msg.sender];
        if (!bid.revealed && bid.deposit > 0) {
            amount += bid.deposit;
            // Clear the deposit to prevent double withdrawal
            bid.deposit = 0;
        }
        
        if (amount == 0) {
            revert NothingToWithdraw();
        }
        
        // EFFECTS
        // Clear pending withdrawal BEFORE transfer (prevents reentrancy)
        pendingWithdrawals[msg.sender] = 0;
        
        // INTERACTIONS
        // Transfer ETH to the bidder
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        if (!success) {
            revert TransferFailed();
        }
        
        emit Withdrawal(msg.sender, amount);
    }
    
    /**
     * @notice Seller withdraws auction proceeds
     * 
     * @dev Separate function for seller withdrawal to keep logic clean
     *      and enable different access patterns if needed.
     * 
     * REQUIREMENTS:
     * - Auction must be finalized
     * - Caller must be the seller
     * - There must be funds to withdraw (reserve was met)
     * 
     * @custom:security Uses nonReentrant and pull pattern
     */
    function sellerWithdraw() 
        external 
        nonReentrant 
        onlyWhenFinalized 
        onlySeller 
    {
        // CHECKS
        uint256 amount = sellerPendingWithdrawal;
        if (amount == 0) {
            revert NothingToWithdraw();
        }
        
        // EFFECTS
        sellerPendingWithdrawal = 0;
        
        // INTERACTIONS
        (bool success, ) = seller.call{value: amount}("");
        if (!success) {
            revert TransferFailed();
        }
        
        emit SellerWithdrawal(seller, amount);
    }

    // ============================================================
    // VIEW FUNCTIONS
    // ============================================================
    
    /**
     * @notice Get the current auction phase
     * @return phase 0 = Commit, 1 = Reveal, 2 = Ended, 3 = Finalized
     */
    function getAuctionPhase() external view returns (uint8 phase) {
        if (finalized) {
            return 3; // Finalized
        } else if (block.timestamp >= revealDeadline) {
            return 2; // Ended (waiting for finalization)
        } else if (block.timestamp >= commitDeadline) {
            return 1; // Reveal phase
        } else {
            return 0; // Commit phase
        }
    }
    
    /**
     * @notice Get remaining time in current phase
     * @return remainingTime Seconds remaining (0 if phase ended)
     */
    function getPhaseTimeRemaining() external view returns (uint256 remainingTime) {
        if (block.timestamp < commitDeadline) {
            return commitDeadline - block.timestamp;
        } else if (block.timestamp < revealDeadline) {
            return revealDeadline - block.timestamp;
        } else {
            return 0;
        }
    }
    
    /**
     * @notice Get bid information for an address
     * @param _bidder Address to query
     * @return commitment The hash commitment
     * @return deposit The deposited amount
     * @return revealed Whether the bid was revealed
     */
    function getBid(address _bidder) 
        external 
        view 
        returns (
            bytes32 commitment, 
            uint256 deposit, 
            bool revealed
        ) 
    {
        Bid storage bid = bids[_bidder];
        return (bid.commitment, bid.deposit, bid.revealed);
    }
    
    /**
     * @notice Get pending withdrawal amount for an address
     * @param _bidder Address to query
     * @return amount Amount available for withdrawal
     */
    function getPendingWithdrawal(address _bidder) 
        external 
        view 
        returns (uint256 amount) 
    {
        uint256 pending = pendingWithdrawals[_bidder];
        
        // Include unrevealed deposit if auction is finalized
        if (finalized) {
            Bid storage bid = bids[_bidder];
            if (!bid.revealed && bid.deposit > 0) {
                pending += bid.deposit;
            }
        }
        
        return pending;
    }
    
    /**
     * @notice Helper function to create a commitment hash off-chain verification
     * @param _bidder The bidder's address
     * @param _amount The bid amount in wei
     * @param _secret The secret value
     * @return commitment The keccak256 hash to use in commitBid
     * 
     * @dev This is a pure function that can be used to verify commitment
     *      creation matches contract expectations. In production, commitments
     *      should be created off-chain for privacy.
     */
    function createCommitment(
        address _bidder,
        uint256 _amount,
        bytes32 _secret
    ) external pure returns (bytes32 commitment) {
        return keccak256(abi.encodePacked(_bidder, _amount, _secret));
    }
    
    /**
     * @notice Get auction parameters
     * @return _seller Seller address
     * @return _reservePrice Reserve price in wei
     * @return _commitDeadline Commit deadline timestamp
     * @return _revealDeadline Reveal deadline timestamp
     * @return _highestBid Current highest bid
     * @return _highestBidder Current highest bidder
     * @return _finalized Whether auction is finalized
     */
    function getAuctionInfo() 
        external 
        view 
        returns (
            address _seller,
            uint256 _reservePrice,
            uint256 _commitDeadline,
            uint256 _revealDeadline,
            uint256 _highestBid,
            address _highestBidder,
            bool _finalized
        ) 
    {
        return (
            seller,
            reservePrice,
            commitDeadline,
            revealDeadline,
            highestBid,
            highestBidder,
            finalized
        );
    }
}
