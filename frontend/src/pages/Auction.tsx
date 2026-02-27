import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useWeb3 } from '../context/Web3Context';
import { useAuction } from '../hooks/useAuction';
import './Auction.css';

export function Auction() {
  const { address } = useParams<{ address: string }>();
  const { account, isConnected, isCorrectNetwork, connectWallet, switchNetwork, formatEth } = useWeb3();
  const {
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
    formatCountdown,
  } = useAuction(address || null);

  const [bidAmount, setBidAmount] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [countdown, setCountdown] = useState('');

  // Update countdown every second
  useEffect(() => {
    if (!auctionInfo) return;

    const updateCountdown = () => {
      if (auctionInfo.currentPhase === 'COMMIT') {
        setCountdown(formatCountdown(auctionInfo.commitDeadline));
      } else if (auctionInfo.currentPhase === 'REVEAL') {
        setCountdown(formatCountdown(auctionInfo.revealDeadline));
      } else {
        setCountdown('');
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [auctionInfo, formatCountdown]);

  const handleConnect = async () => {
    try {
      await connectWallet();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to connect wallet');
    }
  };

  const handleSwitchNetwork = async () => {
    try {
      await switchNetwork();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to switch network');
    }
  };

  const handlePlaceBid = async () => {
    if (!bidAmount || !depositAmount) {
      setActionError('Please enter both bid amount and deposit');
      return;
    }

    const bidNum = parseFloat(bidAmount);
    const depositNum = parseFloat(depositAmount);

    if (depositNum < bidNum) {
      setActionError('Deposit must be at least equal to your bid amount');
      return;
    }

    setActionError(null);
    setActionSuccess(null);

    try {
      await placeBid(bidAmount, depositAmount);
      setActionSuccess('Bid committed successfully! Remember to reveal during the reveal phase.');
      setBidAmount('');
      setDepositAmount('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to place bid');
    }
  };

  const handleReveal = async () => {
    setActionError(null);
    setActionSuccess(null);

    try {
      await revealStoredBid();
      setActionSuccess('Bid revealed successfully!');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reveal bid');
    }
  };

  const handleWithdraw = async () => {
    setActionError(null);
    setActionSuccess(null);

    try {
      await withdrawFunds();
      setActionSuccess('Withdrawal successful!');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to withdraw');
    }
  };

  const handleFinalize = async () => {
    setActionError(null);
    setActionSuccess(null);

    try {
      await finalize();
      setActionSuccess('Auction finalized!');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to finalize');
    }
  };

  const handleClaimFunds = async () => {
    setActionError(null);
    setActionSuccess(null);

    try {
      await claimSellerFunds();
      setActionSuccess('Funds claimed successfully!');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to claim funds');
    }
  };

  // Render wallet connection prompt
  if (!isConnected) {
    return (
      <section className="auction-page">
        <div className="wallet-prompt">
          <h2>Connectez votre portefeuille</h2>
          <p>Pour participer à cette enchère, vous devez connecter votre portefeuille MetaMask.</p>
          <button onClick={handleConnect} className="connect-btn">
            Connecter MetaMask
          </button>
          {actionError && <p className="error">{actionError}</p>}
        </div>
      </section>
    );
  }

  // Render network switch prompt
  if (!isCorrectNetwork) {
    return (
      <section className="auction-page">
        <div className="network-prompt">
          <h2>Mauvais réseau</h2>
          <p>Veuillez passer au réseau Sepolia pour participer à cette enchère.</p>
          <button onClick={handleSwitchNetwork} className="switch-btn">
            Changer de réseau
          </button>
          {actionError && <p className="error">{actionError}</p>}
        </div>
      </section>
    );
  }

  // Loading state
  if (loading && !auctionInfo) {
    return (
      <section className="auction-page">
        <div className="loading">
          <p>Chargement des données de l'enchère...</p>
        </div>
      </section>
    );
  }

  // Error state
  if (error && !auctionInfo) {
    return (
      <section className="auction-page">
        <div className="error-state">
          <h2>Erreur</h2>
          <p>{error}</p>
          <button onClick={refresh}>Réessayer</button>
        </div>
      </section>
    );
  }

  if (!auctionInfo) {
    return (
      <section className="auction-page">
        <p>Enchère non trouvée</p>
      </section>
    );
  }

  const isSeller = account?.toLowerCase() === auctionInfo.seller.toLowerCase();
  const isWinner = auctionInfo.winner !== '0x0000000000000000000000000000000000000000' && 
                   account?.toLowerCase() === auctionInfo.winner.toLowerCase();

  return (
    <section className="auction-page">
      {/* Header */}
      <div className="auction-header">
        <h1>{auctionInfo.itemName}</h1>
        <span className={`phase-badge ${auctionInfo.currentPhase.toLowerCase()}`}>
          {auctionInfo.currentPhase}
        </span>
      </div>

      {/* Status messages */}
      {actionError && <div className="alert error">{actionError}</div>}
      {actionSuccess && <div className="alert success">{actionSuccess}</div>}

      {/* Main content grid */}
      <div className="auction-content">
        {/* Left column - Auction details */}
        <div className="auction-details">
          <div className="detail-card">
            <h3>Description</h3>
            <p>{auctionInfo.itemDescription}</p>
          </div>

          <div className="detail-card">
            <h3>Informations</h3>
            <div className="info-grid">
              <div className="info-item">
                <span className="label">Prix de réserve</span>
                <span className="value">{formatEth(auctionInfo.reservePrice)} ETH</span>
              </div>
              <div className="info-item">
                <span className="label">Vendeur</span>
                <span className="value address">
                  {auctionInfo.seller.slice(0, 6)}...{auctionInfo.seller.slice(-4)}
                  {isSeller && <span className="badge">Vous</span>}
                </span>
              </div>
              <div className="info-item">
                <span className="label">Contrat</span>
                <span className="value address">
                  {address?.slice(0, 6)}...{address?.slice(-4)}
                </span>
              </div>
            </div>
          </div>

          {/* Countdown */}
          {countdown && (
            <div className="countdown-card">
              <h3>
                {auctionInfo.currentPhase === 'COMMIT' ? 'Fin des soumissions dans' : 'Fin des révélations dans'}
              </h3>
              <div className="countdown">{countdown}</div>
            </div>
          )}

          {/* Finalized results */}
          {auctionInfo.finalized && (
            <div className="detail-card results">
              <h3>Résultats de l'enchère</h3>
              {auctionInfo.winner !== '0x0000000000000000000000000000000000000000' ? (
                <div className="winner-info">
                  <p className="winner-label">Gagnant</p>
                  <p className="winner-address">
                    {auctionInfo.winner.slice(0, 6)}...{auctionInfo.winner.slice(-4)}
                    {isWinner && <span className="badge">Vous</span>}
                  </p>
                  <p className="winning-bid">
                    Enchère gagnante: <strong>{formatEth(auctionInfo.winningBid)} ETH</strong>
                  </p>
                </div>
              ) : (
                <p className="no-winner">Aucun gagnant - prix de réserve non atteint</p>
              )}
            </div>
          )}
        </div>

        {/* Right column - Actions */}
        <div className="auction-actions">
          {/* Bidder info */}
          {bidderInfo && (
            <div className="bidder-card">
              <h3>Votre participation</h3>
              <div className="bidder-info">
                <div className="info-row">
                  <span>Enchère soumise</span>
                  <span>{bidderInfo.hasCommitted ? '✓ Oui' : '✗ Non'}</span>
                </div>
                <div className="info-row">
                  <span>Enchère révélée</span>
                  <span>{bidderInfo.hasRevealed ? '✓ Oui' : '✗ Non'}</span>
                </div>
                {bidderInfo.deposit > 0n && (
                  <div className="info-row">
                    <span>Dépôt</span>
                    <span>{formatEth(bidderInfo.deposit)} ETH</span>
                  </div>
                )}
                {bidderInfo.pendingWithdrawal > 0n && (
                  <div className="info-row highlight">
                    <span>À retirer</span>
                    <span>{formatEth(bidderInfo.pendingWithdrawal)} ETH</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Commit phase - Place bid */}
          {auctionInfo.currentPhase === 'COMMIT' && !isSeller && !bidderInfo?.hasCommitted && (
            <div className="action-card">
              <h3>Placer une enchère</h3>
              <p className="hint">
                Votre enchère est scellée. Vous devrez la révéler pendant la phase de révélation.
              </p>
              <div className="form-group">
                <label>Montant de l'enchère (ETH)</label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={bidAmount}
                  onChange={(e) => setBidAmount(e.target.value)}
                  placeholder="ex: 0.1"
                />
              </div>
              <div className="form-group">
                <label>Dépôt (ETH) - doit être ≥ enchère</label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  placeholder="ex: 0.15"
                />
              </div>
              <button onClick={handlePlaceBid} disabled={loading} className="primary-btn">
                {loading ? 'Transaction en cours...' : 'Soumettre l\'enchère'}
              </button>
            </div>
          )}

          {/* Commit phase - Already committed */}
          {auctionInfo.currentPhase === 'COMMIT' && bidderInfo?.hasCommitted && (
            <div className="action-card committed">
              <h3>Enchère soumise ✓</h3>
              <p>
                Votre enchère est enregistrée. Revenez pendant la phase de révélation pour la dévoiler.
              </p>
              {storedBid && (
                <div className="stored-bid-info">
                  <p><strong>Important:</strong> Ne perdez pas l'accès à ce navigateur !</p>
                  <p className="secret-warning">
                    Votre secret est stocké localement et sera nécessaire pour révéler votre enchère.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Reveal phase - Need to reveal */}
          {auctionInfo.currentPhase === 'REVEAL' && bidderInfo?.hasCommitted && !bidderInfo?.hasRevealed && (
            <div className="action-card reveal">
              <h3>Révéler votre enchère</h3>
              {storedBid ? (
                <>
                  <p>Cliquez ci-dessous pour révéler automatiquement votre enchère.</p>
                  <button onClick={handleReveal} disabled={loading} className="primary-btn">
                    {loading ? 'Transaction en cours...' : 'Révéler l\'enchère'}
                  </button>
                </>
              ) : (
                <div className="no-stored-bid">
                  <p className="warning">
                    ⚠️ Secret non trouvé ! Si vous avez placé votre enchère depuis un autre appareil ou navigateur, 
                    vous devrez entrer manuellement votre secret.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Reveal phase - Already revealed */}
          {auctionInfo.currentPhase === 'REVEAL' && bidderInfo?.hasRevealed && (
            <div className="action-card revealed">
              <h3>Enchère révélée ✓</h3>
              <p>Votre enchère a été révélée. Attendez la fin de la période de révélation.</p>
            </div>
          )}

          {/* Ended phase - Finalize button (anyone can call) */}
          {auctionInfo.currentPhase === 'ENDED' && !auctionInfo.finalized && (
            <div className="action-card finalize">
              <h3>Finaliser l'enchère</h3>
              <p>La période d'enchère est terminée. Cliquez pour finaliser et déterminer le gagnant.</p>
              <button onClick={handleFinalize} disabled={loading} className="primary-btn">
                {loading ? 'Transaction en cours...' : 'Finaliser'}
              </button>
            </div>
          )}

          {/* Withdraw button */}
          {bidderInfo && bidderInfo.pendingWithdrawal > 0n && (
            <div className="action-card withdraw">
              <h3>Retirer vos fonds</h3>
              <p>Vous avez {formatEth(bidderInfo.pendingWithdrawal)} ETH à retirer.</p>
              <button onClick={handleWithdraw} disabled={loading} className="secondary-btn">
                {loading ? 'Transaction en cours...' : 'Retirer'}
              </button>
            </div>
          )}

          {/* Seller claim funds */}
          {isSeller && auctionInfo.finalized && auctionInfo.winner !== '0x0000000000000000000000000000000000000000' && (
            <div className="action-card seller-claim">
              <h3>Récupérer les fonds</h3>
              <p>L'enchère est terminée. Récupérez le paiement du gagnant.</p>
              <button onClick={handleClaimFunds} disabled={loading} className="primary-btn">
                {loading ? 'Transaction en cours...' : 'Récupérer'}
              </button>
            </div>
          )}

          {/* Refresh button */}
          <button onClick={refresh} disabled={loading} className="refresh-btn">
            ↻ Actualiser
          </button>
        </div>
      </div>
    </section>
  );
}
