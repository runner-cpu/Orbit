import book_open from '@phosphor-icons/core/regular/book-open.svg?raw';
import planet from '@phosphor-icons/core/regular/planet.svg?raw';
import play from '@phosphor-icons/core/regular/play.svg?raw';
import magnifying_glass from '@phosphor-icons/core/regular/magnifying-glass.svg?raw';
import stack from '@phosphor-icons/core/regular/stack.svg?raw';
import pause from '@phosphor-icons/core/regular/pause.svg?raw';
import arrow_right from '@phosphor-icons/core/regular/arrow-right.svg?raw';
import plus from '@phosphor-icons/core/regular/plus.svg?raw';
import minus from '@phosphor-icons/core/regular/minus.svg?raw';
import crosshair from '@phosphor-icons/core/regular/crosshair.svg?raw';
import arrows_out from '@phosphor-icons/core/regular/arrows-out.svg?raw';
import arrows_in from '@phosphor-icons/core/regular/arrows-in.svg?raw';
import caret_right from '@phosphor-icons/core/regular/caret-right.svg?raw';
import caret_left from '@phosphor-icons/core/regular/caret-left.svg?raw';
import x from '@phosphor-icons/core/regular/x.svg?raw';
import link from '@phosphor-icons/core/regular/link.svg?raw';
import hand_grabbing from '@phosphor-icons/core/regular/hand-grabbing.svg?raw';
import cursor_click from '@phosphor-icons/core/regular/cursor-click.svg?raw';
import cube from '@phosphor-icons/core/regular/cube.svg?raw';
import list_bullets from '@phosphor-icons/core/regular/list-bullets.svg?raw';
const glyphs: Record<string, string> = { book_open, planet, play, magnifying_glass, stack, pause, arrow_right, plus, minus, crosshair, arrows_out, arrows_in, caret_right, caret_left, x, link, hand_grabbing, cursor_click, cube, list_bullets };

// Only bundled icons are inserted as markup. Catalog names always go through textContent.
export function placeIcons(root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-icon]')) {
    const glyph = glyphs[el.dataset.icon!.replace(/-/g, '_')];
    if (glyph) el.innerHTML = glyph;
    el.setAttribute('aria-hidden', 'true');
  }
}
