import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { getListing, runPipelineStep, placeBid, updateListingBlockchain } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useWeb3 } from '../context/Web3Context';
import { PipelineStepper } from '../components/PipelineStepper';
import { getListingImages } from '../utils/listing';
import { API_BASE } from '../config';
import { AnalysisOutput } from '../components/AnalysisOutput';
import { PriceEstimationDisplay } from '../components/PriceEstimationDisplay';
import { GeneratedPostDisplay } from '../components/GeneratedPostDisplay';

interface Listing {
  listing_id: string;
  seller_id?: string;
  images?: { filename: string; original_name: string }[];
  image?: { filename: string; original_name: string };
  title?: string;
  category?: string;
  description?: string;
  starting_price?: number;
  participants_count?: number;
  end_time?: string;
  status: string;
  pipeline_phase?: number;
  ai_analysis?: Record<string, unknown>;
  price_estimation?: Record<string, unknown>;
  generated_post?: Record<string, unknown>;
  blockchain?: { auction_address?: string };
}

const NEXT_STEP: Record<number, { label: string; step: 'analyze' | 'estimate' | 'generate' | 'deploy' }> = {
  1: { label: 'Lancer vérification authenticité (IA)', step: 'analyze' },
  2: { label: 'Lancer estimation prix (IA)', step: 'estimate' },
  3: { label: 'Générer le post (IA)', step: 'generate' },
  4: { label: 'Déployer sur blockchain', step: 'deploy' },
};

export function ListingDetail() {
  const { listingId } = useParams<{ listingId: string }>();
  const { user } = useAuth();
  const { 
    account, 
    isConnected, 
    isCorrectNetwork, 
    connectWallet, 
    switchNetwork, 
    createAuction,
    formatEth 
  } = useWeb3();
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [bidAmount, setBidAmount] = useState('');
  const [bidSuccess, setBidSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<number>(1);
  const isSeller = user?.role === 'seller';
  const isBuyer = user?.role === 'buyer';

  // Blockchain deployment state
  const [reservePriceEth, setReservePriceEth] = useState('0.01');
  const [commitDuration, setCommitDuration] = useState('60');
  const [revealDuration, setRevealDuration] = useState('30');
  const [deployError, setDeployError] = useState<string | null>(null);
  const [deploySuccess, setDeploySuccess] = useState<string | null>(null);

  // Au chargement/refresh, afficher la phase courante
  useEffect(() => {
    if (listing?.pipeline_phase != null) {
      setActiveStep(listing.pipeline_phase);
    }
  }, [listing?.listing_id, listing?.pipeline_phase]);

  function refresh() {
    if (!listingId) return;
    getListing(listingId)
      .then(setListing)
      .catch(() => setError('Erreur'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    if (!listingId) return;
    setLoading(true);
    getListing(listingId).then(setListing).catch(() => setError('Erreur')).finally(() => setLoading(false));
  }, [listingId]);

  async function handlePipelineStep() {
    if (!listingId || !listing) return;
    const next = NEXT_STEP[listing.pipeline_phase!];
    if (!next) return;
    
    // For deploy step, we handle blockchain deployment separately
    if (next.step === 'deploy') {
      // Don't process here - it's handled by handleBlockchainDeploy
      return;
    }
    
    setActionLoading(true);
    setError(null);
    try {
      await runPipelineStep(listingId, next.step);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleBlockchainDeploy() {
    if (!listingId || !listing) return;
    
    // Validation
    const reserveNum = parseFloat(reservePriceEth);
    const commitNum = parseInt(commitDuration);
    const revealNum = parseInt(revealDuration);
    
    if (isNaN(reserveNum) || reserveNum <= 0) {
      setDeployError('Le prix de réserve doit être supérieur à 0');
      return;
    }
    if (isNaN(commitNum) || commitNum < 5) {
      setDeployError('La durée de soumission doit être d\'au moins 5 minutes');
      return;
    }
    if (isNaN(revealNum) || revealNum < 5) {
      setDeployError('La durée de révélation doit être d\'au moins 5 minutes');
      return;
    }
    
    setActionLoading(true);
    setDeployError(null);
    setDeploySuccess(null);
    
    try {
      // Get item details from listing
      const itemName = listing.title || `Listing ${listing.listing_id.slice(0, 8)}`;
      const itemDescription = listing.description || '';
      const imageUrl = listing.images?.[0]?.filename 
        ? `${API_BASE}/uploads/${listing.images[0].filename}` 
        : '';
      
      // Create auction on blockchain
      const { auctionAddress, txHash } = await createAuction(
        itemName,
        itemDescription,
        imageUrl,
        listing.listing_id,
        reservePriceEth,
        commitNum,
        revealNum
      );
      
      // Update backend with auction address
      await updateListingBlockchain(listingId, auctionAddress, txHash);
      
      setDeploySuccess(`Enchère créée! Adresse: ${auctionAddress.slice(0, 10)}...`);
      refresh();
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Erreur de déploiement');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleBid(e: React.FormEvent) {
    e.preventDefault();
    if (!listingId || !bidAmount) return;
    const amount = parseFloat(bidAmount.replace(',', '.'));
    if (isNaN(amount) || amount <= 0) {
      setError('Montant invalide');
      return;
    }
    const min = listing?.starting_price ?? 0;
    if (amount < min) {
      setError(`Le montant minimum est ${min} €`);
      return;
    }
    setActionLoading(true);
    setError(null);
    setBidSuccess(false);
    try {
      await placeBid(listingId, amount);
      setBidSuccess(true);
      setBidAmount('');
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setActionLoading(false);
    }
  }

  if (loading) return <div className="loading-screen"><div className="spinner" /></div>;
  if (error && !listing) return <p className="error">Erreur : {error}</p>;
  if (!listing) return null;

  const images = getListingImages(listing);
  // Skip pipeline_phase 4 (deploy) since it's handled by blockchain form
  const canAdvance = isSeller && listing.pipeline_phase != null && listing.pipeline_phase < 4 && NEXT_STEP[listing.pipeline_phase];
  const isAuctionActive = listing.status === 'AUCTION_ACTIVE';

  return (
    <section className="listing-detail">
      <div className="listing-header">
        <h1>{listing.title || `Listing ${listing.listing_id.slice(0, 8)}…`}</h1>
        {isSeller && <Link to="/seller/dashboard" className="back-link">← Retour</Link>}
        {isBuyer && <Link to="/buyer/catalog" className="back-link">← Retour aux enchères</Link>}
      </div>

      {/* Pipeline visible uniquement pour le vendeur — étapes cliquables */}
      {isSeller && (
        <PipelineStepper
          currentPhase={listing.pipeline_phase ?? 1}
          activeStep={activeStep}
          onStepClick={setActiveStep}
        />
      )}

      <div className="listing-content">
        <div className="listing-images">
          {images.length > 0 ? (
            images.length === 1 ? (
              <img src={`${API_BASE}/uploads/${images[0].filename}`} alt={images[0].original_name} />
            ) : (
              <div className="image-gallery">
                {images.map((img, i) => (
                  <img key={i} src={`${API_BASE}/uploads/${img.filename}`} alt={img.original_name} />
                ))}
              </div>
            )
          ) : (
            <div className="card-no-image">Pas d'image</div>
          )}
        </div>

        <div className="listing-info">
          {/* Vue acheteur : infos + formulaire enchère */}
          {isBuyer && (
            <>
              {listing.category && (
                <p><strong>Catégorie :</strong> {listing.category}</p>
              )}
              {listing.description && (
                <p><strong>Description :</strong> {listing.description}</p>
              )}
              <p><strong>Statut :</strong> {listing.status}</p>
              {listing.starting_price != null && (
                <p><strong>Prix de départ :</strong> {listing.starting_price} €</p>
              )}
              {listing.participants_count != null && (
                <p><strong>Participants :</strong> {listing.participants_count}</p>
              )}
              {listing.end_time && (
                <p><strong>Fin :</strong> {new Date(listing.end_time).toLocaleString('fr-FR')}</p>
              )}
              {isAuctionActive && (
                <div className="bid-form">
                  <h3>Proposer un prix</h3>
                  <p>Votre offre reste secrète jusqu'à la clôture. Vous ne voyez pas les offres des autres.</p>
                  <form onSubmit={handleBid}>
                    <div className="bid-input-group">
                      <input
                        type="number"
                        step="0.01"
                        min={listing.starting_price ?? 0}
                        placeholder="Montant (€)"
                        value={bidAmount}
                        onChange={(e) => setBidAmount(e.target.value)}
                      />
                      <button type="submit" className="cta" disabled={actionLoading}>
                        {actionLoading ? 'Envoi…' : 'Enchérir'}
                      </button>
                    </div>
                    {bidSuccess && <p className="bid-success">✓ Offre enregistrée (scellée)</p>}
                    {error && <p className="error">{error}</p>}
                  </form>
                </div>
              )}
            </>
          )}

          {/* Vue vendeur : contenu selon l'étape sélectionnée */}
          {isSeller && (
            <div className="pipeline-output-area">
              {activeStep === 1 && (
                <div className="pipeline-step-content step-upload">
                  <h3>1. Upload</h3>
                  <p>Images et informations du produit.</p>
                  {listing.category && (
                    <p><strong>Catégorie :</strong> {listing.category}</p>
                  )}
                  {listing.description && (
                    <p><strong>Description :</strong> {listing.description}</p>
                  )}
                  <p><strong>Statut :</strong> {listing.status}</p>
                </div>
              )}

              {activeStep === 2 && (
                <div className="pipeline-step-content step-authenticite">
                  <h3>2. Authenticité</h3>
                  {listing.ai_analysis ? (
                    <div className="ai-analysis-result">
                      <div className="ai-analysis-scroll">
                        <AnalysisOutput data={listing.ai_analysis} />
                      </div>
                    </div>
                  ) : (
                    <p className="step-pending">Lancez la vérification authenticité pour voir les résultats.</p>
                  )}
                </div>
              )}

              {activeStep === 3 && (
                <div className="pipeline-step-content step-prix">
                  <h3>3. Estimation prix</h3>
                  {listing.price_estimation ? (
                    <div className="price-estimation-section">
                      <PriceEstimationDisplay
                        data={{
                          ...listing.price_estimation,
                          starting_price: listing.starting_price ?? (listing.price_estimation as Record<string, unknown>).median,
                        }}
                      />
                    </div>
                  ) : (
                    <p className="step-pending">Lancez l'estimation prix pour voir les résultats.</p>
                  )}
                </div>
              )}

              {activeStep === 4 && (
                <div className="pipeline-step-content step-post">
                  <h3>4. Post généré</h3>
                  {listing.generated_post ? (
                    <div className="generated-post-section">
                      <GeneratedPostDisplay data={listing.generated_post as Record<string, unknown>} />
                    </div>
                  ) : (
                    <p className="step-pending">Lancez la génération du post pour voir le résultat.</p>
                  )}
                </div>
              )}

              {activeStep === 5 && (
                <div className="pipeline-step-content step-smart-contract">
                  <h3>5. Smart Contract</h3>
                  {listing.blockchain?.auction_address ? (
                    <div className="blockchain-info">
                      <p><strong>Adresse :</strong> <code>{listing.blockchain.auction_address}</code></p>
                      <Link to={`/auction/${listing.blockchain.auction_address}`} className="cta">
                        Voir l'enchère
                      </Link>
                    </div>
                  ) : !isConnected ? (
                    <div className="wallet-connect-section">
                      <p>Connectez votre portefeuille MetaMask pour déployer l'enchère sur la blockchain.</p>
                      <button 
                        onClick={() => connectWallet().catch(e => setDeployError(e.message))} 
                        className="cta metamask-btn"
                      >
                        🦊 Connecter MetaMask
                      </button>
                      {deployError && <p className="error">{deployError}</p>}
                    </div>
                  ) : !isCorrectNetwork ? (
                    <div className="network-switch-section">
                      <p>Veuillez passer au réseau Sepolia pour déployer.</p>
                      <button 
                        onClick={() => switchNetwork().catch(e => setDeployError(e.message))} 
                        className="cta"
                      >
                        Changer de réseau
                      </button>
                      {deployError && <p className="error">{deployError}</p>}
                    </div>
                  ) : (
                    <div className="deploy-form">
                      <p className="wallet-connected">
                        ✓ Connecté: {account?.slice(0, 6)}...{account?.slice(-4)}
                      </p>
                      <div className="deploy-fields">
                        <label>
                          <span>Prix de réserve (ETH)</span>
                          <input
                            type="number"
                            step="0.001"
                            min="0"
                            value={reservePriceEth}
                            onChange={(e) => setReservePriceEth(e.target.value)}
                            placeholder="0.01"
                          />
                        </label>
                        <label>
                          <span>Durée soumission (minutes)</span>
                          <input
                            type="number"
                            min="5"
                            value={commitDuration}
                            onChange={(e) => setCommitDuration(e.target.value)}
                          />
                        </label>
                        <label>
                          <span>Durée révélation (minutes)</span>
                          <input
                            type="number"
                            min="5"
                            value={revealDuration}
                            onChange={(e) => setRevealDuration(e.target.value)}
                          />
                        </label>
                      </div>
                      {deployError && <p className="error">{deployError}</p>}
                      {deploySuccess && <p className="success">{deploySuccess}</p>}
                      <button 
                        onClick={handleBlockchainDeploy} 
                        disabled={actionLoading}
                        className="cta"
                      >
                        {actionLoading ? 'Déploiement en cours...' : 'Déployer sur blockchain'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeStep === 6 && (
                <div className="pipeline-step-content step-enchere">
                  <h3>6. Enchère</h3>
                  <p><strong>Statut :</strong> {listing.status}</p>
                  {listing.starting_price != null && (
                    <p><strong>Prix de départ :</strong> {listing.starting_price} €</p>
                  )}
                  {listing.participants_count != null && (
                    <p><strong>Participants :</strong> {listing.participants_count}</p>
                  )}
                  {listing.end_time && (
                    <p><strong>Fin :</strong> {new Date(listing.end_time).toLocaleString('fr-FR')}</p>
                  )}
                  {listing.blockchain?.auction_address && (
                    <Link to={`/auction/${listing.blockchain.auction_address}`} className="cta">
                      Voir l'enchère
                    </Link>
                  )}
                </div>
              )}

              {canAdvance && (
                <button
                  className="cta pipeline-btn"
                  onClick={handlePipelineStep}
                  disabled={actionLoading}
                >
                  {actionLoading ? 'En cours…' : NEXT_STEP[listing.pipeline_phase!].label}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
