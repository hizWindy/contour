/**
 * "Load the account list" (PLAN-V35 T3-4, choice 22): the chart of accounts as Xero or MYOB
 * exports it, in a sheet from the bottom on a phone and a side panel on a laptop. It can be
 * loaded again to update it. Nothing is saved until the person has seen what the file would do.
 *
 * 1. **Pick the file.** One that isn't a CSV, is empty or is over the server's limit (1 MB) is
 *    refused here in plain words. The server's own refusal (413, 422) shows under the same box.
 * 2. **The preview.** Whose list it looks like, how many accounts are new, changed and the same,
 *    how many would be switched off (the file no longer has them: lines coded to them keep them),
 *    the rows that can't be read with why, and the first accounts as they would be.
 * 3. **Load.** The sheet's one Navy button says how many: "Load 24 accounts". A double press
 *    loads once, and the same file twice changes nothing.
 */
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useLoadAccounts, usePreviewAccounts } from '@/api/hooks/finance-card'
import { useClosePanel } from '@/components/panel-frame'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { CsvField, ProblemRows } from './csv-field'
import { csvProblem } from './files'
import { cardProblemWords } from './problems'
import {
  ACCOUNT_OFF,
  ACCOUNTS_FILE_HELP,
  ACCOUNTS_SAMPLE,
  accountsLoadedToast,
  accountsPreviewWords,
  andMore,
  CANCEL,
  CHOOSE_ANOTHER,
  loadAccounts,
  NO_ACCOUNT_CHANGE,
  NO_ACCOUNT_READ,
  READING_FILE,
  ROWS_NOT_READ,
  rowWords,
} from './words'

export interface LoadAccountsProps {
  /** The biggest file the server takes, in bytes. 0 while it isn't known: only the server checks. */
  maxBytes: number
}

/** The sheet's inside. Drawn only while the sheet is open, so each opening starts with no file. */
export function LoadAccounts({ maxBytes }: LoadAccountsProps) {
  const close = useClosePanel()
  const input = useRef<HTMLInputElement>(null)
  const preview = usePreviewAccounts()
  const load = useLoadAccounts()
  // A second press lands before the button is drawn as off: this stops it at once.
  const loading = useRef(false)
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const shown = preview.data
  const failed = preview.error ?? load.error
  const busy = preview.isPending || load.isPending

  const pick = (picked: File | undefined): void => {
    if (!picked) return
    const problem = csvProblem(picked, maxBytes, 'accounts')
    setFileError(problem)
    preview.reset()
    load.reset()
    setFile(problem ? null : picked)
    if (!problem) preview.mutate({ file: picked })
  }

  const another = (): void => {
    preview.reset()
    load.reset()
    setFile(null)
    setFileError(null)
    if (input.current) {
      input.current.value = ''
      input.current.focus()
    }
  }

  // The accounts the file would leave in the list: its rows that can be read.
  const readable = shown ? shown.rows - shown.problems_total : 0
  const changes = shown ? shown.new + shown.changed + shown.switched_off : 0

  const loadNow = (): void => {
    if (!file || !shown || busy || loading.current || readable === 0) return
    loading.current = true
    load.mutate(
      { file },
      {
        onSuccess: (done) => {
          toast(accountsLoadedToast(done))
          close()
        },
        onSettled: () => {
          loading.current = false
        },
      },
    )
  }

  const more = shown ? shown.problems_total - shown.problems.length : 0
  return (
    <div className="flex flex-col gap-5" data-slot="load-accounts">
      <CsvField
        ref={input}
        error={fileError ?? (failed ? cardProblemWords(failed) : null)}
        help={ACCOUNTS_FILE_HELP}
        disabled={busy}
        onPick={pick}
      />
      {preview.isPending ? (
        <Pending label={READING_FILE}>
          <SkeletonLines count={6} />
        </Pending>
      ) : shown ? (
        <>
          <p data-slot="accounts-summary" role="status" className="text-ui text-foreground">
            {readable === 0 ? NO_ACCOUNT_READ : accountsPreviewWords(shown)}
          </p>
          {readable > 0 && changes === 0 ? (
            <p role="status" className="text-ui text-muted-foreground">
              {NO_ACCOUNT_CHANGE}
            </p>
          ) : null}
          <ProblemRows
            title={ROWS_NOT_READ}
            problems={shown.problems}
            more={more}
            rowWords={rowWords}
            moreWords={andMore}
          />
          {shown.sample.length > 0 ? (
            <section aria-label={ACCOUNTS_SAMPLE} className="flex flex-col gap-2">
              <h3 className="text-ui font-semibold">{ACCOUNTS_SAMPLE}</h3>
              <ul data-slot="accounts-sample" className="divide-y rounded-lg border">
                {shown.sample.map((account) => (
                  <li key={account.code} className="flex items-baseline gap-3 px-3 py-2 text-ui">
                    <span className="shrink-0 font-semibold tabular-nums">{account.code}</span>
                    <span className="min-w-0 flex-1 break-words">{account.name}</span>
                    <span className="shrink-0 text-caption text-muted-foreground">
                      {[account.kind, account.active ? null : ACCOUNT_OFF]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {shown && readable > 0 ? (
          <Button
            type="button"
            className="touch:h-11"
            aria-disabled={busy || undefined}
            aria-busy={load.isPending || undefined}
            onClick={loadNow}
          >
            {loadAccounts(readable)}
          </Button>
        ) : null}
        {file || fileError ? (
          <Button
            type="button"
            variant="outline"
            className="touch:h-11"
            disabled={busy}
            onClick={another}
          >
            {CHOOSE_ANOTHER}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" className="touch:h-11" onClick={close}>
          {CANCEL}
        </Button>
      </div>
    </div>
  )
}
