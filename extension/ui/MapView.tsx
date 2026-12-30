import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Graph } from "../types";
import { argumentMap, type Block, type Link, type Side } from "./argumentMap";

type Line = { link: Link; d: string };
const SIDES: Side[] = ["against", "for"]; // the same way round as the verdict bar

const count = (n: number) => `${n} ${n === 1 ? "comment" : "comments"}`;

/** Two facing columns of general arguments, joined where one side answers the other. */
export function MapView(props: {
  graph: Graph;
  comment: (id: string) => { author: string; text: string };
  open: string | null;
  onOpen: (key: string | null) => void;
  onRead: (nodeId: string) => void;
  onIgnore: (nodeIds: string[], ignore: boolean) => void;
}) {
  const { graph, open, onOpen } = props;
  const { blocks, links } = useMemo(() => argumentMap(graph), [graph]);
  const [near, setNear] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const map = useRef<HTMLDivElement>(null);
  const enabled = new Map(graph.nodes.map((n) => [n.id, n.enabled]));
  const off = (b: Block) => b.nodes.every((id) => !enabled.get(id));
  const chosen = blocks.find((b) => b.key === open);

  useLayoutEffect(() => {
    const holder = map.current;
    if (!holder) return;
    const draw = () => {
      const box = holder.getBoundingClientRect();
      const at = new Map([...holder.querySelectorAll<HTMLElement>("[data-key]")].map((el) => {
        const r = el.getBoundingClientRect();
        const left = el.dataset.side === "against";
        return [el.dataset.key!, { x: (left ? r.right : r.left) - box.left, y: r.top + r.height / 2 - box.top }];
      }));
      setLines(links.flatMap((link) => {
        const [a, b] = [at.get(link.from), at.get(link.to)];
        if (link.polarity !== "attack" || !a || !b) return [];
        const middle = (a.x + b.x) / 2;
        return [{ link, d: `M${a.x} ${a.y}C${middle} ${a.y} ${middle} ${b.y} ${b.x} ${b.y}` }];
      }));
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(holder);
    return () => watch.disconnect();
  }, [links, chosen]);

  if (chosen) {
    return <Focus {...props} block={chosen} blocks={blocks} links={links} off={off(chosen)} />;
  }

  const touches = (link: Link, key: string) => link.from === key || link.to === key;
  const linked = (key: string) => !near || key === near || links.some((l) => touches(l, near) && touches(l, key));
  return (
    <>
      <p className="muted">Lines join arguments that answer each other. Click one to see who makes it and what
        was said back.</p>
      <div className="map" ref={map}>
        <svg aria-hidden="true">
          {lines.map(({ link, d }) => (
            <path key={`${link.from} ${link.to}`} d={d} strokeWidth={Math.min(1 + link.count, 6)}
              className={`${blocks.find((b) => b.key === link.from)!.side}${near ? (touches(link, near) ? " near" : " far") : ""}`} />
          ))}
        </svg>
        {SIDES.map((side) => (
          <section key={side}>
            <h3 className={side}>{side === "for" ? "For" : "Against"}</h3>
            {blocks.filter((b) => b.side === side).map((b) => (
              <button key={b.key} data-key={b.key} data-side={side}
                className={`block ${side} ${b.kind}${off(b) ? " off" : ""}${linked(b.key) ? "" : " far"}`}
                onClick={() => onOpen(b.key)}
                onMouseEnter={() => setNear(b.key)} onMouseLeave={() => setNear(null)}
                onFocus={() => setNear(b.key)} onBlur={() => setNear(null)}>
                <span className="title">{b.title}</span>
                <small>{off(b) ? "Ignored" : count(b.comments.length)}</small>
              </button>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

function Focus(props: Parameters<typeof MapView>[0] & { block: Block; blocks: Block[]; links: Link[]; off: boolean }) {
  const { block, blocks, links, off, comment } = props;
  const [all, setAll] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    setAll(false);
    back.current?.focus({ preventScroll: true });
    back.current?.scrollIntoView({ block: "nearest" });
  }, [block.key]);

  const nodeOf = new Map(props.graph.nodes.flatMap((n) => (n.members ?? [n.id]).map((id) => [id, n.id])));
  const shown = all ? block.comments : block.comments.slice(0, 5);
  const related = (heading: string, end: "from" | "to", polarity: Link["polarity"]) => {
    const its = links.filter((l) => l.polarity === polarity && l[end === "from" ? "to" : "from"] === block.key);
    return its.length > 0 && (
      <section>
        <h4>{heading}</h4>
        {its.map((l) => {
          const other = blocks.find((b) => b.key === l[end])!;
          return (
            <button key={other.key} className={`block ${other.side} ${other.kind}`} onClick={() => props.onOpen(other.key)}>
              <span className="title">{other.title}</span>
              <small>{l.count} {l.count === 1 ? "reply" : "replies"}</small>
            </button>
          );
        })}
      </section>
    );
  };

  return (
    <div className="focus">
      <button ref={back} className="link" onClick={() => props.onOpen(null)}>Back to the map</button>
      <h3 className={`${block.side}${off ? " off" : ""}`}>{block.title}</h3>
      <div className="actions">
        <button aria-pressed={off} onClick={() => props.onIgnore(block.nodes, !off)}>
          {off ? "Ignored" : block.kind === "argument" ? "Ignore this argument" : "Ignore"}
        </button>
      </div>
      {related("Disputed by", "from", "attack")}
      {related("Backed up by", "from", "support")}
      {related("Said in reply to", "to", "attack")}
      {related("Adds to", "to", "support")}
      <h4>{block.kind === "argument" ? `Made in ${count(block.comments.length)}` : count(block.comments.length)}</h4>
      <ul className="sources">
        {shown.map((id) => (
          <li key={id}>
            <button onClick={() => props.onRead(nodeOf.get(id)!)}>
              <strong>{comment(id).author}</strong>
              <span>{comment(id).text}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length < block.comments.length && (
        <button className="link" onClick={() => setAll(true)}>Show {block.comments.length - shown.length} more</button>
      )}
    </div>
  );
}
