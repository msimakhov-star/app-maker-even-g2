// Hard limits of the Even G2 display and SDK. A spec that breaks any of
// these must never reach the glasses. Sources: Even Hub docs, checked 2026-11-25
//   Display:          https://hub.evenrealities.com/docs/build/display
//   Contextual menu:  https://hub.evenrealities.com/docs/build/contextual-menu
export const LIMITS = {
  screenWidth: 576,
  screenHeight: 288,
  /** Non-image containers per page (docs: at most 4 image + 8 other). */
  containersPerPage: 8,
  /** containerName max length. */
  containerIdChars: 16,
  listItems: 20,
  listItemChars: 64,
  /** Characters per createStartUpPageContainer / rebuildPageContainer call. */
  pageChars: 1000,
  /** Our own cap so a single text block stays readable on one screen. */
  textChars: 480,
  menuItems: 10,
  /** Menu item label: 32 UTF-8 bytes, not characters. */
  menuLabelBytes: 32,
  /** Even Hub app names are at most 20 characters; we keep user apps to the same. */
  appNameChars: 20,
  /** Our own cap: keeps generated apps small and the LLM honest. */
  pages: 6,
  actionsPerHandler: 8,
} as const
