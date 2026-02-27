"""
Auction router for blockchain auction operations.

This router provides endpoints for:
- Querying auction data from the blockchain
- Preparing transaction data for frontend signing
- Managing auction lifecycle
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional

from backend_api.core.auth import get_current_user, require_seller, require_buyer
from backend_api.core.blockchain import is_valid_address, BlockchainConfig
from backend_api.models.auction_models import (
    CreateAuctionRequest,
    CreateAuctionResponse,
    AuctionInfo,
    AuctionListResponse,
    AuctionByListingResponse,
    PrepareCommitRequest,
    PrepareCommitResponse,
    TransactionDataResponse,
    BidInfo,
)
from backend_api.services import auction_service
from backend_api.services.listing_service import get_listing_by_id
from backend_api.database.mongo import get_listings_collection

router = APIRouter(prefix="/auctions", tags=["Auctions"])


# ============================================================
# READ ENDPOINTS (Public queries)
# ============================================================

@router.get("/config")
async def get_blockchain_config():
    """Get blockchain configuration for frontend."""
    return {
        "chain_id": BlockchainConfig.CHAIN_ID,
        "factory_address": BlockchainConfig.AUCTION_FACTORY_ADDRESS,
        "network_name": "Sepolia",
        "rpc_url": BlockchainConfig.SEPOLIA_RPC_URL
    }


@router.get("/count")
async def get_auction_count():
    """Get total number of auctions."""
    count = await auction_service.get_auction_count()
    return {"count": count}


@router.get("/list", response_model=AuctionListResponse)
async def list_auctions(
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    active_only: bool = Query(False, description="Only return active auctions")
):
    """
    List auctions with pagination.
    """
    total_count = await auction_service.get_auction_count()
    
    if active_only:
        addresses, count = await auction_service.get_active_auction_addresses(offset, limit)
        auctions = []
        for addr in addresses:
            info = await auction_service.get_auction_info(addr)
            if info:
                auctions.append(info)
    else:
        auctions = await auction_service.get_auctions_info(offset, limit)
    
    return AuctionListResponse(
        auctions=auctions,
        total_count=total_count,
        offset=offset,
        limit=limit
    )


@router.get("/by-address/{auction_address}", response_model=AuctionInfo)
async def get_auction_by_address(auction_address: str):
    """Get auction details by contract address."""
    if not is_valid_address(auction_address):
        raise HTTPException(status_code=400, detail="Invalid auction address")
    
    auction = await auction_service.get_auction_info(auction_address)
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    
    return auction


@router.get("/by-listing/{listing_id}", response_model=AuctionByListingResponse)
async def get_auction_by_listing(listing_id: str):
    """Get auction for a specific listing."""
    auction_address = await auction_service.get_auction_by_listing_id(listing_id)
    
    if not auction_address:
        return AuctionByListingResponse(
            listing_id=listing_id,
            has_auction=False
        )
    
    auction_info = await auction_service.get_auction_info(auction_address)
    
    return AuctionByListingResponse(
        listing_id=listing_id,
        has_auction=True,
        auction_address=auction_address,
        auction_info=auction_info
    )


@router.get("/seller/{seller_address}")
async def get_seller_auctions(seller_address: str):
    """Get all auctions created by a seller."""
    if not is_valid_address(seller_address):
        raise HTTPException(status_code=400, detail="Invalid seller address")
    
    addresses = await auction_service.get_seller_auctions(seller_address)
    auctions = []
    for addr in addresses:
        info = await auction_service.get_auction_info(addr)
        if info:
            auctions.append(info)
    
    return {"seller": seller_address, "auctions": auctions, "count": len(auctions)}


@router.get("/bid/{auction_address}/{bidder_address}", response_model=BidInfo)
async def get_bid_info(auction_address: str, bidder_address: str):
    """Get bid information for a specific bidder."""
    if not is_valid_address(auction_address) or not is_valid_address(bidder_address):
        raise HTTPException(status_code=400, detail="Invalid address")
    
    bid = await auction_service.get_bid_info(auction_address, bidder_address)
    if not bid:
        raise HTTPException(status_code=404, detail="Bid not found")
    
    return bid


@router.get("/withdrawal/{auction_address}/{bidder_address}")
async def get_pending_withdrawal(auction_address: str, bidder_address: str):
    """Get pending withdrawal amount for a bidder."""
    if not is_valid_address(auction_address) or not is_valid_address(bidder_address):
        raise HTTPException(status_code=400, detail="Invalid address")
    
    amount = await auction_service.get_pending_withdrawal(auction_address, bidder_address)
    return {"auction_address": auction_address, "bidder": bidder_address, "amount_wei": amount}


# ============================================================
# WRITE ENDPOINTS (Prepare transactions for frontend signing)
# ============================================================

@router.post("/prepare/create", response_model=CreateAuctionResponse)
async def prepare_create_auction(
    request: CreateAuctionRequest,
    user=Depends(require_seller)
):
    """
    Prepare transaction data for creating an auction.
    
    The frontend should:
    1. Call this endpoint to get transaction data
    2. Sign the transaction with MetaMask
    3. Submit the transaction to the blockchain
    4. Call /confirm/create with the transaction hash
    """
    # Validate listing exists
    listing = await get_listing_by_id(request.listing_id)
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    
    # Check if listing belongs to seller
    if listing.get("seller_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized to create auction for this listing")
    
    # Check if listing already has an auction
    is_valid, message = await auction_service.validate_listing_for_auction(request.listing_id)
    if not is_valid:
        raise HTTPException(status_code=400, detail=message)
    
    # Parse reserve price
    try:
        reserve_price_wei = int(request.reserve_price_wei)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid reserve price format")
    
    # Prepare transaction data (frontend needs wallet address)
    return CreateAuctionResponse(
        success=True,
        listing_id=request.listing_id,
        message="Transaction data prepared. Please provide your wallet address to generate the transaction.",
        transaction_data={
            "factory_address": BlockchainConfig.AUCTION_FACTORY_ADDRESS,
            "function": "createAuction",
            "args": {
                "itemName": request.item_name,
                "itemDescription": request.item_description,
                "imageUrl": request.image_url,
                "listingId": request.listing_id,
                "reservePrice": request.reserve_price_wei,
                "commitDuration": request.commit_duration_seconds,
                "revealDuration": request.reveal_duration_seconds
            },
            "chain_id": BlockchainConfig.CHAIN_ID
        }
    )


@router.post("/prepare/create-tx", response_model=TransactionDataResponse)
async def prepare_create_auction_tx(
    request: CreateAuctionRequest,
    wallet_address: str = Query(..., description="Seller's wallet address"),
    user=Depends(require_seller)
):
    """
    Get full transaction data for creating an auction.
    Frontend can use this directly with ethers.js or web3.js.
    """
    if not is_valid_address(wallet_address):
        raise HTTPException(status_code=400, detail="Invalid wallet address")
    
    # Validate same as prepare/create
    listing = await get_listing_by_id(request.listing_id)
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    
    if listing.get("seller_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    is_valid, message = await auction_service.validate_listing_for_auction(request.listing_id)
    if not is_valid:
        raise HTTPException(status_code=400, detail=message)
    
    try:
        reserve_price_wei = int(request.reserve_price_wei)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid reserve price format")
    
    return auction_service.prepare_create_auction_tx(
        item_name=request.item_name,
        item_description=request.item_description,
        image_url=request.image_url,
        listing_id=request.listing_id,
        reserve_price_wei=reserve_price_wei,
        commit_duration=request.commit_duration_seconds,
        reveal_duration=request.reveal_duration_seconds,
        from_address=wallet_address
    )


@router.post("/prepare/commit", response_model=PrepareCommitResponse)
async def prepare_commit_bid(request: PrepareCommitRequest):
    """
    Prepare a bid commitment.
    
    Returns the commitment hash and transaction data.
    Store the secret securely - it's needed for reveal!
    """
    if not is_valid_address(request.auction_address):
        raise HTTPException(status_code=400, detail="Invalid auction address")
    if not is_valid_address(request.bidder_address):
        raise HTTPException(status_code=400, detail="Invalid bidder address")
    
    # Verify auction exists and is in commit phase
    auction = await auction_service.get_auction_info(request.auction_address)
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if auction.phase != 0:  # COMMIT phase
        raise HTTPException(status_code=400, detail="Auction is not in commit phase")
    
    try:
        bid_amount_wei = int(request.bid_amount_wei)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid bid amount format")
    
    # Create secret from the provided secret string
    if request.secret.startswith("0x") and len(request.secret) == 66:
        # Already a bytes32 hex
        secret_bytes = bytes.fromhex(request.secret[2:])
    else:
        # Convert phrase to bytes32
        secret_bytes = auction_service.secret_phrase_to_bytes32(request.secret)
    
    # Generate commitment
    commitment = auction_service.create_commitment(
        request.bidder_address,
        bid_amount_wei,
        secret_bytes
    )
    
    # Prepare transaction data
    tx_data = auction_service.prepare_commit_bid_tx(
        request.auction_address,
        commitment,
        bid_amount_wei  # Deposit should be >= bid amount
    )
    
    return PrepareCommitResponse(
        commitment=commitment,
        auction_address=request.auction_address,
        bidder_address=request.bidder_address,
        bid_amount_wei=request.bid_amount_wei,
        secret_hash="0x" + secret_bytes.hex(),
        transaction_data=tx_data.model_dump()
    )


@router.post("/prepare/reveal", response_model=TransactionDataResponse)
async def prepare_reveal_bid(
    auction_address: str = Query(...),
    bid_amount_wei: str = Query(...),
    secret_hash: str = Query(..., description="The bytes32 secret used in commitment")
):
    """Prepare transaction data for revealing a bid."""
    if not is_valid_address(auction_address):
        raise HTTPException(status_code=400, detail="Invalid auction address")
    
    # Verify auction is in reveal phase
    auction = await auction_service.get_auction_info(auction_address)
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if auction.phase != 1:  # REVEAL phase
        raise HTTPException(status_code=400, detail="Auction is not in reveal phase")
    
    try:
        amount_wei = int(bid_amount_wei)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid bid amount")
    
    # Parse secret
    if secret_hash.startswith("0x"):
        secret_bytes = bytes.fromhex(secret_hash[2:])
    else:
        secret_bytes = bytes.fromhex(secret_hash)
    
    return auction_service.prepare_reveal_bid_tx(
        auction_address,
        amount_wei,
        secret_bytes
    )


@router.post("/prepare/finalize/{auction_address}", response_model=TransactionDataResponse)
async def prepare_finalize(auction_address: str):
    """Prepare transaction data for finalizing an auction."""
    if not is_valid_address(auction_address):
        raise HTTPException(status_code=400, detail="Invalid auction address")
    
    auction = await auction_service.get_auction_info(auction_address)
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if auction.phase < 2:  # Must be ENDED or later
        raise HTTPException(status_code=400, detail="Auction has not ended yet")
    if auction.finalized:
        raise HTTPException(status_code=400, detail="Auction already finalized")
    
    return auction_service.prepare_finalize_auction_tx(auction_address)


@router.post("/prepare/withdraw/{auction_address}", response_model=TransactionDataResponse)
async def prepare_withdraw(auction_address: str):
    """Prepare transaction data for withdrawing funds (for bidders)."""
    if not is_valid_address(auction_address):
        raise HTTPException(status_code=400, detail="Invalid auction address")
    
    auction = await auction_service.get_auction_info(auction_address)
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if not auction.finalized:
        raise HTTPException(status_code=400, detail="Auction must be finalized before withdrawal")
    
    return auction_service.prepare_withdraw_tx(auction_address)


@router.post("/prepare/seller-withdraw/{auction_address}", response_model=TransactionDataResponse)
async def prepare_seller_withdraw(
    auction_address: str,
    user=Depends(require_seller)
):
    """Prepare transaction data for seller to withdraw auction proceeds."""
    if not is_valid_address(auction_address):
        raise HTTPException(status_code=400, detail="Invalid auction address")
    
    auction = await auction_service.get_auction_info(auction_address)
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if not auction.finalized:
        raise HTTPException(status_code=400, detail="Auction must be finalized before withdrawal")
    
    return auction_service.prepare_seller_withdraw_tx(auction_address)


# ============================================================
# CONFIRMATION ENDPOINTS (Update database after tx success)
# ============================================================

@router.post("/confirm/create")
async def confirm_auction_created(
    listing_id: str,
    auction_address: str,
    tx_hash: str,
    user=Depends(require_seller)
):
    """
    Confirm auction creation after successful blockchain transaction.
    Updates the listing in the database with the auction address.
    """
    if not is_valid_address(auction_address):
        raise HTTPException(status_code=400, detail="Invalid auction address")
    
    # Verify auction exists on chain
    auction = await auction_service.get_auction_info(auction_address)
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found on blockchain")
    
    # Verify listing ID matches
    if auction.metadata.listing_id != listing_id:
        raise HTTPException(status_code=400, detail="Listing ID mismatch")
    
    # Update listing in database
    collection = get_listings_collection()
    result = await collection.update_one(
        {"listing_id": listing_id, "seller_id": user["user_id"]},
        {
            "$set": {
                "blockchain.auction_address": auction_address,
                "blockchain.tx_hash": tx_hash,
                "status": "AUCTION_ACTIVE"
            }
        }
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Listing not found or not owned by user")
    
    return {
        "success": True,
        "message": "Auction confirmed and listing updated",
        "listing_id": listing_id,
        "auction_address": auction_address,
        "tx_hash": tx_hash
    }


# ============================================================
# UTILITY ENDPOINTS
# ============================================================

@router.get("/generate-secret")
async def generate_secret():
    """Generate a random secret for bid commitment."""
    secret_bytes = auction_service.generate_secret()
    return {
        "secret_hex": "0x" + secret_bytes.hex(),
        "warning": "Store this secret securely! You will need it to reveal your bid."
    }


@router.post("/hash-secret")
async def hash_secret(secret_phrase: str):
    """Convert a secret phrase to bytes32 hash."""
    secret_bytes = auction_service.secret_phrase_to_bytes32(secret_phrase)
    return {
        "secret_phrase": secret_phrase,
        "secret_hash": "0x" + secret_bytes.hex()
    }
