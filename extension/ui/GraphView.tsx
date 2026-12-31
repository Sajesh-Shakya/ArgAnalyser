import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { solve, type Semantics } from "../solver";
import type { Graph } from "../types";
import { argumentMap, type Block, type Side } from "./argumentMap";

const FIRST = 4; // comments shown before "more"

type Item = { key: string; under?: string; side: Side; row: number } &
  ({ block: Block; answers: number } | { id: string } | { more: number; of: string });
type Line = { key: string; d: string; look: string; width: number };

/** The claim and the main arguments. Opening one adds what answers it and who said it, joined to
 * it by lines, and fades the rest. */
export function GraphView(props: {
  graph: Graph;
  semantics: Semantics;
  comment: (id: string) => { author: string; text: string };
  open: ReadonlySet<string>;
  onFold: (key: string) => void;
  onRead: (nodeId: string) => void;
}) {
  const { graph, semantics, open } = props;
  const points = useMemo(() => argumentMap(graph), [graph]);
  const strengths = useMemo(() => solve(graph, semantics), [graph, semantics]);
  const [all, setAll] = useState<ReadonlySet<string>>(new Set());
  const enabled = new Map(graph.nodes.map((n) => [n.id, n.enabled]));
  const off = (b: Block) => b.nodes.every((id) => !enabled.get(id));
  const nodeOf = new Map(graph.nodes.flatMap((n) => (n.members ?? [n.id]).map((id) => [id, n.id])));
  const other = (side: Side): Side => (side === "for" ? "against" : "for");

  // One column a side. Two closed arguments can share a row; an open one has its own, and below it
  // its comments on its side and its answers on the other.
  const items: Item[] = [];
  let row = 2;
  let free: Side | null = null;
  const place = (block: Block, answers: Block[], at: number, under?: string) => {
    items.push({ key: block.key, under, side: block.side, row: at, block, answers: answers.length });
    if (!open.has(block.key)) return at;
    const shown = all.has(block.key) ? block.comments : block.comments.slice(0, FIRST);
    let mine = at;
    for (const id of shown) items.push({ key: `${block.key} ${id}`, under: block.key, side: block.side, row: ++mine, id });
    if (shown.length < block.comments.length) {
      items.push({ key: `${block.key} more`, under: block.key, side: block.side, row: ++mine,
        more: block.comments.length - shown.length, of: block.key });
    }
    let theirs = at;
    for (const answer of answers) theirs = place(answer, [], theirs + 1, block.key);
    return Math.max(mine, theirs);
  };
  for (const p of points) {
    const shares: boolean = free === p.side && !open.has(p.key);
    if (shares) place(p, p.answers, row);
    else row = place(p, p.answers, row + 1);
    free = shares || open.has(p.key) ? null : other(p.side);
  }

  // What stays bright once something is open: open arguments and everything hanging from them.
  const focused = items.some((i) => "block" in i && open.has(i.key));
  const bright = (i: Item) => !focused || open.has(i.key) || (i.under !== undefined && open.has(i.under));

  const holder = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  useLayoutEffect(() => {
    const el = holder.current;
    if (!el) return;
    const draw = () => {
      const box = el.getBoundingClientRect();
      const at = new Map([...el.querySelectorAll<HTMLElement>("[data-node]")].map((n) => {
        const r = n.getBoundingClientRect();
        return [n.dataset.node!, { left: r.left - box.left, right: r.right - box.left,
          y: r.top + r.height / 2 - box.top, bottom: r.bottom - box.top }];
      }));
      const claim = at.get("claim")!;
      const middle = (claim.left + claim.right) / 2;
      const drawn = items.map((item): Line => {
        const to = at.get(item.key)!;
        const from = item.under ? at.get(item.under)! : claim;
        const near = item.side === "against" ? to.right : to.left;
        const faded = bright(item) ? "" : " far";
        if (!item.under) { // off the shared trunk, so each line's thickness stays visible
          const { block } = item as Extract<Item, { block: Block }>;
          const strength = block.nodes.reduce((sum, id) => sum + strengths.get(id)!, 0) / block.nodes.length;
          return { key: item.key, d: `M${middle} ${to.y}H${near}`,
            look: `${block.kind === "rest" ? "rest" : block.side}${off(block) ? " off" : ""}${faded}`,
            width: block.kind === "rest" ? 1 : 1 + 5 * strength ** 2 };
        }
        const parent = items.find((i) => i.key === item.under)!;
        if (parent.side === item.side) { // a comment: down the indent beside it
          return { key: item.key, d: `M${to.left - 8} ${from.bottom}V${to.y}H${to.left}`, look: "said", width: 1 };
        }
        // An answer: out of the parent's inner side and down its half of the gutter.
        const [edge, gutter] = parent.side === "against" ? [from.right, middle - 6] : [from.left, middle + 6];
        return { key: item.key, d: `M${edge} ${from.y}H${gutter}V${to.y}H${near}`,
          look: `${item.side} answer`, width: 2 };
      });
      const end = Math.max(claim.bottom, ...items.filter((i) => !i.under).map((i) => at.get(i.key)!.y));
      setLines([{ key: "trunk", look: "trunk", width: 2, d: `M${middle} ${claim.bottom}V${end}` }, ...drawn]);
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    return () => watch.disconnect();
  }, [points, strengths, open, all]);

  const claim = graph.nodes.find((n) => n.id === graph.claimId)!;
  return (
    <>
      <p className="muted">Thicker lines are stronger arguments. Choose a box to open what answers it
        and who said it.</p>
      <div className="graph" ref={holder}>
        <svg aria-hidden="true">
          {lines.map((l) => <path key={l.key} d={l.d} className={l.look} strokeWidth={l.width} />)}
        </svg>
        <div className="root" data-node="claim" title={claim.text}>The claim</div>
        <div className="heads"><span className="against">Against</span><span className="for">For</span></div>
        {items.map((item) => {
          const shared = { key: item.key, "data-node": item.key, style: { gridRow: item.row } };
          const look = `${item.side}${bright(item) ? "" : " far"}`;
          if ("block" in item) {
            const { block, answers } = item;
            return (
              <button {...shared} key={item.key} aria-expanded={open.has(block.key)} onClick={() => props.onFold(block.key)}
                className={`box ${look} ${block.kind}${off(block) ? " off" : ""}`}>
                <span>{block.title}</span>
                <small>
                  {off(block) ? "Ignored" : `${block.comments.length} ${block.comments.length === 1 ? "comment" : "comments"}`}
                  {answers > 0 && !open.has(block.key) && `, ${answers} opposing`}
                </small>
              </button>
            );
          }
          if ("id" in item) {
            const { author, text } = props.comment(item.id);
            return (
              <button {...shared} key={item.key} className={`said ${look}`} onClick={() => props.onRead(nodeOf.get(item.id)!)}>
                <strong>{author}</strong>
                <span>{graph.points?.[item.id] ?? text}</span>
              </button>
            );
          }
          return (
            <button {...shared} key={item.key} className={`said link ${look}`}
              onClick={() => setAll((was) => new Set([...was, item.of]))}>
              {item.more} more
            </button>
          );
        })}
      </div>
    </>
  );
}
