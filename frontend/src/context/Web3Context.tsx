import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { BrowserProvider, Contract, formatEther, parseEther, keccak256, solidityPacked, randomBytes, hexlify } from 'ethers';
import AuctionFactoryABI from '../blockchain/AuctionFactoryABI.json';
import SealedBidAuctionABI from '../blockchain/SealedBidAuctionABI.json';
import blockchainConfig from '../blockchain/config.json';

// Types
interface AuctionMetadata {
  itemName: string;
  itemDescription: string;
  imageUrl: string;
  listingId: string;
  seller: string;
  createdAt: number;
}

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

interface Web3ContextType {
  // State
  account: string | null;
  chainId: number | null;
  isConnected: boolean;
  isCorrectNetwork: boolean;
  provider: BrowserProvider | null;
  factoryContract: Contract | null;
  
  // Actions
  connectWallet: () => Promise<void>;
  disconnectWallet: () => void;
  switchNetwork: () => Promise<void>;
  
  // Factory functions
  createAuction: (
    itemName: string,
    itemDescription: string,
    imageUrl: string,
    listingId: string,
    reservePriceEth: string,
    commitDurationMinutes: number,
    revealDurationMinutes: number
  ) => Promise<{ auctionAddress: string; txHash: string }>;
  getAuctionByListingId: (listingId: string) => Promise<string>;
  getActiveAuctions: (offset: number, limit: number) => Promise<string[]>;
  getSellerAuctions: (seller: string) => Promise<string[]>;
  getAuctionMetadata: (auctionAddress: string) => Promise<AuctionMetadata>;
  
  // Auction functions
  getAuctionContract: (auctionAddress: string) => Contract;
  getAuctionInfo: (auctionAddress: string) => Promise<AuctionInfo>;
  getBidderInfo: (auctionAddress: string, bidder: string) => Promise<BidderInfo>;
  
  // Bidding functions
  generateCommitment: (bidAmountEth: string) => { commitment: string; secret: string; bidAmount: string };
  commitBid: (auctionAddress: string, commitment: string, depositEth: string) => Promise<void>;
  revealBid: (auctionAddress: string, bidAmountEth: string, secret: string) => Promise<void>;
  withdraw: (auctionAddress: string) => Promise<void>;
  
  // Seller functions
  finalizeAuction: (auctionAddress: string) => Promise<void>;
  sellerWithdraw: (auctionAddress: string) => Promise<void>;
  
  // Utility
  formatEth: (value: bigint) => string;
  parseEth: (value: string) => bigint;
}

const Web3Context = createContext<Web3ContextType | null>(null);

// Get the correct network config based on environment
const getNetworkConfig = () => {
  const isDev = import.meta.env.DEV;
  return isDev && blockchainConfig.networks['31337'].factoryAddress 
    ? blockchainConfig.networks['31337'] 
    : blockchainConfig.networks['11155111'];
};

export const Web3Provider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [provider, setProvider] = useState<BrowserProvider | null>(null);
  const [factoryContract, setFactoryContract] = useState<Contract | null>(null);

  const networkConfig = getNetworkConfig();
  const isConnected = !!account;
  const isCorrectNetwork = chainId === networkConfig.chainId;

  // Initialize provider and listen for account/network changes
  useEffect(() => {
    if (typeof window.ethereum !== 'undefined') {
      const handleAccountsChanged = (accounts: string[]) => {
        if (accounts.length === 0) {
          setAccount(null);
          setFactoryContract(null);
        } else {
          setAccount(accounts[0]);
        }
      };

      const handleChainChanged = (chain: string) => {
        setChainId(parseInt(chain, 16));
        window.location.reload();
      };

      window.ethereum.on('accountsChanged', handleAccountsChanged);
      window.ethereum.on('chainChanged', handleChainChanged);

      // Check if already connected
      window.ethereum.request({ method: 'eth_accounts' })
        .then((accounts: string[]) => {
          if (accounts.length > 0) {
            setAccount(accounts[0]);
          }
        });

      window.ethereum.request({ method: 'eth_chainId' })
        .then((chain: string) => {
          setChainId(parseInt(chain, 16));
        });

      return () => {
        window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
        window.ethereum.removeListener('chainChanged', handleChainChanged);
      };
    }
  }, []);

  // Initialize contracts when account and correct network are available
  useEffect(() => {
    if (account && isCorrectNetwork && typeof window.ethereum !== 'undefined') {
      const browserProvider = new BrowserProvider(window.ethereum);
      setProvider(browserProvider);

      browserProvider.getSigner().then((signer) => {
        const factory = new Contract(
          networkConfig.factoryAddress,
          AuctionFactoryABI,
          signer
        );
        setFactoryContract(factory);
      });
    } else {
      setFactoryContract(null);
    }
  }, [account, isCorrectNetwork, networkConfig.factoryAddress]);

  const connectWallet = useCallback(async () => {
    if (typeof window.ethereum === 'undefined') {
      throw new Error('MetaMask is not installed. Please install MetaMask to continue.');
    }

    const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
    setAccount(accounts[0]);
  }, []);

  const disconnectWallet = useCallback(() => {
    setAccount(null);
    setProvider(null);
    setFactoryContract(null);
  }, []);

  const switchNetwork = useCallback(async () => {
    if (typeof window.ethereum === 'undefined') return;

    const chainIdHex = `0x${networkConfig.chainId.toString(16)}`;

    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: chainIdHex }],
      });
    } catch (error: unknown) {
      const err = error as { code: number };
      // Chain not added, add it
      if (err.code === 4902) {
        await window.ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: chainIdHex,
            chainName: networkConfig.name,
            rpcUrls: [networkConfig.rpcUrl],
            blockExplorerUrls: networkConfig.blockExplorer ? [networkConfig.blockExplorer] : undefined,
          }],
        });
      } else {
        throw error;
      }
    }
  }, [networkConfig]);

  // Factory functions
  const createAuction = useCallback(async (
    itemName: string,
    itemDescription: string,
    imageUrl: string,
    listingId: string,
    reservePriceEth: string,
    commitDurationMinutes: number,
    revealDurationMinutes: number
  ): Promise<{ auctionAddress: string; txHash: string }> => {
    if (!factoryContract) throw new Error('Wallet not connected');

    const reservePrice = parseEther(reservePriceEth);
    const commitDuration = commitDurationMinutes * 60;
    const revealDuration = revealDurationMinutes * 60;

    const tx = await factoryContract.createAuction(
      itemName,
      itemDescription,
      imageUrl,
      listingId,
      reservePrice,
      commitDuration,
      revealDuration
    );

    const receipt = await tx.wait();
    const txHash = receipt.hash;
    
    // Find the AuctionCreated event to get the auction address
    const event = receipt.logs.find((log: { topics: string[]; data: string }) => {
      try {
        const parsed = factoryContract.interface.parseLog({ topics: log.topics as string[], data: log.data });
        return parsed?.name === 'AuctionCreated';
      } catch {
        return false;
      }
    });

    if (event) {
      const eventWithData = event as { topics: string[]; data: string };
      const parsed = factoryContract.interface.parseLog({ topics: eventWithData.topics, data: eventWithData.data });
      return { auctionAddress: parsed?.args.auctionAddress, txHash };
    }

    throw new Error('Auction created but address not found in events');
  }, [factoryContract]);

  const getAuctionByListingId = useCallback(async (listingId: string): Promise<string> => {
    if (!factoryContract) throw new Error('Wallet not connected');
    return await factoryContract.getAuctionByListingId(listingId);
  }, [factoryContract]);

  const getActiveAuctions = useCallback(async (offset: number, limit: number): Promise<string[]> => {
    if (!factoryContract) throw new Error('Wallet not connected');
    const [auctions] = await factoryContract.getActiveAuctions(offset, limit);
    return auctions;
  }, [factoryContract]);

  const getSellerAuctions = useCallback(async (seller: string): Promise<string[]> => {
    if (!factoryContract) throw new Error('Wallet not connected');
    return await factoryContract.getSellerAuctions(seller);
  }, [factoryContract]);

  const getAuctionMetadata = useCallback(async (auctionAddress: string): Promise<AuctionMetadata> => {
    if (!factoryContract) throw new Error('Wallet not connected');
    const metadata = await factoryContract.getAuctionMetadata(auctionAddress);
    return {
      itemName: metadata[0],
      itemDescription: metadata[1],
      imageUrl: metadata[2],
      listingId: metadata[3],
      seller: metadata[4],
      createdAt: Number(metadata[5]),
    };
  }, [factoryContract]);

  // Get auction contract instance
  const getAuctionContract = useCallback((auctionAddress: string): Contract => {
    if (!provider) throw new Error('Provider not available');
    return new Contract(auctionAddress, SealedBidAuctionABI, provider);
  }, [provider]);

  const getAuctionInfo = useCallback(async (auctionAddress: string): Promise<AuctionInfo> => {
    if (!provider) throw new Error('Provider not available');
    
    const auction = new Contract(auctionAddress, SealedBidAuctionABI, provider);
    const info = await auction.getAuctionInfo();
    const currentPhase = await auction.getCurrentPhase();

    return {
      address: auctionAddress,
      itemName: info._itemName,
      itemDescription: info._itemDescription,
      seller: info._seller,
      reservePrice: info._reservePrice,
      commitDeadline: Number(info._commitDeadline),
      revealDeadline: Number(info._revealDeadline),
      finalized: info._finalized,
      winner: info._winner,
      winningBid: info._winningBid,
      currentPhase,
    };
  }, [provider]);

  const getBidderInfo = useCallback(async (auctionAddress: string, bidder: string): Promise<BidderInfo> => {
    if (!provider) throw new Error('Provider not available');
    
    const auction = new Contract(auctionAddress, SealedBidAuctionABI, provider);
    const info = await auction.getBidderInfo(bidder);

    return {
      hasCommitted: info[0],
      hasRevealed: info[1],
      deposit: info[2],
      pendingWithdrawal: info[3],
    };
  }, [provider]);

  // Generate commitment for sealed bid
  const generateCommitment = useCallback((bidAmountEth: string): { commitment: string; secret: string; bidAmount: string } => {
    const bidAmount = parseEther(bidAmountEth);
    const secret = hexlify(randomBytes(32));
    const commitment = keccak256(solidityPacked(['uint256', 'bytes32'], [bidAmount, secret]));
    
    return {
      commitment,
      secret,
      bidAmount: bidAmount.toString(),
    };
  }, []);

  const commitBid = useCallback(async (auctionAddress: string, commitment: string, depositEth: string): Promise<void> => {
    if (!provider) throw new Error('Provider not available');
    
    const signer = await provider.getSigner();
    const auction = new Contract(auctionAddress, SealedBidAuctionABI, signer);
    
    const tx = await auction.commitBid(commitment, { value: parseEther(depositEth) });
    await tx.wait();
  }, [provider]);

  const revealBid = useCallback(async (auctionAddress: string, bidAmountEth: string, secret: string): Promise<void> => {
    if (!provider) throw new Error('Provider not available');
    
    const signer = await provider.getSigner();
    const auction = new Contract(auctionAddress, SealedBidAuctionABI, signer);
    
    const tx = await auction.revealBid(parseEther(bidAmountEth), secret);
    await tx.wait();
  }, [provider]);

  const withdraw = useCallback(async (auctionAddress: string): Promise<void> => {
    if (!provider) throw new Error('Provider not available');
    
    const signer = await provider.getSigner();
    const auction = new Contract(auctionAddress, SealedBidAuctionABI, signer);
    
    const tx = await auction.withdraw();
    await tx.wait();
  }, [provider]);

  const finalizeAuction = useCallback(async (auctionAddress: string): Promise<void> => {
    if (!provider) throw new Error('Provider not available');
    
    const signer = await provider.getSigner();
    const auction = new Contract(auctionAddress, SealedBidAuctionABI, signer);
    
    const tx = await auction.finalizeAuction();
    await tx.wait();
  }, [provider]);

  const sellerWithdraw = useCallback(async (auctionAddress: string): Promise<void> => {
    if (!provider) throw new Error('Provider not available');
    
    const signer = await provider.getSigner();
    const auction = new Contract(auctionAddress, SealedBidAuctionABI, signer);
    
    const tx = await auction.sellerWithdraw();
    await tx.wait();
  }, [provider]);

  const value: Web3ContextType = {
    account,
    chainId,
    isConnected,
    isCorrectNetwork,
    provider,
    factoryContract,
    connectWallet,
    disconnectWallet,
    switchNetwork,
    createAuction,
    getAuctionByListingId,
    getActiveAuctions,
    getSellerAuctions,
    getAuctionMetadata,
    getAuctionContract,
    getAuctionInfo,
    getBidderInfo,
    generateCommitment,
    commitBid,
    revealBid,
    withdraw,
    finalizeAuction,
    sellerWithdraw,
    formatEth: (value: bigint) => formatEther(value),
    parseEth: (value: string) => parseEther(value),
  };

  return (
    <Web3Context.Provider value={value}>
      {children}
    </Web3Context.Provider>
  );
};

export const useWeb3 = (): Web3ContextType => {
  const context = useContext(Web3Context);
  if (!context) {
    throw new Error('useWeb3 must be used within a Web3Provider');
  }
  return context;
};

// Declare ethereum on window
declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ethereum?: any;
  }
}

export default Web3Context;
