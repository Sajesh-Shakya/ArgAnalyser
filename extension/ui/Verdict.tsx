import type { Analysis, Verdict as Name } from "../solver";

export const LABEL: Record<Name, string> = {
  valid: "Supported in this thread",
  invalid: "Rejected in this thread",
  contested: "Contested",
  not_enough_debate: "Not enough debate",
};

/** The claim's standing on a 0 to 1 track with the two cut-offs marked. */
export function Verdict({ analysis }: { analysis: Analysis }) {
  const { verdict, claimStrength } = analysis;
  const judged = verdict !== "not_enough_debate";
  return (
    <section className={`verdict ${verdict}`} aria-live="polite">
      <h2>{LABEL[verdict]}</h2>
      {judged ? (
        <>
          <div className="track" role="img"
            aria-label={`Strength ${claimStrength.toFixed(2)} on a scale from 0 to 1`}>
            <span className="zone">Rejected</span>
            <span className="zone">Contested</span>
            <span className="zone">Supported</span>
            <span className="marker" style={{ left: `${claimStrength * 100}%` }} />
          </div>
          <p>Strength <strong>{claimStrength.toFixed(2)}</strong> out of 1</p>
        </>
      ) : (
        <p>Fewer than three comments argue for or against this claim.</p>
      )}
      {analysis.semanticsDisagree && (
        <p className="notice">
          The two scoring methods disagree on this verdict. Switch the method to compare.
        </p>
      )}
      <p className="muted">This is how the debate here stands, not whether the claim is true.</p>
    </section>
  );
}
