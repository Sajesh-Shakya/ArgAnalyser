import type { Analysis, Verdict as Name } from "../solver";
import type { Row } from "./ArgumentCard";

export const LABEL: Record<Name, string> = {
  valid: "Supported in this thread",
  invalid: "Rejected in this thread",
  contested: "Contested",
  not_enough_debate: "Not enough debate",
};

/** The verdict, and a bar with one segment for each argument made directly about the claim. */
export function Verdict(props: {
  analysis: Analysis;
  tally: { for: number; against: number };
  direct: Row[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const { analysis, tally, selected, onSelect } = props;
  const live = props.direct.filter((r) => r.node.enabled && r.edge.w > 0);
  const segments = (polarity: "support" | "attack") =>
    live.filter((r) => r.edge.polarity === polarity).map((r) => (
      <button key={r.node.id} tabIndex={-1} title={`${r.author}: ${(r.point ?? r.node.text).slice(0, 120)}`}
        className={`${polarity}${r.node.id === selected ? " selected" : ""}`}
        style={{ flexGrow: r.strength * r.edge.w }} onClick={() => onSelect(r.node.id)} />
    ));
  return (
    <section className="verdict">
      <h2 aria-live="polite">{LABEL[analysis.verdict]}</h2>
      {live.length > 0 && (
        // The list below holds the same arguments, so this is hidden from screen readers.
        <div className="pull" aria-hidden="true">{segments("attack")}<i />{segments("support")}</div>
      )}
      <p className="tally">
        <span className="against"><strong>{tally.against}</strong> comments against</span>
        <span className="for"><strong>{tally.for}</strong> comments for</span>
      </p>
      {analysis.verdict === "not_enough_debate" && (
        <p>Fewer than three comments argue for or against this claim.</p>
      )}
      {live.length > 0 && <p className="muted">The bar shows strength, not numbers: evidence counts for more than opinion.</p>}
      <p className="muted">This is how the debate here stands, not whether the claim is true.</p>
    </section>
  );
}
