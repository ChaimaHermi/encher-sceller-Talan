import { useState, useEffect, useCallback } from 'react';
import { useWeb3 } from '../context/Web3Context';

interface AuctionInfo {
  address: string;
  itemName: string;
  itemDescription: string;
  seller: string;
  reservePrice: bigint;
  commitDeadline: number;
  revealDeadline: number;
  finalized: boolean;
  winner: string;
  winningBid: bigint;
  currentPhase: string;
}

interface BidderInfo {
  hasCommitted: boolean;
  hasRevealed: boolean;
  deposit: bigint;
  pendingWithdrawal: bigint;
}

interface StoredBid {
  auctionAddress: string;
  commitment: string;
  secret: string;
  bidAmountEth: string;  // Store in ETH for easy reveal
  bidAmountWei: string;  // Store in wei for verification
  depositAmount: string;
  timestamp: number;
}

// Local storage key for storing bid secrets
const BIDS_STORAGE_KEY = 'sealed_auction_bids';

// Helper to get stored bids from localStorage
const getStoredBids = (): StoredBid[] => {
  try {
    const stored = localStorage.getItem(BIDS_STORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
};

// Helper to save bid to localStorage
const saveBid = (bid: StoredBid): void => {
  const bids = getStoredBids();
  // Remove any existing bid for this auction from this user
  const filtered = bids.filter(b => b.auctionAddress.toLowerCase() !== bid.auctionAddress.toLowerCase());
  filtered.push(bid);
  localStorage.setItem(BIDS_STORAGE_KEY, JSON.stringify(filtered));
};

// Helper to get stored bid for an auction
const getStoredBid = (auctionAddress: string): StoredBid | null => {
  const bids = getStoredBids();
  return bids.find(b => b.auctionAddress.toLowerCase() === auctionAddress.toLowerCase()) || null;
};

// Helper to remove stored bid after reveal
const removeStoredBid = (auctionAddress: string): void => {
  const bids = getStoredBids();
  const filtered = bids.filter(b => b.auctionAddress.toLowerCase() !== auctionAddress.toLowerCase());
  localStorage.setItem(BIDS_STORAGE_KEY, JSON.stringify(filtered));
};

interface UseAuctionReturn {
  // Auction data
  auctionInfo: AuctionInfo | null;
  bidderInfo: BidderInfo | null;
  storedBid: StoredBid | null;
  loading: boolean;
  error: string | null;
  
  // Actions
  refresh: () => Promise<void>;
  placeBid: (bidAmountEth: string, depositAmountEth: string) => Promise<void>;
  revealStoredBid: () => Promise<void>;
  withdrawFunds: () => Promise<void>;
  finalize: () => Promise<void>;
  claimSellerFunds: () => Promise<void>;
  
  // Helpers
  getTimeRemaining: (deadline: number) => { days: number; hours: number; minutes: number; seconds: number; total: number };
  formatCountdown: (deadline: number) => string;
}

export const useAuction = (auctionAddress: string | null): UseAuctionReturn => {
  const {
    account,
    isConnected,
    getAuctionInfo,
    getBidderInfo,
    generateCommitment,
    commitBid,
    revealBid,
    withdraw,
    finalizeAuction,
    sellerWithdraw,
  } = useWeb3();

  const [auctionInfo, setAuctionInfo] = useState<AuctionInfo | null>(null);
  const [bidderInfo, setBidderInfo] = useState<BidderInfo | null>(null);
  const [storedBid, setStoredBid] = useState<StoredBid | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!auctionAddress || !isConnected) return;

    setLoading(true);
    setError(null);

    try {
      const info = await getAuctionInfo(auctionAddress);
      setAuctionInfo(info);

      if (account) {
        const bInfo = await getBidderInfo(auctionAddress, account);
        setBidderInfo(bInfo);
        
        // Load stored bid from localStorage
        const stored = getStoredBid(auctionAddress);
        setStoredBid(stored);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load auction');
    } finally {
      setLoading(false);
    }
  }, [auctionAddress, isConnected, account, getAuctionInfo, getBidderInfo]);

  // Load auction data when address changes
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    if (!auctionAddress) return;
    
    const interval = setInterval(refresh, 30000);
    return () => clearInterval(interval);
  }, [auctionAddress, refresh]);

  const placeBid = useCallback(async (bidAmountEth: string, depositAmountEth: string) => {
    if (!auctionAddress || !account) {
      throw new Error('Wallet not connected');
    }

    setLoading(true);
    setError(null);

    try {
      // Generate commitment
      const { commitment, secret, bidAmount } = generateCommitment(bidAmountEth);
      
      // Commit bid on-chain
      await commitBid(auctionAddress, commitment, depositAmountEth);
      
      // Store bid details locally for reveal phase
      saveBid({
        auctionAddress,
        commitment,
        secret,
        bidAmountEth,         // Store original ETH amount for reveal
        bidAmountWei: bidAmount, // Store wei for verification if needed
        depositAmount: depositAmountEth,
        timestamp: Date.now(),
      });

      // Refresh data
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to place bid';
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auctionAddress, account, generateCommitment, commitBid, refresh]);

  const revealStoredBid = useCallback(async () => {
    if (!auctionAddress || !storedBid) {
      throw new Error('No stored bid found');
    }

    setLoading(true);
    setError(null);

    try {
      // Use stored ETH amount directly
      await revealBid(auctionAddress, storedBid.bidAmountEth, storedBid.secret);
      
      // Remove from localStorage after successful reveal
      removeStoredBid(auctionAddress);
      setStoredBid(null);

      // Refresh data
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to reveal bid';
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auctionAddress, storedBid, revealBid, refresh]);

  const withdrawFunds = useCallback(async () => {
    if (!auctionAddress) {
      throw new Error('No auction address');
    }

    setLoading(true);
    setError(null);

    try {
      await withdraw(auctionAddress);
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to withdraw';
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auctionAddress, withdraw, refresh]);

  const finalize = useCallback(async () => {
    if (!auctionAddress) {
      throw new Error('No auction address');
    }

    setLoading(true);
    setError(null);

    try {
      await finalizeAuction(auctionAddress);
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to finalize';
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auctionAddress, finalizeAuction, refresh]);

  const claimSellerFunds = useCallback(async () => {
    if (!auctionAddress) {
      throw new Error('No auction address');
    }

    setLoading(true);
    setError(null);

    try {
      await sellerWithdraw(auctionAddress);
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to claim funds';
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auctionAddress, sellerWithdraw, refresh]);

  const getTimeRemaining = useCallback((deadline: number) => {
    const now = Math.floor(Date.now() / 1000);
    const total = Math.max(0, deadline - now);
    
    return {
      days: Math.floor(total / (60 * 60 * 24)),
      hours: Math.floor((total % (60 * 60 * 24)) / (60 * 60)),
      minutes: Math.floor((total % (60 * 60)) / 60),
      seconds: total % 60,
      total,
    };
  }, []);

  const formatCountdown = useCallback((deadline: number) => {
    const { days, hours, minutes, seconds, total } = getTimeRemaining(deadline);
    
    if (total === 0) return 'Expired';
    
    if (days > 0) {
      return `${days}d ${hours}h ${minutes}m`;
    }
    if (hours > 0) {
      return `${hours}h ${minutes}m ${seconds}s`;
    }
    return `${minutes}m ${seconds}s`;
  }, [getTimeRemaining]);

  return {
    auctionInfo,
    bidderInfo,
    storedBid,
    loading,
    error,
    refresh,
    placeBid,
    revealStoredBid,
    withdrawFunds,
    finalize,
    claimSellerFunds,
    getTimeRemaining,
    formatCountdown,
  };
};

export default useAuction;
