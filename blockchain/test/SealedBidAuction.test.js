/**
 * @file SealedBidAuction.test.js
 * @description Comprehensive test suite for SealedBidAuction contract
 * 
 * Tests cover:
 * - Deployment and initialization
 * - Commit phase functionality
 * - Reveal phase functionality
 * - Auction finalization
 * - Withdrawal patterns
 * - Security protections
 * - Edge cases
 */

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

describe("SealedBidAuction", function () {
  // ============================================================
  // TEST CONFIGURATION
  // ============================================================
  
  // Auction parameters for testing
  const RESERVE_PRICE = ethers.parseEther("0.5"); // 0.5 ETH
  const COMMIT_DURATION = 3600; // 1 hour
  const REVEAL_DURATION = 1800; // 30 minutes

  // ============================================================
  // FIXTURES
  // ============================================================
  
  /**
   * Deploy a fresh contract for each test
   * Uses loadFixture for efficient test isolation
   */
  async function deployAuctionFixture() {
    const [seller, bidder1, bidder2, bidder3, nonParticipant] = await ethers.getSigners();
    
    const SealedBidAuction = await ethers.getContractFactory("SealedBidAuction");
    const auction = await SealedBidAuction.deploy(
      seller.address,
      RESERVE_PRICE,
      COMMIT_DURATION,
      REVEAL_DURATION
    );
    
    return { auction, seller, bidder1, bidder2, bidder3, nonParticipant };
  }
  
  /**
   * Helper function to create a valid commitment
   * @param {string} bidder - Bidder address
   * @param {BigInt} amount - Bid amount in wei
   * @param {string} secret - Secret phrase
   * @returns {Object} { commitment, secret }
   */
  function createCommitment(bidder, amount, secretPhrase) {
    const secret = ethers.keccak256(ethers.toUtf8Bytes(secretPhrase));
    const commitment = ethers.keccak256(
      ethers.solidityPacked(
        ["address", "uint256", "bytes32"],
        [bidder, amount, secret]
      )
    );
    return { commitment, secret };
  }

  // ============================================================
  // DEPLOYMENT TESTS
  // ============================================================
  
  describe("Deployment", function () {
    it("Should set the correct seller", async function () {
      const { auction, seller } = await loadFixture(deployAuctionFixture);
      expect(await auction.seller()).to.equal(seller.address);
    });
    
    it("Should set the correct reserve price", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      expect(await auction.reservePrice()).to.equal(RESERVE_PRICE);
    });
    
    it("Should set correct deadlines", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      
      const deployTime = await time.latest();
      const commitDeadline = await auction.commitDeadline();
      const revealDeadline = await auction.revealDeadline();
      
      // Commit deadline should be approximately deployTime + COMMIT_DURATION
      expect(commitDeadline).to.be.closeTo(
        BigInt(deployTime) + BigInt(COMMIT_DURATION),
        BigInt(5) // Allow 5 second tolerance
      );
      
      // Reveal deadline should be commitDeadline + REVEAL_DURATION
      expect(revealDeadline).to.equal(commitDeadline + BigInt(REVEAL_DURATION));
    });
    
    it("Should initialize with zero highest bid", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      expect(await auction.highestBid()).to.equal(0);
      expect(await auction.highestBidder()).to.equal(ethers.ZeroAddress);
    });
    
    it("Should start in commit phase (phase 0)", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      expect(await auction.getAuctionPhase()).to.equal(0);
    });
    
    it("Should revert with zero commit duration", async function () {
      const [seller] = await ethers.getSigners();
      const SealedBidAuction = await ethers.getContractFactory("SealedBidAuction");
      await expect(
        SealedBidAuction.deploy(seller.address, RESERVE_PRICE, 0, REVEAL_DURATION)
      ).to.be.revertedWithCustomError(SealedBidAuction, "InvalidDeadlines");
    });
    
    it("Should revert with zero reveal duration", async function () {
      const [seller] = await ethers.getSigners();
      const SealedBidAuction = await ethers.getContractFactory("SealedBidAuction");
      await expect(
        SealedBidAuction.deploy(seller.address, RESERVE_PRICE, COMMIT_DURATION, 0)
      ).to.be.revertedWithCustomError(SealedBidAuction, "InvalidDeadlines");
    });
  });

  // ============================================================
  // COMMIT PHASE TESTS
  // ============================================================
  
  describe("Commit Phase", function () {
    it("Should allow bidder to commit a bid", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const deposit = ethers.parseEther("1.5");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await expect(
        auction.connect(bidder1).commitBid(commitment, { value: deposit })
      ).to.emit(auction, "BidCommitted")
        .withArgs(bidder1.address, commitment, deposit);
      
      // Verify bid was stored
      const bid = await auction.getBid(bidder1.address);
      expect(bid.commitment).to.equal(commitment);
      expect(bid.deposit).to.equal(deposit);
      expect(bid.revealed).to.be.false;
    });
    
    it("Should prevent double commitment from same address", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const deposit = ethers.parseEther("1");
      const { commitment } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      // First commit succeeds
      await auction.connect(bidder1).commitBid(commitment, { value: deposit });
      
      // Second commit fails
      const { commitment: commitment2 } = createCommitment(bidder1.address, bidAmount, "secret2");
      await expect(
        auction.connect(bidder1).commitBid(commitment2, { value: deposit })
      ).to.be.revertedWithCustomError(auction, "AlreadyCommitted");
    });
    
    it("Should reject zero deposit", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const { commitment } = createCommitment(bidder1.address, ethers.parseEther("1"), "secret1");
      
      await expect(
        auction.connect(bidder1).commitBid(commitment, { value: 0 })
      ).to.be.revertedWithCustomError(auction, "ZeroDeposit");
    });
    
    it("Should reject commits after commit phase ends", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      // Advance time past commit deadline
      await time.increase(COMMIT_DURATION + 1);
      
      const { commitment } = createCommitment(bidder1.address, ethers.parseEther("1"), "secret1");
      
      await expect(
        auction.connect(bidder1).commitBid(commitment, { value: ethers.parseEther("1") })
      ).to.be.revertedWithCustomError(auction, "NotCommitPhase");
    });
    
    it("Should allow multiple different bidders to commit", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployAuctionFixture);
      
      const bid1Amount = ethers.parseEther("1");
      const bid2Amount = ethers.parseEther("2");
      
      const { commitment: commitment1 } = createCommitment(bidder1.address, bid1Amount, "secret1");
      const { commitment: commitment2 } = createCommitment(bidder2.address, bid2Amount, "secret2");
      
      await auction.connect(bidder1).commitBid(commitment1, { value: bid1Amount });
      await auction.connect(bidder2).commitBid(commitment2, { value: bid2Amount });
      
      // Both bids should be stored
      const bid1 = await auction.getBid(bidder1.address);
      const bid2 = await auction.getBid(bidder2.address);
      
      expect(bid1.commitment).to.equal(commitment1);
      expect(bid2.commitment).to.equal(commitment2);
    });
  });

  // ============================================================
  // REVEAL PHASE TESTS
  // ============================================================
  
  describe("Reveal Phase", function () {
    it("Should transition to reveal phase after commit deadline", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      
      // Initially in commit phase
      expect(await auction.getAuctionPhase()).to.equal(0);
      
      // Advance to reveal phase
      await time.increase(COMMIT_DURATION + 1);
      
      expect(await auction.getAuctionPhase()).to.equal(1);
    });
    
    it("Should allow valid bid reveal", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const deposit = ethers.parseEther("1.5");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      // Commit
      await auction.connect(bidder1).commitBid(commitment, { value: deposit });
      
      // Advance to reveal phase
      await time.increase(COMMIT_DURATION + 1);
      
      // Reveal
      await expect(
        auction.connect(bidder1).revealBid(bidAmount, secret)
      ).to.emit(auction, "BidRevealed")
        .withArgs(bidder1.address, bidAmount, true); // true = is highest bid
      
      // Verify state updates
      expect(await auction.highestBid()).to.equal(bidAmount);
      expect(await auction.highestBidder()).to.equal(bidder1.address);
      
      // Verify excess deposit available for withdrawal
      const excessDeposit = deposit - bidAmount;
      expect(await auction.pendingWithdrawals(bidder1.address)).to.equal(excessDeposit);
    });
    
    it("Should reject reveal before reveal phase", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      // Try to reveal during commit phase
      await expect(
        auction.connect(bidder1).revealBid(bidAmount, secret)
      ).to.be.revertedWithCustomError(auction, "NotRevealPhase");
    });
    
    it("Should reject reveal after reveal phase", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      // Advance past reveal deadline
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      
      await expect(
        auction.connect(bidder1).revealBid(bidAmount, secret)
      ).to.be.revertedWithCustomError(auction, "NotRevealPhase");
    });
    
    it("Should reject reveal from non-committed bidder", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      // Advance to reveal phase without committing
      await time.increase(COMMIT_DURATION + 1);
      
      const { secret } = createCommitment(bidder1.address, ethers.parseEther("1"), "secret1");
      
      await expect(
        auction.connect(bidder1).revealBid(ethers.parseEther("1"), secret)
      ).to.be.revertedWithCustomError(auction, "NotCommitted");
    });
    
    it("Should reject invalid commitment (wrong amount)", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      
      // Try to reveal with different amount
      const wrongAmount = ethers.parseEther("2");
      await expect(
        auction.connect(bidder1).revealBid(wrongAmount, secret)
      ).to.be.revertedWithCustomError(auction, "InvalidCommitment");
    });
    
    it("Should reject invalid commitment (wrong secret)", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment } = createCommitment(bidder1.address, bidAmount, "secret1");
      const { secret: wrongSecret } = createCommitment(bidder1.address, bidAmount, "wrongsecret");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      
      await expect(
        auction.connect(bidder1).revealBid(bidAmount, wrongSecret)
      ).to.be.revertedWithCustomError(auction, "InvalidCommitment");
    });
    
    it("Should reject reveal with amount exceeding deposit", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("2"); // Bid more than deposit
      const deposit = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: deposit });
      
      await time.increase(COMMIT_DURATION + 1);
      
      await expect(
        auction.connect(bidder1).revealBid(bidAmount, secret)
      ).to.be.revertedWithCustomError(auction, "InsufficientDeposit");
    });
    
    it("Should prevent double reveal", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      
      // First reveal succeeds
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      // Second reveal fails
      await expect(
        auction.connect(bidder1).revealBid(bidAmount, secret)
      ).to.be.revertedWithCustomError(auction, "AlreadyRevealed");
    });
  });

  // ============================================================
  // MULTIPLE BIDDERS COMPETITION TEST
  // ============================================================
  
  describe("Multiple Bidders Competition", function () {
    it("Should correctly determine winner among multiple bidders", async function () {
      const { auction, bidder1, bidder2, bidder3 } = await loadFixture(deployAuctionFixture);
      
      // Setup bids: bidder2 has highest bid
      const bid1Amount = ethers.parseEther("0.8");
      const bid2Amount = ethers.parseEther("1.5"); // Highest
      const bid3Amount = ethers.parseEther("1.0");
      
      const { commitment: c1, secret: s1 } = createCommitment(bidder1.address, bid1Amount, "secret1");
      const { commitment: c2, secret: s2 } = createCommitment(bidder2.address, bid2Amount, "secret2");
      const { commitment: c3, secret: s3 } = createCommitment(bidder3.address, bid3Amount, "secret3");
      
      // All bidders commit
      await auction.connect(bidder1).commitBid(c1, { value: bid1Amount });
      await auction.connect(bidder2).commitBid(c2, { value: bid2Amount });
      await auction.connect(bidder3).commitBid(c3, { value: bid3Amount });
      
      // Advance to reveal phase
      await time.increase(COMMIT_DURATION + 1);
      
      // Reveal in order: bidder1, then bidder2 (becomes highest), then bidder3
      await auction.connect(bidder1).revealBid(bid1Amount, s1);
      expect(await auction.highestBid()).to.equal(bid1Amount);
      expect(await auction.highestBidder()).to.equal(bidder1.address);
      
      await auction.connect(bidder2).revealBid(bid2Amount, s2);
      expect(await auction.highestBid()).to.equal(bid2Amount);
      expect(await auction.highestBidder()).to.equal(bidder2.address);
      
      // Bidder1's deposit should now be in pending withdrawals
      expect(await auction.pendingWithdrawals(bidder1.address)).to.equal(bid1Amount);
      
      await auction.connect(bidder3).revealBid(bid3Amount, s3);
      // Bidder2 should still be highest
      expect(await auction.highestBid()).to.equal(bid2Amount);
      expect(await auction.highestBidder()).to.equal(bidder2.address);
      
      // Bidder3's deposit should be in pending withdrawals (lost)
      expect(await auction.pendingWithdrawals(bidder3.address)).to.equal(bid3Amount);
    });
    
    it("Should handle reveal order correctly (highest bid revealed first)", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployAuctionFixture);
      
      const bid1 = ethers.parseEther("0.8");
      const bid2 = ethers.parseEther("1.5"); // Highest bid
      
      const { commitment: c1, secret: s1 } = createCommitment(bidder1.address, bid1, "secret1");
      const { commitment: c2, secret: s2 } = createCommitment(bidder2.address, bid2, "secret2");
      
      await auction.connect(bidder1).commitBid(c1, { value: bid1 });
      await auction.connect(bidder2).commitBid(c2, { value: bid2 });
      
      await time.increase(COMMIT_DURATION + 1);
      
      // Reveal highest first
      await auction.connect(bidder2).revealBid(bid2, s2);
      expect(await auction.highestBid()).to.equal(bid2);
      
      // Then reveal lower bid
      await auction.connect(bidder1).revealBid(bid1, s1);
      
      // Bidder2 should still be highest
      expect(await auction.highestBid()).to.equal(bid2);
      expect(await auction.highestBidder()).to.equal(bidder2.address);
      
      // Bidder1 should have pending withdrawal
      expect(await auction.pendingWithdrawals(bidder1.address)).to.equal(bid1);
    });
  });

  // ============================================================
  // FINALIZATION TESTS
  // ============================================================
  
  describe("Auction Finalization", function () {
    it("Should finalize with winner when reserve met", async function () {
      const { auction, seller, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1"); // Above reserve of 0.5 ETH
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      await time.increase(REVEAL_DURATION + 1);
      
      await expect(auction.finalizeAuction())
        .to.emit(auction, "AuctionFinalized")
        .withArgs(bidder1.address, bidAmount, true);
      
      expect(await auction.finalized()).to.be.true;
      expect(await auction.sellerPendingWithdrawal()).to.equal(bidAmount);
    });
    
    it("Should refund highest bidder when reserve not met", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("0.3"); // Below reserve of 0.5 ETH
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      await time.increase(REVEAL_DURATION + 1);
      
      await expect(auction.finalizeAuction())
        .to.emit(auction, "AuctionFinalized")
        .withArgs(ethers.ZeroAddress, 0, false);
      
      // Bidder should be refunded
      expect(await auction.pendingWithdrawals(bidder1.address)).to.equal(bidAmount);
      expect(await auction.sellerPendingWithdrawal()).to.equal(0);
    });
    
    it("Should handle no bids scenario", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      
      // Skip to end without any bids
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      
      await expect(auction.finalizeAuction())
        .to.emit(auction, "AuctionFinalized")
        .withArgs(ethers.ZeroAddress, 0, false);
      
      expect(await auction.finalized()).to.be.true;
    });
    
    it("Should reject finalization before reveal phase ends", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      // Still in reveal phase
      await expect(auction.finalizeAuction())
        .to.be.revertedWithCustomError(auction, "AuctionNotEnded");
    });
    
    it("Should prevent double finalization", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      
      await auction.finalizeAuction();
      
      await expect(auction.finalizeAuction())
        .to.be.revertedWithCustomError(auction, "AuctionAlreadyFinalized");
    });
    
    it("Should allow anyone to finalize", async function () {
      const { auction, nonParticipant } = await loadFixture(deployAuctionFixture);
      
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      
      // Non-participant can finalize
      await expect(auction.connect(nonParticipant).finalizeAuction())
        .to.emit(auction, "AuctionFinalized");
    });
  });

  // ============================================================
  // WITHDRAWAL TESTS
  // ============================================================
  
  describe("Withdrawals", function () {
    it("Should allow losing bidder to withdraw", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployAuctionFixture);
      
      const bid1 = ethers.parseEther("0.8");
      const bid2 = ethers.parseEther("1.5");
      
      const { commitment: c1, secret: s1 } = createCommitment(bidder1.address, bid1, "secret1");
      const { commitment: c2, secret: s2 } = createCommitment(bidder2.address, bid2, "secret2");
      
      await auction.connect(bidder1).commitBid(c1, { value: bid1 });
      await auction.connect(bidder2).commitBid(c2, { value: bid2 });
      
      await time.increase(COMMIT_DURATION + 1);
      
      await auction.connect(bidder1).revealBid(bid1, s1);
      await auction.connect(bidder2).revealBid(bid2, s2);
      
      await time.increase(REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      // Bidder1 (loser) should be able to withdraw
      const balanceBefore = await ethers.provider.getBalance(bidder1.address);
      
      await expect(auction.connect(bidder1).withdraw())
        .to.emit(auction, "Withdrawal")
        .withArgs(bidder1.address, bid1);
      
      const balanceAfter = await ethers.provider.getBalance(bidder1.address);
      
      // Balance should increase (minus gas)
      expect(balanceAfter).to.be.greaterThan(balanceBefore);
    });
    
    it("Should allow seller to withdraw when reserve met", async function () {
      const { auction, seller, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      await time.increase(REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      const sellerBalanceBefore = await ethers.provider.getBalance(seller.address);
      
      await expect(auction.connect(seller).sellerWithdraw())
        .to.emit(auction, "SellerWithdrawal")
        .withArgs(seller.address, bidAmount);
      
      const sellerBalanceAfter = await ethers.provider.getBalance(seller.address);
      expect(sellerBalanceAfter).to.be.greaterThan(sellerBalanceBefore);
    });
    
    it("Should reject seller withdrawal when reserve not met", async function () {
      const { auction, seller, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("0.3"); // Below reserve
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      await time.increase(REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      await expect(auction.connect(seller).sellerWithdraw())
        .to.be.revertedWithCustomError(auction, "NothingToWithdraw");
    });
    
    it("Should reject non-seller from calling sellerWithdraw", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      await expect(auction.connect(bidder1).sellerWithdraw())
        .to.be.revertedWithCustomError(auction, "OnlySeller");
    });
    
    it("Should reject withdrawal before finalization", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      // Try to withdraw before finalization
      await expect(auction.connect(bidder1).withdraw())
        .to.be.revertedWithCustomError(auction, "AuctionNotFinalized");
    });
    
    it("Should reject withdrawal with nothing to withdraw", async function () {
      const { auction, nonParticipant } = await loadFixture(deployAuctionFixture);
      
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      await expect(auction.connect(nonParticipant).withdraw())
        .to.be.revertedWithCustomError(auction, "NothingToWithdraw");
    });
    
    it("Should allow unrevealed bidder to withdraw after finalization", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployAuctionFixture);
      
      const bid1 = ethers.parseEther("1");
      const bid2 = ethers.parseEther("1.5");
      
      const { commitment: c1, secret: s1 } = createCommitment(bidder1.address, bid1, "secret1");
      const { commitment: c2, secret: s2 } = createCommitment(bidder2.address, bid2, "secret2");
      
      await auction.connect(bidder1).commitBid(c1, { value: bid1 });
      await auction.connect(bidder2).commitBid(c2, { value: bid2 });
      
      await time.increase(COMMIT_DURATION + 1);
      
      // Only bidder2 reveals
      await auction.connect(bidder2).revealBid(bid2, s2);
      
      await time.increase(REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      // Bidder1 (didn't reveal) should still be able to withdraw deposit
      await expect(auction.connect(bidder1).withdraw())
        .to.emit(auction, "Withdrawal")
        .withArgs(bidder1.address, bid1);
    });
    
    it("Should prevent double withdrawal", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployAuctionFixture);
      
      const bid1 = ethers.parseEther("0.8");
      const bid2 = ethers.parseEther("1.5");
      
      const { commitment: c1, secret: s1 } = createCommitment(bidder1.address, bid1, "secret1");
      const { commitment: c2, secret: s2 } = createCommitment(bidder2.address, bid2, "secret2");
      
      await auction.connect(bidder1).commitBid(c1, { value: bid1 });
      await auction.connect(bidder2).commitBid(c2, { value: bid2 });
      
      await time.increase(COMMIT_DURATION + 1);
      
      await auction.connect(bidder1).revealBid(bid1, s1);
      await auction.connect(bidder2).revealBid(bid2, s2);
      
      await time.increase(REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      // First withdrawal succeeds
      await auction.connect(bidder1).withdraw();
      
      // Second withdrawal fails
      await expect(auction.connect(bidder1).withdraw())
        .to.be.revertedWithCustomError(auction, "NothingToWithdraw");
    });
  });

  // ============================================================
  // VIEW FUNCTIONS TESTS
  // ============================================================
  
  describe("View Functions", function () {
    it("Should correctly return auction info", async function () {
      const { auction, seller } = await loadFixture(deployAuctionFixture);
      
      const info = await auction.getAuctionInfo();
      
      expect(info._seller).to.equal(seller.address);
      expect(info._reservePrice).to.equal(RESERVE_PRICE);
      expect(info._highestBid).to.equal(0);
      expect(info._highestBidder).to.equal(ethers.ZeroAddress);
      expect(info._finalized).to.be.false;
    });
    
    it("Should return correct phase time remaining", async function () {
      const { auction } = await loadFixture(deployAuctionFixture);
      
      const remaining = await auction.getPhaseTimeRemaining();
      
      // Should be close to COMMIT_DURATION (within a few seconds for block time)
      expect(remaining).to.be.closeTo(BigInt(COMMIT_DURATION), BigInt(5));
    });
    
    it("Should return pending withdrawal including unrevealed deposit", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const deposit = ethers.parseEther("1");
      const { commitment } = createCommitment(bidder1.address, deposit, "secret1");
      
      await auction.connect(bidder1).commitBid(commitment, { value: deposit });
      
      // Before finalization, pending shows 0 (unrevealed deposit not counted yet)
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      
      let pending = await auction.getPendingWithdrawal(bidder1.address);
      expect(pending).to.equal(0);
      
      await auction.finalizeAuction();
      
      // After finalization, pending should include unrevealed deposit
      pending = await auction.getPendingWithdrawal(bidder1.address);
      expect(pending).to.equal(deposit);
    });
    
    it("Should correctly create commitment hash", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const amount = ethers.parseEther("1");
      const secret = ethers.keccak256(ethers.toUtf8Bytes("test-secret"));
      
      const contractCommitment = await auction.createCommitment(bidder1.address, amount, secret);
      
      // Create same commitment off-chain
      const offChainCommitment = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "uint256", "bytes32"],
          [bidder1.address, amount, secret]
        )
      );
      
      expect(contractCommitment).to.equal(offChainCommitment);
    });
  });

  // ============================================================
  // FULL AUCTION FLOW TEST
  // ============================================================
  
  describe("Complete Auction Flow", function () {
    it("Should complete full auction lifecycle with 2 bidders", async function () {
      const { auction, seller, bidder1, bidder2 } = await loadFixture(deployAuctionFixture);
      
      console.log("    Phase 1: Commit Phase");
      
      // Bidder 1: bids 0.8 ETH
      const bid1Amount = ethers.parseEther("0.8");
      const deposit1 = ethers.parseEther("1.0"); // Extra deposit
      const { commitment: c1, secret: s1 } = createCommitment(bidder1.address, bid1Amount, "bidder1-secret");
      
      // Bidder 2: bids 1.2 ETH (winner)
      const bid2Amount = ethers.parseEther("1.2");
      const deposit2 = ethers.parseEther("1.5"); // Extra deposit
      const { commitment: c2, secret: s2 } = createCommitment(bidder2.address, bid2Amount, "bidder2-secret");
      
      // Both commit
      await auction.connect(bidder1).commitBid(c1, { value: deposit1 });
      await auction.connect(bidder2).commitBid(c2, { value: deposit2 });
      
      console.log("    Phase 2: Reveal Phase");
      
      // Advance to reveal phase
      await time.increase(COMMIT_DURATION + 1);
      expect(await auction.getAuctionPhase()).to.equal(1);
      
      // Both reveal
      await auction.connect(bidder1).revealBid(bid1Amount, s1);
      await auction.connect(bidder2).revealBid(bid2Amount, s2);
      
      // Verify highest bid
      expect(await auction.highestBid()).to.equal(bid2Amount);
      expect(await auction.highestBidder()).to.equal(bidder2.address);
      
      console.log("    Phase 3: Finalization");
      
      // Advance past reveal deadline
      await time.increase(REVEAL_DURATION + 1);
      expect(await auction.getAuctionPhase()).to.equal(2);
      
      // Finalize
      await auction.finalizeAuction();
      expect(await auction.getAuctionPhase()).to.equal(3);
      
      // Verify reserve was met
      expect(await auction.sellerPendingWithdrawal()).to.equal(bid2Amount);
      
      console.log("    Phase 4: Withdrawals");
      
      // Record balances
      const sellerBalanceBefore = await ethers.provider.getBalance(seller.address);
      const bidder1BalanceBefore = await ethers.provider.getBalance(bidder1.address);
      const bidder2BalanceBefore = await ethers.provider.getBalance(bidder2.address);
      
      // Losing bidder withdraws full deposit
      await auction.connect(bidder1).withdraw();
      
      // Winner withdraws excess deposit (deposit2 - bid2Amount)
      const winnerExcess = deposit2 - bid2Amount;
      expect(await auction.pendingWithdrawals(bidder2.address)).to.equal(winnerExcess);
      await auction.connect(bidder2).withdraw();
      
      // Seller withdraws winning bid
      await auction.connect(seller).sellerWithdraw();
      
      // Verify balances increased (exact amounts would need gas calculation)
      const sellerBalanceAfter = await ethers.provider.getBalance(seller.address);
      const bidder1BalanceAfter = await ethers.provider.getBalance(bidder1.address);
      const bidder2BalanceAfter = await ethers.provider.getBalance(bidder2.address);
      
      expect(sellerBalanceAfter).to.be.greaterThan(sellerBalanceBefore);
      expect(bidder1BalanceAfter).to.be.greaterThan(bidder1BalanceBefore);
      expect(bidder2BalanceAfter).to.be.greaterThan(bidder2BalanceBefore);
      
      console.log("    ✓ Full auction completed successfully");
    });
    
    it("Should handle auction where reserve is not met", async function () {
      const { auction, seller, bidder1 } = await loadFixture(deployAuctionFixture);
      
      // Bid below reserve
      const bidAmount = ethers.parseEther("0.3"); // Reserve is 0.5 ETH
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "low-bid");
      
      await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      
      await time.increase(COMMIT_DURATION + 1);
      await auction.connect(bidder1).revealBid(bidAmount, secret);
      
      await time.increase(REVEAL_DURATION + 1);
      await auction.finalizeAuction();
      
      // Seller should have nothing
      expect(await auction.sellerPendingWithdrawal()).to.equal(0);
      
      // Bidder should get full refund
      const bidder1Balance = await ethers.provider.getBalance(bidder1.address);
      await auction.connect(bidder1).withdraw();
      const bidder1BalanceAfter = await ethers.provider.getBalance(bidder1.address);
      
      expect(bidder1BalanceAfter).to.be.greaterThan(bidder1Balance);
      
      // Seller withdrawal should fail
      await expect(auction.connect(seller).sellerWithdraw())
        .to.be.revertedWithCustomError(auction, "NothingToWithdraw");
    });
  });

  // ============================================================
  // GAS USAGE TESTS
  // ============================================================
  
  describe("Gas Usage", function () {
    it("Should report gas usage for main operations", async function () {
      const { auction, bidder1 } = await loadFixture(deployAuctionFixture);
      
      const bidAmount = ethers.parseEther("1");
      const { commitment, secret } = createCommitment(bidder1.address, bidAmount, "secret1");
      
      // Commit gas
      const commitTx = await auction.connect(bidder1).commitBid(commitment, { value: bidAmount });
      const commitReceipt = await commitTx.wait();
      console.log(`    Commit gas used: ${commitReceipt.gasUsed.toString()}`);
      
      await time.increase(COMMIT_DURATION + 1);
      
      // Reveal gas
      const revealTx = await auction.connect(bidder1).revealBid(bidAmount, secret);
      const revealReceipt = await revealTx.wait();
      console.log(`    Reveal gas used: ${revealReceipt.gasUsed.toString()}`);
      
      await time.increase(REVEAL_DURATION + 1);
      
      // Finalize gas
      const finalizeTx = await auction.finalizeAuction();
      const finalizeReceipt = await finalizeTx.wait();
      console.log(`    Finalize gas used: ${finalizeReceipt.gasUsed.toString()}`);
      
      // Seller withdraw gas
      const sellerWithdrawTx = await auction.sellerWithdraw();
      const sellerWithdrawReceipt = await sellerWithdrawTx.wait();
      console.log(`    Seller withdraw gas used: ${sellerWithdrawReceipt.gasUsed.toString()}`);
    });
  });
});
