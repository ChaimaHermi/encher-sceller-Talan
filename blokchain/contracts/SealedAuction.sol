// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title SealedAuction
 * @dev Enchère scellée : chaque enchérisseur soumet UNE SEULE offre.
 * Le plus haut prix gagne. Le vendeur reçoit le montant du gagnant.
 */
contract SealedAuction {
    struct Auction {
        address seller;
        uint256 startingPrice;
        uint256 endTime;
        address highestBidder;
        uint256 highestBid;
        bool settled;
    }

    Auction public auction;
    mapping(address => uint256) public bids;
    mapping(address => bool) public refunded;

    event AuctionCreated(address indexed seller, uint256 startingPrice, uint256 endTime);
    event BidPlaced(address indexed bidder, uint256 amount);
    event AuctionSettled(address indexed winner, uint256 amount);

    constructor(uint256 _startingPrice, uint256 _durationSeconds) {
        require(_startingPrice > 0, "Prix de depart invalide");
        require(_durationSeconds > 0, "Duree invalide");

        auction = Auction({
            seller: msg.sender,
            startingPrice: _startingPrice,
            endTime: block.timestamp + _durationSeconds,
            highestBidder: address(0),
            highestBid: 0,
            settled: false
        });

        emit AuctionCreated(msg.sender, _startingPrice, auction.endTime);
    }

    /**
     * @dev Soumettre une offre (une seule par adresse).
     * Le msg.value doit être >= startingPrice et > highestBid actuel.
     */
    function placeBid() external payable {
        require(!auction.settled, "Enchere terminee");
        require(block.timestamp < auction.endTime, "Enchere expiree");
        require(bids[msg.sender] == 0, "Vous avez deja encheri");
        require(msg.value >= auction.startingPrice, "Offre inferieure au prix minimum");
        require(msg.value > auction.highestBid, "Offre insuffisante pour battre la meilleure");

        bids[msg.sender] = msg.value;
        auction.highestBidder = msg.sender;
        auction.highestBid = msg.value;

        emit BidPlaced(msg.sender, msg.value);
    }

    /**
     * @dev Clôturer l'enchère et transférer les fonds au vendeur.
     * Appelable uniquement par le vendeur après endTime.
     */
    function settleAuction() external {
        require(!auction.settled, "Deja reglee");
        require(msg.sender == auction.seller, "Non autorise");
        require(block.timestamp >= auction.endTime, "Enchere en cours");

        auction.settled = true;

        if (auction.highestBidder != address(0)) {
            (bool ok, ) = auction.seller.call{value: auction.highestBid}("");
            require(ok, "Transfert echoue");
            emit AuctionSettled(auction.highestBidder, auction.highestBid);
        }
    }

    /**
     * @dev Rembourser les enchérisseurs perdants (hors gagnant).
     */
    function withdrawRefund() external {
        require(auction.settled, "Enchere non terminee");
        require(bids[msg.sender] > 0, "Aucune offre");
        require(msg.sender != auction.highestBidder, "Vous avez gagne");
        require(!refunded[msg.sender], "Deja rembourse");

        refunded[msg.sender] = true;
        uint256 amount = bids[msg.sender];
        bids[msg.sender] = 0;

        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "Remboursement echoue");
    }

    function getAuctionInfo()
        external
        view
        returns (
            address seller,
            uint256 startingPrice,
            uint256 endTime,
            address highestBidder,
            uint256 highestBid,
            bool settled
        )
    {
        return (
            auction.seller,
            auction.startingPrice,
            auction.endTime,
            auction.highestBidder,
            auction.highestBid,
            auction.settled
        );
    }
}
