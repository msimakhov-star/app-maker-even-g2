// The app spec: the contract between the server (which generates it) and the
// glasses runtime (which interprets it). The LLM writes DATA in this shape,
// never code. Change this file only through a pull request the other side reviews.

export const SPEC_VERSION = 1 as const

export type StateValue = string | number | boolean

/** Gestures a generated app may use. Double tap (back/exit) and long press
 * (voice) are reserved by the runtime. */
export type Gesture = 'tap' | 'swipe_up' | 'swipe_down'
export const GESTURES: readonly Gesture[] = ['tap', 'swipe_up', 'swipe_down']

/** Connectors the server can run. A connector that writes anywhere
 * must set confirm: true so the user taps once more before it happens. */
export type ConnectorName =
  | 'notion.append'
  | 'notion.read'
  | 'telegram.send'
  | 'telegram.read'
  | 'calendar.next'
export const CONNECTORS: readonly ConnectorName[] = [
  'notion.append',
  'notion.read',
  'telegram.send',
  'telegram.read',
  'calendar.next',
]
export const WRITE_CONNECTORS: readonly ConnectorName[] = ['notion.append', 'telegram.send']

export type Action =
  | { do: 'set'; key: string; to: StateValue }
  | { do: 'add'; key: string; by: number }
  | { do: 'toggle'; key: string }
  | { do: 'go'; page: string }
  /** Runs on the server. `into` stores the text result in state. */
  | { do: 'call'; connector: ConnectorName; args?: Record<string, string>; into?: string; confirm?: boolean }
  /** Asks the LLM at run time (quiz me, summarise). Result goes into state[into]. */
  | { do: 'ask_ai'; prompt: string; into: string }

interface ContainerBase {
  /** Unique per page, max 16 chars. Becomes the SDK containerName. */
  id: string
  /** Optional layout in pixels. Omit all four to let the runtime stack containers. */
  x?: number
  y?: number
  w?: number
  h?: number
  /** The one container per page that receives gestures. Defaults to the first. */
  input?: boolean
}

export interface TextContainer extends ContainerBase {
  type: 'text'
  /** May reference state with {key}, e.g. "Count: {count}". */
  text: string
}

export interface ListContainer extends ContainerBase {
  type: 'list'
  /** Items may reference state with {key}. */
  items: string[]
  /** Runs when an item is selected. {index} and {item} are available to set actions. */
  onSelect?: Action[]
}

export type Container = TextContainer | ListContainer

export interface MenuItem {
  /** Max 32 UTF-8 bytes. Shown in the glasses contextual menu (tap, then long press). */
  label: string
  do: Action[]
}

export interface Page {
  containers: Container[]
  on?: Partial<Record<Gesture, Action[]>>
  menu?: MenuItem[]
}

export interface AppSpec {
  version: typeof SPEC_VERSION
  /** Max 20 chars. */
  name: string
  /** One-line description, shown in the phone-side app list. */
  about?: string
  state: Record<string, StateValue>
  /** Id of the first page. */
  start: string
  pages: Record<string, Page>
}
