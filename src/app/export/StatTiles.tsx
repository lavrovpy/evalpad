import type { ExportStats } from "./derive";

const numbers = new Intl.NumberFormat("en-US");

export function StatTiles({ stats }: { stats: ExportStats }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4 lg:grid-cols-2">
      <Tile label="Reviewed" value={stats.reviewed} of={stats.total} />
      <Tile label="Bad" value={stats.bad} bad />
      <Tile label="Failure patterns" value={stats.patterns} />
      <Tile label="Comments" value={stats.comments} />
    </dl>
  );
}

export function Tile({ label, value, of, bad }: { label: string; value: number; of?: number; bad?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-2 bg-card px-4 py-3">
      <dt className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {bad ? <span className="size-2 shrink-0 rounded-full bg-bad" aria-hidden /> : null}
        {label}
      </dt>
      <dd className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-2xl font-medium text-foreground tabular-nums">{numbers.format(value)}</span>
        {of !== undefined ? <span className="text-xs text-muted-foreground tabular-nums">of {numbers.format(of)}</span> : null}
      </dd>
    </div>
  );
}
