import cytoscape from "cytoscape";
import { useEffect, useRef } from "react";
import type { Graph } from "../types";

const colour = (name: string) => getComputedStyle(document.body).getPropertyValue(name).trim();

export function GraphView(props: {
  graph: Graph;
  strengths: Map<string, number>;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const cy = useRef<cytoscape.Core | null>(null);
  const select = useRef(props.onSelect);
  select.current = props.onSelect;
  // Lay out again only when nodes appear or disappear; edits just restyle.
  const shape = props.graph.nodes.map((n) => n.id).join(" ");

  useEffect(() => {
    const core = cytoscape({
      container: holder.current,
      elements: [
        ...props.graph.nodes.map((n) => ({ data: { id: n.id, label: n.kind === "claim" ? "Claim" : "" } })),
        ...props.graph.edges.map((e) => ({ data: { id: `edge:${e.from}`, source: e.from, target: e.to } })),
      ],
      style: [
        { selector: "node", style: { width: "data(size)", height: "data(size)", "background-color": "data(colour)",
          label: "data(label)", color: colour("--ink"), "font-size": 14, "text-valign": "top" } },
        { selector: "node:selected", style: { "border-width": 4, "border-color": colour("--ink") } },
        { selector: "node.off", style: { opacity: 0.25 } },
        { selector: "edge", style: { width: "data(width)", "line-color": "data(colour)",
          "target-arrow-color": "data(colour)", "target-arrow-shape": "triangle", "curve-style": "bezier" } },
        { selector: "edge.attack", style: { "line-style": "dashed", "target-arrow-shape": "tee" } },
      ],
      layout: { name: "breadthfirst", roots: [props.graph.claimId], directed: false, padding: 12 },
    });
    core.on("tap", "node", (e) => select.current(e.target.id()));
    core.on("tap", (e) => e.target === core && select.current(null));
    cy.current = core;
    return () => core.destroy();
  }, [shape]);

  useEffect(() => {
    const core = cy.current!;
    const polarity = new Map(props.graph.edges.map((e) => [e.from, e.polarity]));
    core.batch(() => {
      for (const n of props.graph.nodes) {
        const side = polarity.get(n.id);
        core.$id(n.id)
          .data({
            size: n.kind === "claim" ? 44 : 14 + 30 * props.strengths.get(n.id)!,
            colour: colour(side ? `--${side}` : "--ink"),
          })
          .toggleClass("off", !n.enabled);
      }
      for (const e of props.graph.edges) {
        core.$id(`edge:${e.from}`)
          .data({ width: 0.5 + 3 * e.w, colour: colour(`--${e.polarity}`) })
          .toggleClass("attack", e.polarity === "attack");
      }
    });
  }, [shape, props.graph, props.strengths]);

  useEffect(() => {
    cy.current?.$("node").unselect();
    if (props.selected) cy.current?.$id(props.selected).select();
  }, [shape, props.selected]);

  return (
    <>
      <div ref={holder} className="graph" aria-label="Argument graph. The Arguments view lists the same content." />
      <p className="muted">Blue solid lines support, orange dashed lines attack. Larger dots are stronger.</p>
    </>
  );
}
