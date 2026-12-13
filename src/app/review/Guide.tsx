import { Kbd } from "@/components/ui/kbd";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";

const KEYS: [keys: string[], action: string][] = [
  [["g"], "good, then the next item"],
  [["b"], "bad, stay on the item"],
  [["s"], "not sure: set aside, then the next item"],
  [["1", "9"], "toggle the nth tag (marks bad)"],
  [["t"], "new tag"],
  [["n"], "note"],
  [["c"], "comment on the selected text, or on all of a focused prompt or response"],
  [["j", "→"], "next item"],
  [["k", "←"], "previous item"],
  [["z", "⌘Z"], "undo"],
  [["⇧Z", "⌘⇧Z"], "redo"],
  [["/"], "search"],
  [["?"], "show or hide this guide"],
  [["e"], "export"],
  [["esc"], "leave a field, or cancel a comment"],
];

export function Guide({ id }: { id: string }) {
  return (
    <section id={id} aria-label="Guide" className="rail-section">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">guide</h3>
      <dl className="mt-2 grid gap-1.5 text-sm text-muted-foreground">
        <div>
          <dt className="inline font-medium text-foreground">Good: </dt>
          <dd className="inline">you would be content to get this answer.</dd>
        </div>
        <div>
          <dt className="inline font-medium text-foreground">Bad: </dt>
          <dd className="inline">something a user would be right to complain about. Say what.</dd>
        </div>
        <div>
          <dt className="inline font-medium text-foreground">Not sure: </dt>
          <dd className="inline">set it aside. It is not a label and does not count.</dd>
        </div>
      </dl>
      <div className="mt-3 grid gap-1.5 text-sm text-muted-foreground">
        <div>Tags name a kind of failure in your words; keys 1 to 9 apply the first nine.</div>
        <div>Comments go on the exact passage: select it, then press c.</div>
        <div>This history is evidence of what users needed, not a list of expected outputs.</div>
      </div>
      <Table className="guide-keys mt-3 text-xs">
        <TableBody>
          {KEYS.map(([keys, action]) => (
            <TableRow key={action} className="border-0 hover:bg-transparent">
              <TableCell className="w-24 px-0 py-1 align-top">
                {keys.map((key, index) => (
                  <span key={key}>
                    {index > 0 ? <span className="text-muted-foreground">{keys[0] === "1" ? " to " : " "}</span> : null}
                    <Kbd>{key}</Kbd>
                  </span>
                ))}
              </TableCell>
              <TableCell className="py-1 pr-0 pl-2 align-top whitespace-normal text-muted-foreground">{action}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
