interface GeneratedPostDisplayProps {
  data: {
    title?: string;
    description?: string;
    highlights?: string[];
    estimated_value?: string;
    condition_summary?: string;
    authenticity_statement?: string;
    call_to_action?: string;
    hashtags?: string[];
    full_post?: string;
    engine_used?: string;
  };
}

export function GeneratedPostDisplay({ data }: GeneratedPostDisplayProps) {
  const title = data.title || "Annonce d'enchère";
  const description = data.description || "";
  const highlights = data.highlights || [];
  const estimatedValue = data.estimated_value;
  const conditionSummary = data.condition_summary;
  const authenticityStatement = data.authenticity_statement;
  const callToAction = data.call_to_action;
  const hashtags = data.hashtags || [];
  const fullPost = data.full_post;
  const engineUsed = data.engine_used;

  return (
    <div className="generated-post-display">
      {engineUsed && (
        <div className="post-engine-badge">
          Généré par {engineUsed === "vision+gemini" ? "Vision IA + Gemini" : engineUsed}
        </div>
      )}

      <div className="post-preview-card">
        <h4 className="post-title">{title}</h4>

        {description && (
          <div className="post-section">
            <div className="post-description">{description}</div>
          </div>
        )}

        {highlights.length > 0 && (
          <div className="post-section">
            <h5>Points forts</h5>
            <ul className="post-highlights">
              {highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        )}

        {(estimatedValue || conditionSummary) && (
          <div className="post-meta-grid">
            {estimatedValue && (
              <div className="post-meta-item">
                <span className="post-meta-label">Valeur estimée</span>
                <span className="post-meta-value">{estimatedValue}</span>
              </div>
            )}
            {conditionSummary && (
              <div className="post-meta-item">
                <span className="post-meta-label">État</span>
                <span className="post-meta-value">{conditionSummary}</span>
              </div>
            )}
          </div>
        )}

        {authenticityStatement && (
          <div className="post-authenticity">{authenticityStatement}</div>
        )}

        {callToAction && (
          <div className="post-cta">{callToAction}</div>
        )}

        {hashtags.length > 0 && (
          <div className="post-hashtags">
            {hashtags.map((tag) => (
              <span key={tag} className="hashtag">#{tag}</span>
            ))}
          </div>
        )}
      </div>

      {fullPost && (
        <details className="post-full-raw">
          <summary>Voir le post complet (texte brut)</summary>
          <pre className="post-full-text">{fullPost}</pre>
          <button
            type="button"
            className="copy-post-btn"
            onClick={() => navigator.clipboard.writeText(fullPost)}
          >
            Copier
          </button>
        </details>
      )}
    </div>
  );
}
