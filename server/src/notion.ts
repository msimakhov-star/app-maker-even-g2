// Notion connector: append one line to ONE page, as a paragraph block.
// One workspace through an internal integration token (NOTION_TOKEN) and one page (NOTION_PAGE_ID),
// both set in server/.env. Per-user connect is not built.
//
// Notion API facts, read from the official docs on 25 Nov 2026:
//   Append block children: PATCH https://api.notion.com/v1/blocks/{block_id}/children, body { children: [...] }
//     https://developers.notion.com/reference/patch-block-children
//     Without `position` the blocks go to the end of the page. A page id works as block_id.
//   Notion-Version header is required on every request. 2026-03-11 is the version the docs use in their examples,
//   and its upgrade guide says appending without `after` is unchanged. The docs do not name a "latest" version.
//     https://developers.notion.com/reference/versioning
//     https://developers.notion.com/guides/get-started/upgrade-guide-2026-03-11
//   A rich text item's text.content is at most 2000 characters: https://developers.notion.com/reference/request-limits
//   Errors: 401 unauthorized (bad token), 403 restricted_resource (no permission),
//     404 object_not_found (also what an unshared page returns): https://developers.notion.com/reference/status-codes
// UNVERIFIED against the live API: no token existed when this was written.

export type ConnectorResult = { ok: boolean; text: string }

export const NOTION_VERSION = '2026-03-11'
export const API_TIMEOUT_MS = 10_000
/** Notion allows 2000 per rich text item; the glasses never need that much. */
export const TEXT_CAP = 1000

const NOT_CONNECTED = 'Notion is not connected on this server'
const MESSAGES = {
  ok: 'Saved to Notion',
  empty: 'Nothing to save',
  auth: 'Notion token is not valid',
  forbidden: 'Notion integration has no access to the page',
  notShared: 'Share the Notion page with the integration',
  timeout: 'Notion took too long to answer',
  other: 'Notion could not save this',
} as const

export type NotionDeps = {
  fetch: typeof fetch
  token: string | undefined
  pageId: string | undefined
  now: () => Date
}

/** Short local time, like "25 Nov 14:05". */
export function stamp(d: Date): string {
  const day = d.getDate()
  const mon = d.toLocaleString('en-GB', { month: 'short' })
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${day} ${mon} ${hm}`
}

export function makeNotion(over: Partial<NotionDeps> = {}) {
  const deps: NotionDeps = {
    fetch: (...a) => fetch(...a),
    token: process.env.NOTION_TOKEN,
    pageId: process.env.NOTION_PAGE_ID,
    now: () => new Date(),
    ...over,
  }

  return {
    async append(args: Record<string, string>): Promise<ConnectorResult> {
      const token = deps.token?.trim()
      const pageId = deps.pageId?.trim()
      if (!token || !pageId) return { ok: false, text: NOT_CONNECTED }
      const raw = typeof args.text === 'string' ? args.text.trim() : ''
      if (!raw) return { ok: false, text: MESSAGES.empty }
      const text = raw.slice(0, TEXT_CAP)

      try {
        const res = await deps.fetch(`https://api.notion.com/v1/blocks/${encodeURIComponent(pageId)}/children`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Notion-Version': NOTION_VERSION,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            children: [
              {
                type: 'paragraph',
                paragraph: { rich_text: [{ type: 'text', text: { content: `${stamp(deps.now())} ${text}` } }] },
              },
            ],
          }),
          signal: AbortSignal.timeout(API_TIMEOUT_MS),
        })
        if (res.ok) return { ok: true, text: MESSAGES.ok }
        if (res.status === 401) return { ok: false, text: MESSAGES.auth }
        if (res.status === 403) return { ok: false, text: MESSAGES.forbidden }
        if (res.status === 404) return { ok: false, text: MESSAGES.notShared }
        return { ok: false, text: MESSAGES.other }
      } catch (e) {
        // Never log or return the error object: its text can carry request details.
        const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
        return { ok: false, text: timedOut ? MESSAGES.timeout : MESSAGES.other }
      }
    },
  }
}

export const notion = makeNotion()
