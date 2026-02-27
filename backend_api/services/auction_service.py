"""
Auction service for interacting with blockchain smart contracts.

This service provides read operations from the blockchain and prepares
transaction data for the frontend to sign with the user's wallet.

Note: Write operations (createAuction, commitBid, etc.) require user signatures,
so we return transaction data for the frontend to submit via MetaMask/Web3.
"""
from typing import List, Optional, Tuple
from web3 import Web3
from eth_abi import encode

from backend_api.core.blockchain import (
    get_web3,
    get_factory_contract,
    get_auction_contract,
    is_valid_address,
    BlockchainConfig,
)
from backend_api.models.auction_models import (
    AuctionInfo,
    AuctionMetadata,
    AuctionPhase,
    BidInfo,
    TransactionDataResponse,
)


def _phase_to_name(phase: int) -> str:
    """Convert phase number to human-readable name."""
    names = {0: "COMMIT", 1: "REVEAL", 2: "ENDED", 3: "FINALIZED"}
    return names.get(phase, "UNKNOWN")


def _wei_to_str(wei_value: int) -> str:
    """Convert wei value to string (for JSON serialization of large numbers)."""
    return str(wei_value)


# ============================================================
# READ OPERATIONS (Direct blockchain queries)
# ============================================================

async def get_auction_count() -> int:
    """Get total number of auctions created."""
    try:
        factory = get_factory_contract()
        return factory.functions.getAuctionCount().call()
    except Exception as e:
        print(f"Error getting auction count: {e}")
        return 0


async def get_auction_addresses(offset: int = 0, limit: int = 20) -> List[str]:
    """Get paginated list of auction addresses."""
    try:
        factory = get_factory_contract()
        addresses = factory.functions.getAuctions(offset, limit).call()
        return [str(addr) for addr in addresses]
    except Exception as e:
        print(f"Error getting auctions: {e}")
        return []


async def get_active_auction_addresses(offset: int = 0, limit: int = 20) -> Tuple[List[str], int]:
    """Get active auctions (in commit or reveal phase)."""
    try:
        factory = get_factory_contract()
        addresses, count = factory.functions.getActiveAuctions(offset, limit).call()
        return [str(addr) for addr in addresses], count
    except Exception as e:
        print(f"Error getting active auctions: {e}")
        return [], 0


async def get_seller_auctions(seller_address: str) -> List[str]:
    """Get all auctions created by a specific seller."""
    if not is_valid_address(seller_address):
        return []
    try:
        factory = get_factory_contract()
        checksum_address = Web3.to_checksum_address(seller_address)
        addresses = factory.functions.getSellerAuctions(checksum_address).call()
        return [str(addr) for addr in addresses]
    except Exception as e:
        print(f"Error getting seller auctions: {e}")
        return []


async def get_auction_by_listing_id(listing_id: str) -> Optional[str]:
    """Get auction address for a specific listing ID."""
    try:
        factory = get_factory_contract()
        address = factory.functions.getAuctionByListingId(listing_id).call()
        # Check if it's the zero address (no auction)
        if address == "0x0000000000000000000000000000000000000000":
            return None
        return str(address)
    except Exception as e:
        print(f"Error getting auction by listing: {e}")
        return None


async def get_auction_info(auction_address: str) -> Optional[AuctionInfo]:
    """Get full information about an auction."""
    if not is_valid_address(auction_address):
        return None
    
    try:
        factory = get_factory_contract()
        web3 = get_web3()
        checksum_address = Web3.to_checksum_address(auction_address)
        
        # Get full info from factory
        result = factory.functions.getFullAuctionInfo(checksum_address).call()
        
        # Unpack result: (metadata_tuple, seller, reserve, commit_dl, reveal_dl, highest_bid, highest_bidder, finalized, phase)
        metadata_tuple = result[0]
        
        metadata = AuctionMetadata(
            item_name=metadata_tuple[0],
            item_description=metadata_tuple[1],
            image_url=metadata_tuple[2],
            listing_id=metadata_tuple[3],
            seller=str(metadata_tuple[4]),
            created_at=metadata_tuple[5]
        )
        
        # Get time remaining from the auction contract
        auction_contract = get_auction_contract(auction_address)
        time_remaining = auction_contract.functions.getPhaseTimeRemaining().call()
        
        return AuctionInfo(
            auction_address=auction_address,
            metadata=metadata,
            reserve_price_wei=_wei_to_str(result[2]),
            commit_deadline=result[3],
            reveal_deadline=result[4],
            highest_bid_wei=_wei_to_str(result[5]),
            highest_bidder=str(result[6]),
            finalized=result[7],
            phase=result[8],
            phase_name=_phase_to_name(result[8]),
            time_remaining_seconds=time_remaining
        )
    except Exception as e:
        print(f"Error getting auction info: {e}")
        return None


async def get_auctions_info(offset: int = 0, limit: int = 20) -> List[AuctionInfo]:
    """Get info for multiple auctions."""
    addresses = await get_auction_addresses(offset, limit)
    auctions = []
    for addr in addresses:
        info = await get_auction_info(addr)
        if info:
            auctions.append(info)
    return auctions


async def get_bid_info(auction_address: str, bidder_address: str) -> Optional[BidInfo]:
    """Get bid information for a specific bidder in an auction."""
    if not is_valid_address(auction_address) or not is_valid_address(bidder_address):
        return None
    
    try:
        auction = get_auction_contract(auction_address)
        checksum_bidder = Web3.to_checksum_address(bidder_address)
        
        result = auction.functions.getBid(checksum_bidder).call()
        
        # result: (commitment bytes32, deposit uint256, revealed bool)
        return BidInfo(
            commitment="0x" + result[0].hex(),
            deposit_wei=_wei_to_str(result[1]),
            revealed=result[2]
        )
    except Exception as e:
        print(f"Error getting bid info: {e}")
        return None


async def get_pending_withdrawal(auction_address: str, bidder_address: str) -> str:
    """Get pending withdrawal amount for a bidder."""
    if not is_valid_address(auction_address) or not is_valid_address(bidder_address):
        return "0"
    
    try:
        auction = get_auction_contract(auction_address)
        checksum_bidder = Web3.to_checksum_address(bidder_address)
        amount = auction.functions.getPendingWithdrawal(checksum_bidder).call()
        return _wei_to_str(amount)
    except Exception as e:
        print(f"Error getting pending withdrawal: {e}")
        return "0"


# ============================================================
# WRITE OPERATION HELPERS (Prepare transaction data)
# ============================================================

def prepare_create_auction_tx(
    item_name: str,
    item_description: str,
    image_url: str,
    listing_id: str,
    reserve_price_wei: int,
    commit_duration: int,
    reveal_duration: int,
    from_address: str
) -> TransactionDataResponse:
    """
    Prepare transaction data for creating an auction.
    Frontend will sign and submit this transaction.
    """
    factory = get_factory_contract()
    web3 = get_web3()
    
    # Encode function call
    tx_data = factory.encodeABI(
        fn_name="createAuction",
        args=[
            item_name,
            item_description,
            image_url,
            listing_id,
            reserve_price_wei,
            commit_duration,
            reveal_duration
        ]
    )
    
    # Estimate gas (optional, frontend can also do this)
    try:
        gas_estimate = factory.functions.createAuction(
            item_name,
            item_description,
            image_url,
            listing_id,
            reserve_price_wei,
            commit_duration,
            reveal_duration
        ).estimate_gas({"from": Web3.to_checksum_address(from_address)})
    except Exception:
        gas_estimate = 500000  # Fallback estimate
    
    return TransactionDataResponse(
        to=BlockchainConfig.AUCTION_FACTORY_ADDRESS,
        data=tx_data,
        value="0",
        chain_id=BlockchainConfig.CHAIN_ID,
        estimated_gas=gas_estimate
    )


def create_commitment(bidder_address: str, bid_amount_wei: int, secret_bytes32: bytes) -> str:
    """
    Create a commitment hash for a sealed bid.
    commitment = keccak256(abi.encodePacked(bidder, amount, secret))
    """
    web3 = get_web3()
    checksum_bidder = Web3.to_checksum_address(bidder_address)
    
    # Pack the data like Solidity's abi.encodePacked
    packed = Web3.solidity_keccak(
        ["address", "uint256", "bytes32"],
        [checksum_bidder, bid_amount_wei, secret_bytes32]
    )
    
    return "0x" + packed.hex()


def prepare_commit_bid_tx(
    auction_address: str,
    commitment: str,
    deposit_wei: int
) -> TransactionDataResponse:
    """
    Prepare transaction data for committing a bid.
    """
    auction = get_auction_contract(auction_address)
    
    # Ensure commitment is bytes32
    if commitment.startswith("0x"):
        commitment_bytes = bytes.fromhex(commitment[2:])
    else:
        commitment_bytes = bytes.fromhex(commitment)
    
    tx_data = auction.encodeABI(
        fn_name="commitBid",
        args=[commitment_bytes]
    )
    
    return TransactionDataResponse(
        to=auction_address,
        data=tx_data,
        value=str(deposit_wei),
        chain_id=BlockchainConfig.CHAIN_ID,
        estimated_gas=100000
    )


def prepare_reveal_bid_tx(
    auction_address: str,
    bid_amount_wei: int,
    secret_bytes32: bytes
) -> TransactionDataResponse:
    """
    Prepare transaction data for revealing a bid.
    """
    auction = get_auction_contract(auction_address)
    
    tx_data = auction.encodeABI(
        fn_name="revealBid",
        args=[bid_amount_wei, secret_bytes32]
    )
    
    return TransactionDataResponse(
        to=auction_address,
        data=tx_data,
        value="0",
        chain_id=BlockchainConfig.CHAIN_ID,
        estimated_gas=150000
    )


def prepare_finalize_auction_tx(auction_address: str) -> TransactionDataResponse:
    """Prepare transaction data for finalizing an auction."""
    auction = get_auction_contract(auction_address)
    
    tx_data = auction.encodeABI(fn_name="finalizeAuction", args=[])
    
    return TransactionDataResponse(
        to=auction_address,
        data=tx_data,
        value="0",
        chain_id=BlockchainConfig.CHAIN_ID,
        estimated_gas=100000
    )


def prepare_withdraw_tx(auction_address: str) -> TransactionDataResponse:
    """Prepare transaction data for withdrawing funds (for bidders)."""
    auction = get_auction_contract(auction_address)
    
    tx_data = auction.encodeABI(fn_name="withdraw", args=[])
    
    return TransactionDataResponse(
        to=auction_address,
        data=tx_data,
        value="0",
        chain_id=BlockchainConfig.CHAIN_ID,
        estimated_gas=80000
    )


def prepare_seller_withdraw_tx(auction_address: str) -> TransactionDataResponse:
    """Prepare transaction data for seller withdrawal."""
    auction = get_auction_contract(auction_address)
    
    tx_data = auction.encodeABI(fn_name="sellerWithdraw", args=[])
    
    return TransactionDataResponse(
        to=auction_address,
        data=tx_data,
        value="0",
        chain_id=BlockchainConfig.CHAIN_ID,
        estimated_gas=80000
    )


# ============================================================
# UTILITY FUNCTIONS
# ============================================================

def generate_secret() -> bytes:
    """Generate a random bytes32 secret for bid commitment."""
    import secrets
    return secrets.token_bytes(32)


def secret_phrase_to_bytes32(phrase: str) -> bytes:
    """Convert a secret phrase to bytes32 using keccak256."""
    web3 = get_web3()
    return web3.keccak(text=phrase)


def is_auction_active(phase: int) -> bool:
    """Check if auction is in active phase (commit or reveal)."""
    return phase in [AuctionPhase.COMMIT, AuctionPhase.REVEAL]


async def validate_listing_for_auction(listing_id: str) -> Tuple[bool, str]:
    """
    Check if a listing can have an auction created.
    Returns (is_valid, message)
    """
    existing_auction = await get_auction_by_listing_id(listing_id)
    if existing_auction:
        return False, f"Listing already has an auction at {existing_auction}"
    return True, "Listing is available for auction"
