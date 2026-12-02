import type { OrbitPlugin } from '../sdk/types';
import { bookmarksPlugin } from './bookmarks';
import { clipboardPlugin } from './clipboard';
import { monitorPlugin } from './monitor';
import { searchPlugin } from './search';
import { transferPlugin } from './transfer';

export const BUILTIN_PLUGINS: OrbitPlugin[] = [
  searchPlugin,
  bookmarksPlugin,
  monitorPlugin,
  clipboardPlugin,
  transferPlugin,
];

export { BookmarkModal } from './bookmarks';
export { ShareModal } from './transfer';
