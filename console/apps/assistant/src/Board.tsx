import { useT } from "@openkaldera/app-sdk";
import { Button } from "@openkaldera/ui";
import { BlockView, type ViewBlock } from "./chat/blocks/BlockView";
import { assistantMessages } from "./messages";
import { setPins } from "./pins";

/** The pinned views, in sight while the conversation goes on. */
export function Board({ conversation, blocks }: { conversation: string; blocks: ViewBlock[] }) {
  const t = useT(assistantMessages);
  return (
    <section aria-labelledby="conv-board" className="flex min-h-0 min-w-0 flex-1 flex-col border-s border-line bg-canvas">
      <div className="flex min-h-11 shrink-0 items-center gap-2 px-3 py-1.5">
        <h2 id="conv-board" className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">
          {t("board")} <span className="font-normal tabular-nums text-fg-muted">{blocks.length}</span>
        </h2>
        <Button size="sm" variant="ghost" onClick={() => setPins(conversation, [])}>
          {t("unpinAll")}
        </Button>
      </div>
      <div tabIndex={0} role="group" aria-labelledby="conv-board" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 [&>section]:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
        {blocks.map((b) => (
          <BlockView key={b.id} block={b} conversation={conversation} />
        ))}
      </div>
    </section>
  );
}
