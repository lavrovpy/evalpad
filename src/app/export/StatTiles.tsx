import type { ExportStats } from "./derive";

const numbers = new Intl.NumberFormat("en-US");

export function StatTiles({ stats }: { stats: ExportStats }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-4 lg:grid-cols-2">
      <Tile label="Reviewed" value={stats.reviewed} of={stats.total} />
      <Tile label="Bad" value={stats.bad} bad />
      <Tile label="Failure patterns" value={stats.patterns} />
      <Tile label="Comments" value={stats.comments} />
    </dl>
  );
}

function Tile({ label, value, of, bad }: { label: string; value: number; of?: number; bad?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-2 bg-surface px-4 py-3">
      <dt className="eyebrow flex items-center gap-1.5">
        {bad ? <span className="dot" data-verdict="bad" aria-hidden /> : null}
        {label}
      </dt>
      <dd className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="numeral text-2xl text-fg">{numbers.format(value)}</span>
        {of !== undefined ? <span className="tnum text-xs text-fg-3">of {numbers.format(of)}</span> : null}
      </dd>
    </div>
  );
}
