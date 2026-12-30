import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Button } from "@primer/react";
import type { VibeReport } from "../lib/vibeCheck.ts";

interface ColumnProps {
  title: string;
  note: string;
  lines: string[];
  tone?: "judged" | "warn";
}

/**
 * Names in bold, and nothing else.
 *
 * The columns are prose, and a trait or an action named halfway through a
 * sentence is a trait you have to read the sentence to find. `vibeCheck`
 * wraps each one; this is the other half of that agreement. The split keeps
 * its delimiters, so the odd pieces are the marked ones.
 */
function emphasise(line: string): ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <b key={i}>{part.slice(2, -2)}</b>
    ) : (
      part
    ),
  );
}

function Column({ title, note, lines, tone }: ColumnProps) {
  if (!lines.length) return null;
  return (
    <div className={`vibe-col${tone ? ` ${tone}` : ""}`}>
      <h3 className="vibe-col-head">{title}</h3>
      <p className="vibe-col-note">{note}</p>
      <ul>
        {lines.map((line, i) => (
          <li key={i}>{emphasise(line)}</li>
        ))}
      </ul>
    </div>
  );
}

/** Reports that have been brought into view. One that "Put back" returns is not news. */
const seen = new WeakSet<VibeReport>();

interface Props {
  report: VibeReport;
  onDismiss: () => void;
}

/**
 * What the vibe check made of the block, in a panel of its own.
 *
 * It used to be a strip inside the stats column, which was the wrong shape
 * twice over. The calculator is pinned to exactly one screen, so anything put
 * inside it takes its height straight out of the trait list; and there is far
 * more to say now than would fit in a gap. Down here it can run as long as it
 * needs to.
 */
export function VibeReportPanel({ report, onDismiss }: Props) {
  const ref = useRef<HTMLElement>(null);

  /* It appears below the fold, under a calculator that fills the window, so
     bring it into view — the least that will do it, which keeps as much of
     the calculator on screen as will fit alongside. */
  useEffect(() => {
    if (seen.has(report)) return;
    seen.add(report);
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [report]);

  return (
    <section
      className="card vibe"
      ref={ref}
      role="status"
      aria-label="Vibe check report"
    >
      <div className="pane-head vibe-head">
        <span>
          Vibe check{" "}
          <span className="vibe-sub">What the calculator made of the block</span>
        </span>
        <Button size="small" variant="invisible" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      <div className="vibe-body">
        <Column
          title="Read off the block"
          note="Stated plainly enough that there was nothing to decide."
          lines={report.took}
        />
        <Column
          title="Judgement calls"
          tone="judged"
          note="The block says what a creature can do. The calculator wants one number for what it does in a round. Everything below is how one became the other."
          lines={report.judged}
        />
        <Column
          title="Left for you"
          tone="warn"
          note="The calculator will score a monster with a hole in it quite happily, and the answer will look right."
          lines={report.skipped}
        />
      </div>
    </section>
  );
}
