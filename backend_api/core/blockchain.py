"""
Blockchain configuration for connecting to Ethereum networks and smart contracts.
"""
import os
import json
from typing import Optional
from web3 import Web3
from web3.middleware import ExtraDataToPOAMiddleware
from dotenv import load_dotenv

load_dotenv()


class BlockchainConfig:
    """Configuration for blockchain connections and contract ABIs."""
    
    # Network configuration
    SEPOLIA_RPC_URL: str = os.getenv("SEPOLIA_RPC_URL", "https://eth-sepolia.g.alchemy.com/v2/demo")
    CHAIN_ID: int = 11155111  # Sepolia
    
    # Contract addresses (from deployment)
    AUCTION_FACTORY_ADDRESS: str = os.getenv(
        "AUCTION_FACTORY_ADDRESS",
        "0x9bbC8b6B194EEAbaF5A1718831E4Aa74d81dCdf6"  # Deployed address
    )
    
    # ABI for AuctionFactory contract
    AUCTION_FACTORY_ABI = [
        {
            "anonymous": False,
            "inputs": [
                {"indexed": True, "internalType": "address", "name": "auctionAddress", "type": "address"},
                {"indexed": True, "internalType": "address", "name": "seller", "type": "address"},
                {"indexed": True, "internalType": "string", "name": "listingId", "type": "string"},
                {"indexed": False, "internalType": "string", "name": "itemName", "type": "string"},
                {"indexed": False, "internalType": "uint256", "name": "reservePrice", "type": "uint256"},
                {"indexed": False, "internalType": "uint256", "name": "commitDeadline", "type": "uint256"},
                {"indexed": False, "internalType": "uint256", "name": "revealDeadline", "type": "uint256"}
            ],
            "name": "AuctionCreated",
            "type": "event"
        },
        {
            "inputs": [
                {"internalType": "string", "name": "_itemName", "type": "string"},
                {"internalType": "string", "name": "_itemDescription", "type": "string"},
                {"internalType": "string", "name": "_imageUrl", "type": "string"},
                {"internalType": "string", "name": "_listingId", "type": "string"},
                {"internalType": "uint256", "name": "_reservePrice", "type": "uint256"},
                {"internalType": "uint256", "name": "_commitDuration", "type": "uint256"},
                {"internalType": "uint256", "name": "_revealDuration", "type": "uint256"}
            ],
            "name": "createAuction",
            "outputs": [{"internalType": "address", "name": "auctionAddress", "type": "address"}],
            "stateMutability": "nonpayable",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "uint256", "name": "_offset", "type": "uint256"}, {"internalType": "uint256", "name": "_limit", "type": "uint256"}],
            "name": "getActiveAuctions",
            "outputs": [{"internalType": "address[]", "name": "activeAuctions", "type": "address[]"}, {"internalType": "uint256", "name": "count", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "string", "name": "_listingId", "type": "string"}],
            "name": "getAuctionByListingId",
            "outputs": [{"internalType": "address", "name": "auctionAddress", "type": "address"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "getAuctionCount",
            "outputs": [{"internalType": "uint256", "name": "count", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "address", "name": "_auction", "type": "address"}],
            "name": "getAuctionMetadata",
            "outputs": [
                {"internalType": "string", "name": "itemName", "type": "string"},
                {"internalType": "string", "name": "itemDescription", "type": "string"},
                {"internalType": "string", "name": "imageUrl", "type": "string"},
                {"internalType": "string", "name": "listingId", "type": "string"},
                {"internalType": "address", "name": "seller", "type": "address"},
                {"internalType": "uint256", "name": "createdAt", "type": "uint256"}
            ],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "uint256", "name": "_offset", "type": "uint256"}, {"internalType": "uint256", "name": "_limit", "type": "uint256"}],
            "name": "getAuctions",
            "outputs": [{"internalType": "address[]", "name": "auctions", "type": "address[]"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "address", "name": "_auction", "type": "address"}],
            "name": "getFullAuctionInfo",
            "outputs": [
                {
                    "components": [
                        {"internalType": "string", "name": "itemName", "type": "string"},
                        {"internalType": "string", "name": "itemDescription", "type": "string"},
                        {"internalType": "string", "name": "imageUrl", "type": "string"},
                        {"internalType": "string", "name": "listingId", "type": "string"},
                        {"internalType": "address", "name": "seller", "type": "address"},
                        {"internalType": "uint256", "name": "createdAt", "type": "uint256"}
                    ],
                    "internalType": "struct AuctionFactory.AuctionMetadata",
                    "name": "metadata",
                    "type": "tuple"
                },
                {"internalType": "address", "name": "auctionSeller", "type": "address"},
                {"internalType": "uint256", "name": "reservePrice", "type": "uint256"},
                {"internalType": "uint256", "name": "commitDeadline", "type": "uint256"},
                {"internalType": "uint256", "name": "revealDeadline", "type": "uint256"},
                {"internalType": "uint256", "name": "highestBid", "type": "uint256"},
                {"internalType": "address", "name": "highestBidder", "type": "address"},
                {"internalType": "bool", "name": "finalized", "type": "bool"},
                {"internalType": "uint8", "name": "phase", "type": "uint8"}
            ],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "address", "name": "_seller", "type": "address"}],
            "name": "getSellerAuctions",
            "outputs": [{"internalType": "address[]", "name": "auctions", "type": "address[]"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "address", "name": "", "type": "address"}],
            "name": "isValidAuction",
            "outputs": [{"internalType": "bool", "name": "", "type": "bool"}],
            "stateMutability": "view",
            "type": "function"
        }
    ]
    
    # ABI for individual SealedBidAuction contracts
    SEALED_BID_AUCTION_ABI = [
        {
            "inputs": [{"internalType": "bytes32", "name": "_commitment", "type": "bytes32"}],
            "name": "commitBid",
            "outputs": [],
            "stateMutability": "payable",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "uint256", "name": "_amount", "type": "uint256"}, {"internalType": "bytes32", "name": "_secret", "type": "bytes32"}],
            "name": "revealBid",
            "outputs": [],
            "stateMutability": "nonpayable",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "finalizeAuction",
            "outputs": [],
            "stateMutability": "nonpayable",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "withdraw",
            "outputs": [],
            "stateMutability": "nonpayable",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "sellerWithdraw",
            "outputs": [],
            "stateMutability": "nonpayable",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "getAuctionPhase",
            "outputs": [{"internalType": "uint8", "name": "phase", "type": "uint8"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "getPhaseTimeRemaining",
            "outputs": [{"internalType": "uint256", "name": "remainingTime", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "address", "name": "_bidder", "type": "address"}],
            "name": "getBid",
            "outputs": [
                {"internalType": "bytes32", "name": "commitment", "type": "bytes32"},
                {"internalType": "uint256", "name": "deposit", "type": "uint256"},
                {"internalType": "bool", "name": "revealed", "type": "bool"}
            ],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [{"internalType": "address", "name": "_bidder", "type": "address"}],
            "name": "getPendingWithdrawal",
            "outputs": [{"internalType": "uint256", "name": "amount", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [
                {"internalType": "address", "name": "_bidder", "type": "address"},
                {"internalType": "uint256", "name": "_amount", "type": "uint256"},
                {"internalType": "bytes32", "name": "_secret", "type": "bytes32"}
            ],
            "name": "createCommitment",
            "outputs": [{"internalType": "bytes32", "name": "commitment", "type": "bytes32"}],
            "stateMutability": "pure",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "getAuctionInfo",
            "outputs": [
                {"internalType": "address", "name": "_seller", "type": "address"},
                {"internalType": "uint256", "name": "_reservePrice", "type": "uint256"},
                {"internalType": "uint256", "name": "_commitDeadline", "type": "uint256"},
                {"internalType": "uint256", "name": "_revealDeadline", "type": "uint256"},
                {"internalType": "uint256", "name": "_highestBid", "type": "uint256"},
                {"internalType": "address", "name": "_highestBidder", "type": "address"},
                {"internalType": "bool", "name": "_finalized", "type": "bool"}
            ],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "seller",
            "outputs": [{"internalType": "address payable", "name": "", "type": "address"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "reservePrice",
            "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "commitDeadline",
            "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "revealDeadline",
            "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "highestBid",
            "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "highestBidder",
            "outputs": [{"internalType": "address", "name": "", "type": "address"}],
            "stateMutability": "view",
            "type": "function"
        },
        {
            "inputs": [],
            "name": "finalized",
            "outputs": [{"internalType": "bool", "name": "", "type": "bool"}],
            "stateMutability": "view",
            "type": "function"
        }
    ]


# Web3 connection singleton
_web3_instance: Optional[Web3] = None


def get_web3() -> Web3:
    """Get or create Web3 connection."""
    global _web3_instance
    if _web3_instance is None:
        _web3_instance = Web3(Web3.HTTPProvider(BlockchainConfig.SEPOLIA_RPC_URL))
        # Add POA middleware for testnets
        _web3_instance.middleware_onion.inject(ExtraDataToPOAMiddleware, layer=0)
    return _web3_instance


def get_factory_contract():
    """Get AuctionFactory contract instance."""
    web3 = get_web3()
    return web3.eth.contract(
        address=Web3.to_checksum_address(BlockchainConfig.AUCTION_FACTORY_ADDRESS),
        abi=BlockchainConfig.AUCTION_FACTORY_ABI
    )


def get_auction_contract(auction_address: str):
    """Get individual SealedBidAuction contract instance."""
    web3 = get_web3()
    return web3.eth.contract(
        address=Web3.to_checksum_address(auction_address),
        abi=BlockchainConfig.SEALED_BID_AUCTION_ABI
    )


def is_valid_address(address: str) -> bool:
    """Check if a string is a valid Ethereum address."""
    try:
        Web3.to_checksum_address(address)
        return True
    except ValueError:
        return False
