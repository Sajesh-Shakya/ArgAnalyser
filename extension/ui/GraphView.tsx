import cytoscape from "cytoscape";
import { useEffect, useRef, useState } from "react";
import type { Graph } from "../types";
import { radial } from "./tree";

const colour = (name: string) => getComputedStyle(document.body).getPropertyValue(name).trim();

export function GraphView(props: {
  graph: Graph;
  strengths: Map<string, number>;
  names: Map<string, string>;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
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
        ...props.graph.nodes.map((n) => ({ data: { id: n.id, label: n.kind === "claim" ? "Claim" : (props.names.get(n.id) ?? "") } })),
        ...props.graph.edges.map((e) => ({ data: { id: `edge:${e.from}`, source: e.from, target: e.to } })),
      ],
      style: [
        { selector: "node", style: { width: "data(size)", height: "data(size)", "background-color": "data(colour)",
          label: "data(label)", color: colour("--ink"), "font-size": 11,
          "min-zoomed-font-size": 6, "text-valign": "bottom", "text-margin-y": 3 } },
        { selector: "node:selected", style: { "border-width": 5, "border-color": colour("--marker") } },
        { selector: "node.off", style: { opacity: 0.25 } },
        { selector: "edge", style: { width: "data(width)", "line-color": "data(colour)",
          "target-arrow-color": "data(colour)", "target-arrow-shape": "triangle", "curve-style": "bezier" } },
        { selector: "edge.attack", style: { "line-style": "dashed", "target-arrow-shape": "tee" } },
      ],
      layout: { name: "preset", positions: Object.fromEntries(radial(props.graph)), fit: true, padding: 16 } as cytoscape.PresetLayoutOptions,
    });
    core.on("tap", "node", (e) => select.current(e.target.id()));
    core.on("tap", (e) => e.target === core && select.current(null));
    core.on("mouseover", "node", (e) => setHover(e.target.id()));
    core.on("mouseout", "node", () => setHover(null));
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

  const hovered = hover && props.graph.nodes.find((n) => n.id === hover);
  return (
    <>
      <div ref={holder} className="graph" aria-label="Argument graph. The Arguments view lists the same content." />
      <p className="muted peek">
        {hovered
          ? <><strong>{props.names.get(hovered.id) ?? "Claim"}</strong> {hovered.text}</>
          : "Solid lines back, dashed lines dispute. Bigger dots are stronger. Point at one to preview it."}
      </p>
    </>
  );
}
