// src/lib/util/a11y.js — small accessibility helpers.

/**
 * Props that make a whole row (a <div> or <li> that navigates when clicked)
 * reachable and usable from the keyboard: it joins the tab order, announces
 * itself as a link, and answers Enter and Space like one. Use it where the row
 * holds block layout a real <button> or <a> can't wrap cleanly.
 *
 * @param {() => void} onActivate
 */
export function rowLinkProps(onActivate) {
  return {
    role: 'link',
    tabIndex: 0,
    onClick: onActivate,
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
