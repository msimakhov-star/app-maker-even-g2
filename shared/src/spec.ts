// The app spec: the contract between the server (which generates it) and the
// glasses runtime (which interprets it). The LLM writes DATA in this shape,
// never code. Change this file only through a pull request the other side reviews.

export const SPEC_VERSION = 2 as const

/** A state value. A list (string[]) holds up to LIMITS.listItems short strings (max LIMITS.listStateItemChars
 * each). A ticked item is stored with the prefix TICKED. A list changes only through push, tick, untick_all
 * and remove, never through set. The type of a state key (string, number, boolean or list) never changes. */
export type StateValue = string | number | boolean | string[]
/** Stored in state in front of a ticked list item. Never write it yourself. */
export const TICKED = '[x] '
/** Drawn by the renderer in front of an unticked item on a list with ticks: true. Display only, never stored. */
export const UNTICKED = '[ ] '

/* TEMPLATES. Text in the spec may contain these, and they are filled in on every redraw:
 *   {key}          the state value. A list is shown joined with ", ".
 *   {key:mmss}     a NUMBER of seconds shown as minutes:seconds. 90 gives 1:30, 1500 gives 25:00, 5 gives 0:05.
 *   {key.length}   for a LIST key: how many items.
 *   {key.left}     for a LIST key: how many items are not ticked.
 *   {key.done}     for a LIST key: how many items are ticked.
 * In a list's onSelect, {index} (0 based number) and {item} (the item text without the tick prefix) also exist.
 * Any other text in braces that starts with a letter is an error. */

/** Gestures a generated app may use. Double tap (back/exit) and long press
 * (voice) are reserved by the runtime. */
export type Gesture = 'tap' | 'swipe_up' | 'swipe_down'
export const GESTURES: readonly Gesture[] = ['tap', 'swipe_up', 'swipe_down']

/** Connectors the server can run. A connector that writes anywhere
 * must set confirm: true so the user taps once more before it happens.
 * telegram.remind: args.minutes (whole minutes, 1 to LIMITS.remindMinutes) and args.text. The SERVER sends
 * the text to the wearer's paired Telegram chat that many minutes later, so it arrives even with the app
 * closed. It is the only way to do anything later. A templated minutes must be exactly "{key}" for a number state key.
 * telegram.send and notion.append: args.text is required (templates allowed). telegram.read takes no args.
 * Only connectors that really work are listed: an app built on one that does not would only ever
 * say "not connected" (calendar.next and notion.read were removed for that reason, #58). */
export type ConnectorName = 'notion.append' | 'telegram.send' | 'telegram.read' | 'telegram.remind'
export const CONNECTORS: readonly ConnectorName[] = ['notion.append', 'telegram.send', 'telegram.read', 'telegram.remind']
export const WRITE_CONNECTORS: readonly ConnectorName[] = ['notion.append', 'telegram.send', 'telegram.remind']
/** Connectors that bring in text written by other people. A state key that one of them writes into
 * (or that is built from such a key) must never be used in an ask_ai prompt. */
export const READ_CONNECTORS: readonly ConnectorName[] = ['telegram.read']

export type Action =
  /** Not allowed on a list key: use push, tick, untick_all or remove for lists.
   * `to` must have the same type as the key: a number for a number key, true or false for a boolean key.
   * Text (with templates) only for a string key. */
  | { do: 'set'; key: string; to: string | number | boolean }
  | { do: 'add'; key: string; by: number }
  | { do: 'toggle'; key: string }
  | { do: 'go'; page: string }
  /** Runs on the server. `into` stores the text result in state. `into` must be a STRING state key. */
  | { do: 'call'; connector: ConnectorName; args?: Record<string, string>; into?: string; confirm?: boolean }
  /** Asks the LLM at run time (quiz me, summarise). Result goes into state[into]. `into` must be a STRING state key. */
  | { do: 'ask_ai'; prompt: string; into: string }
  /** Appends text to a LIST state key. value may use templates. Ignored when the list is full or the text is empty. */
  | { do: 'push'; key: string; value: string }
  /** ONLY in the onSelect of a list container with itemsFrom = key and ticks: true.
   * Ticks the selected item, or unticks it if it was ticked. */
  | { do: 'tick'; key: string }
  /** Unticks every item of a LIST state key (resets a checklist). */
  | { do: 'untick_all'; key: string }
  /** Removes items from a LIST state key. 'selected' is ONLY valid in the onSelect of a list container with itemsFrom = key. */
  | { do: 'remove'; key: string; which: 'selected' | 'ticked' | 'all' }
  /** Records the wearer's voice and stores the words in a STRING state key. If nothing was heard, the rest of
   * this action list is skipped. hint (max LIMITS.hintChars) is shown while listening. Not allowed in countdown.then. */
  | { do: 'listen'; into: string; hint?: string }
  /** Picks one of `from` at random (2 to LIMITS.pickOptions options) into a STRING state key:
   * coin flip, dice, pick one for me. */
  | { do: 'pick'; from: string[]; into: string }

/** Every action name, used in error messages. */
export const ACTIONS: readonly Action['do'][] = [
  'set',
  'add',
  'toggle',
  'go',
  'call',
  'ask_ai',
  'push',
  'tick',
  'untick_all',
  'remove',
  'listen',
  'pick',
]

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
  /** May use templates, e.g. "Count: {count}". */
  text: string
}

export interface ListContainer extends ContainerBase {
  type: 'list'
  /** Fixed items, each may use templates. Give exactly one of items / itemsFrom. */
  items?: string[]
  /** Name of a LIST state key. The list shows that state and changes with it. Give exactly one of items / itemsFrom. */
  itemsFrom?: string
  /** Only with itemsFrom: draw a tick box in front of every item. Needed for the tick action. */
  ticks?: boolean
  /** Only with itemsFrom: the single line shown while the list is empty (max LIMITS.emptyChars). Default "(empty)". */
  empty?: string
  /** Runs when an item is selected. {index} and {item} are available.
   * tick and remove 'selected' work here when itemsFrom is set. */
  onSelect?: Action[]
}

export type Container = TextContainer | ListContainer

export interface MenuItem {
  /** Max 32 UTF-8 bytes. Shown in the glasses contextual menu (tap, then long press). */
  label: string
  do: Action[]
}

export interface Countdown {
  /** A NUMBER state key holding the seconds left. While this page is on screen and the value is above 0,
   * it goes down by 1 every second. Start it by setting the key above 0 (in state, or with a set action).
   * Stop it by setting it to 0. Nothing counts while the app is closed. */
  key: string
  /** Runs once when the countdown reaches 0 by itself (not when an action sets it to 0). No listen here. */
  then?: Action[]
}

export interface Page {
  containers: Container[]
  on?: Partial<Record<Gesture, Action[]>>
  menu?: MenuItem[]
  /** Optional timer for this page. See Countdown. */
  countdown?: Countdown
}

export interface AppSpec {
  version: typeof SPEC_VERSION
  /** Max 20 chars. */
  name: string
  /** One-line description, shown in the phone-side app list. */
  about?: string
  /** Starting values of every state key. */
  state: Record<string, StateValue>
  /** Id of the first page. */
  start: string
  pages: Record<string, Page>
}
