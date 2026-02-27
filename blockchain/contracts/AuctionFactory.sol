// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title AuctionFactory
 * @notice Factory contract for deploying individual SealedBidAuction contracts
 * @dev Allows sellers to create their own sealed-bid auctions
 * 
 * This contract:
 * - Deploys new SealedBidAuction instances for sellers
 * - Tracks all created auctions
 * - Provides discovery for active auctions
 * - Links auctions to off-chain listing IDs
 */

import "./SealedBidAuction.sol";

contract AuctionFactory {
    // ============================================================
    // EVENTS
    // ============================================================
    
    /**
     * @notice Emitted when a new auction is created
     * @param auctionAddress Address of the deployed auction contract
     * @param seller Address of the seller who created the auction
     * @param listingId Off-chain listing ID (from backend)
     * @param itemName Name/description of the auctioned item
     * @param reservePrice Minimum acceptable bid
     * @param commitDeadline Timestamp when commit phase ends
     * @param revealDeadline Timestamp when reveal phase ends
     */
    event AuctionCreated(
        address indexed auctionAddress,
        address indexed seller,
        string indexed listingId,
        string itemName,
        uint256 reservePrice,
        uint256 commitDeadline,
        uint256 revealDeadline
    );

    // ============================================================
    // STATE VARIABLES
    // ============================================================
    
    /**
     * @notice Array of all auction contract addresses
     */
    address[] public allAuctions;
    
    /**
     * @notice Mapping of seller address to their auction addresses
     */
    mapping(address => address[]) public sellerAuctions;
    
    /**
     * @notice Mapping to verify if an address is a valid auction
     */
    mapping(address => bool) public isValidAuction;
    
    /**
     * @notice Mapping from listing ID to auction address
     */
    mapping(string => address) public listingToAuction;

    /**
     * @notice Metadata for each auction (stored in factory for gas efficiency)
     */
    struct AuctionMetadata {
        string itemName;
        string itemDescription;
        string imageUrl;
        string listingId;
        address seller;
        uint256 createdAt;
    }
    
    /**
     * @notice Mapping from auction address to its metadata
     */
    mapping(address => AuctionMetadata) public auctionMetadata;

    // ============================================================
    // EXTERNAL FUNCTIONS
    // ============================================================
    
    /**
     * @notice Create a new sealed-bid auction
     * @param _itemName Name of the item being auctioned
     * @param _itemDescription Description of the item
     * @param _imageUrl URL/IPFS hash of the item image
     * @param _listingId Off-chain listing ID from the backend
     * @param _reservePrice Minimum acceptable bid in wei
     * @param _commitDuration Duration of commit phase in seconds
     * @param _revealDuration Duration of reveal phase in seconds
     * @return auctionAddress Address of the newly created auction contract
     * 
     * @dev The caller becomes the seller of the auction
     */
    function createAuction(
        string calldata _itemName,
        string calldata _itemDescription,
        string calldata _imageUrl,
        string calldata _listingId,
        uint256 _reservePrice,
        uint256 _commitDuration,
        uint256 _revealDuration
    ) external returns (address auctionAddress) {
        // Ensure listing hasn't already been auctioned
        require(listingToAuction[_listingId] == address(0), "Listing already has an auction");
        
        // Deploy new SealedBidAuction with msg.sender as the seller
        SealedBidAuction newAuction = new SealedBidAuction(
            payable(msg.sender),
            _reservePrice,
            _commitDuration,
            _revealDuration
        );
        
        auctionAddress = address(newAuction);
        
        // Track the auction
        allAuctions.push(auctionAddress);
        sellerAuctions[msg.sender].push(auctionAddress);
        isValidAuction[auctionAddress] = true;
        listingToAuction[_listingId] = auctionAddress;
        
        // Store metadata
        auctionMetadata[auctionAddress] = AuctionMetadata({
            itemName: _itemName,
            itemDescription: _itemDescription,
            imageUrl: _imageUrl,
            listingId: _listingId,
            seller: msg.sender,
            createdAt: block.timestamp
        });
        
        // Calculate deadlines for the event
        uint256 commitDeadline = block.timestamp + _commitDuration;
        uint256 revealDeadline = commitDeadline + _revealDuration;
        
        emit AuctionCreated(
            auctionAddress,
            msg.sender,
            _listingId,
            _itemName,
            _reservePrice,
            commitDeadline,
            revealDeadline
        );
        
        return auctionAddress;
    }

    // ============================================================
    // VIEW FUNCTIONS
    // ============================================================
    
    /**
     * @notice Get total number of auctions created
     * @return count Total number of auctions
     */
    function getAuctionCount() external view returns (uint256 count) {
        return allAuctions.length;
    }
    
    /**
     * @notice Get all auctions (paginated)
     * @param _offset Starting index
     * @param _limit Maximum number of auctions to return
     * @return auctions Array of auction addresses
     */
    function getAuctions(uint256 _offset, uint256 _limit) 
        external 
        view 
        returns (address[] memory auctions) 
    {
        uint256 totalAuctions = allAuctions.length;
        
        if (_offset >= totalAuctions) {
            return new address[](0);
        }
        
        uint256 remaining = totalAuctions - _offset;
        uint256 resultCount = remaining < _limit ? remaining : _limit;
        
        auctions = new address[](resultCount);
        for (uint256 i = 0; i < resultCount; i++) {
            auctions[i] = allAuctions[_offset + i];
        }
        
        return auctions;
    }
    
    /**
     * @notice Get auction count for a specific seller
     * @param _seller Seller address
     * @return count Number of auctions by this seller
     */
    function getSellerAuctionCount(address _seller) 
        external 
        view 
        returns (uint256 count) 
    {
        return sellerAuctions[_seller].length;
    }
    
    /**
     * @notice Get all auctions by a specific seller
     * @param _seller Seller address
     * @return auctions Array of auction addresses
     */
    function getSellerAuctions(address _seller) 
        external 
        view 
        returns (address[] memory auctions) 
    {
        return sellerAuctions[_seller];
    }
    
    /**
     * @notice Get auction address for a listing ID
     * @param _listingId Off-chain listing ID
     * @return auctionAddress Address of the auction (or address(0) if not found)
     */
    function getAuctionByListingId(string calldata _listingId) 
        external 
        view 
        returns (address auctionAddress) 
    {
        return listingToAuction[_listingId];
    }
    
    /**
     * @notice Get metadata for an auction
     * @param _auction Auction address
     * @return itemName Name of the item
     * @return itemDescription Description of the item
     * @return imageUrl Image URL/IPFS hash
     * @return listingId Off-chain listing ID
     * @return seller Seller address
     * @return createdAt Timestamp when auction was created
     */
    function getAuctionMetadata(address _auction) 
        external 
        view 
        returns (
            string memory itemName,
            string memory itemDescription,
            string memory imageUrl,
            string memory listingId,
            address seller,
            uint256 createdAt
        ) 
    {
        AuctionMetadata storage meta = auctionMetadata[_auction];
        return (
            meta.itemName,
            meta.itemDescription,
            meta.imageUrl,
            meta.listingId,
            meta.seller,
            meta.createdAt
        );
    }
    
    /**
     * @notice Get active auctions (those in commit or reveal phase)
     * @param _offset Starting index
     * @param _limit Maximum number to check
     * @return activeAuctions Array of active auction addresses
     * @return count Actual count of active auctions returned
     * 
     * @dev This function iterates through auctions and filters active ones.
     *      For large numbers of auctions, consider off-chain indexing.
     */
    function getActiveAuctions(uint256 _offset, uint256 _limit) 
        external 
        view 
        returns (address[] memory activeAuctions, uint256 count) 
    {
        uint256 totalAuctions = allAuctions.length;
        
        if (_offset >= totalAuctions || _limit == 0) {
            return (new address[](0), 0);
        }
        
        // Temporary array to store active auctions
        address[] memory tempActive = new address[](_limit);
        uint256 activeCount = 0;
        uint256 checked = 0;
        
        for (uint256 i = _offset; i < totalAuctions && checked < _limit; i++) {
            address auctionAddr = allAuctions[i];
            SealedBidAuction auction = SealedBidAuction(auctionAddr);
            
            // Check if auction is active (phase 0 = Commit, 1 = Reveal)
            uint8 phase = auction.getAuctionPhase();
            if (phase == 0 || phase == 1) {
                tempActive[activeCount] = auctionAddr;
                activeCount++;
            }
            checked++;
        }
        
        // Copy to correctly sized array
        activeAuctions = new address[](activeCount);
        for (uint256 i = 0; i < activeCount; i++) {
            activeAuctions[i] = tempActive[i];
        }
        
        return (activeAuctions, activeCount);
    }
    
    /**
     * @notice Get full auction info including contract state
     * @param _auction Auction address
     * @return metadata Auction metadata from factory
     * @return auctionSeller Seller address
     * @return reservePrice Reserve price in wei
     * @return commitDeadline Commit deadline timestamp
     * @return revealDeadline Reveal deadline timestamp
     * @return highestBid Current highest bid
     * @return highestBidder Current highest bidder
     * @return finalized Whether auction is finalized
     * @return phase Current auction phase
     */
    function getFullAuctionInfo(address _auction) 
        external 
        view 
        returns (
            AuctionMetadata memory metadata,
            address auctionSeller,
            uint256 reservePrice,
            uint256 commitDeadline,
            uint256 revealDeadline,
            uint256 highestBid,
            address highestBidder,
            bool finalized,
            uint8 phase
        ) 
    {
        require(isValidAuction[_auction], "Invalid auction address");
        
        SealedBidAuction auction = SealedBidAuction(_auction);
        
        (
            auctionSeller,
            reservePrice,
            commitDeadline,
            revealDeadline,
            highestBid,
            highestBidder,
            finalized
        ) = auction.getAuctionInfo();
        
        phase = auction.getAuctionPhase();
        metadata = auctionMetadata[_auction];
        
        return (
            metadata,
            auctionSeller,
            reservePrice,
            commitDeadline,
            revealDeadline,
            highestBid,
            highestBidder,
            finalized,
            phase
        );
    }
}
