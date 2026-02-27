"""
Pydantic models for auction-related API requests and responses.
"""
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime
from enum import IntEnum


class AuctionPhase(IntEnum):
    """Auction phases as defined in the smart contract."""
    COMMIT = 0
    REVEAL = 1
    ENDED = 2
    FINALIZED = 3


class CreateAuctionRequest(BaseModel):
    """Request to create a new auction on the blockchain."""
    listing_id: str = Field(..., description="Off-chain listing ID from the database")
    item_name: str = Field(..., description="Name of the item being auctioned")
    item_description: str = Field(..., description="Description of the item")
    image_url: str = Field(..., description="URL or IPFS hash of the item image")
    reserve_price_wei: str = Field(..., description="Reserve price in wei (as string for large numbers)")
    commit_duration_seconds: int = Field(3600, description="Duration of commit phase in seconds", ge=60)
    reveal_duration_seconds: int = Field(1800, description="Duration of reveal phase in seconds", ge=60)


class CreateAuctionResponse(BaseModel):
    """Response after creating an auction."""
    success: bool
    auction_address: Optional[str] = None
    transaction_hash: Optional[str] = None
    listing_id: str
    message: str
    # Transaction data for frontend to sign
    transaction_data: Optional[dict] = None


class AuctionMetadata(BaseModel):
    """Metadata for an auction stored in the factory contract."""
    item_name: str
    item_description: str
    image_url: str
    listing_id: str
    seller: str
    created_at: int  # Unix timestamp


class AuctionInfo(BaseModel):
    """Full auction information from blockchain."""
    auction_address: str
    metadata: AuctionMetadata
    reserve_price_wei: str
    commit_deadline: int  # Unix timestamp
    reveal_deadline: int  # Unix timestamp
    highest_bid_wei: str
    highest_bidder: str
    finalized: bool
    phase: int
    phase_name: str
    time_remaining_seconds: int


class AuctionListResponse(BaseModel):
    """Response for listing auctions."""
    auctions: List[AuctionInfo]
    total_count: int
    offset: int
    limit: int


class BidInfo(BaseModel):
    """Information about a bid for a specific bidder."""
    commitment: str  # bytes32 as hex
    deposit_wei: str
    revealed: bool


class PrepareCommitRequest(BaseModel):
    """Request to prepare a bid commitment."""
    auction_address: str = Field(..., description="Address of the auction contract")
    bidder_address: str = Field(..., description="Bidder's wallet address")
    bid_amount_wei: str = Field(..., description="Bid amount in wei (as string)")
    secret: str = Field(..., description="Secret phrase or bytes32 hex for commitment")


class PrepareCommitResponse(BaseModel):
    """Response with commitment data for bidding."""
    commitment: str  # bytes32 as hex
    auction_address: str
    bidder_address: str
    # Store these securely - needed for reveal
    bid_amount_wei: str
    secret_hash: str  # The keccak256 of the secret used
    # Transaction data
    transaction_data: Optional[dict] = None


class PrepareRevealRequest(BaseModel):
    """Request to prepare a bid reveal."""
    auction_address: str
    bid_amount_wei: str
    secret_hash: str  # The bytes32 secret used in commitment


class AuctionStatusResponse(BaseModel):
    """Quick status check for an auction."""
    auction_address: str
    phase: int
    phase_name: str
    time_remaining_seconds: int
    highest_bid_wei: str
    bid_count: int  # Estimated from events
    finalized: bool


class TransactionDataResponse(BaseModel):
    """Generic transaction data for frontend to sign."""
    to: str
    data: str
    value: str  # wei as string
    chain_id: int
    estimated_gas: Optional[int] = None


class AuctionByListingResponse(BaseModel):
    """Response when querying auction by listing ID."""
    listing_id: str
    has_auction: bool
    auction_address: Optional[str] = None
    auction_info: Optional[AuctionInfo] = None
