/**
 * Reversible host DOM selection capture and highlight/undo stack.
 * Uses only createElement / Text / Range / classList APIs (zero innerHTML).
 */

/**
 * @typedef {{
 *   id: string;
 *   routePath: string;
 *   kind: "quote" | "span";
 *   quote: string | null;
 *   spanId: string | null;
 *   label: string;
 *   createdAt: number;
 * }} HostHighlightRecord
 */

/**
 * @typedef {{
 *   text: string;
 *   routePath: string;
 *   spanId: string | null;
 * }} CapturedHostSelection
 */

/**
 * Normalize selected text into a bounded single-line string.
 * @param {string} raw
 * @param {number} [maxLen=280]
 * @returns {string}
 */
export function normalizeSelectedText(raw, maxLen = 280) {
  const collapsed = String(raw || "").replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen - 3)}...`;
}

/**
 * Inspect live selection inside #workspace-main, returning normalized text and
 * enclosing span card ID if the selection falls inside a .span-card.
 *
 * @param {Window} win
 * @param {HTMLElement | null} mainEl
 * @param {string} routePath
 * @returns {CapturedHostSelection | null}
 */
export function readLiveHostSelection(win, mainEl, routePath) {
  if (!mainEl || typeof win.getSelection !== "function") return null;
  const sel = win.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

  const range = sel.getRangeAt(0);
  const anchorNode = range.commonAncestorContainer;
  if (!anchorNode || !mainEl.contains(anchorNode)) return null;

  const text = normalizeSelectedText(sel.toString(), 480);
  if (!text) return null;

  const anchorEl =
    anchorNode.nodeType === 1
      ? /** @type {Element} */ (anchorNode)
      : anchorNode.parentElement;
  const spanCard = anchorEl?.closest?.(".span-card");
  const spanId =
    spanCard instanceof HTMLElement && spanCard.dataset.spanId
      ? spanCard.dataset.spanId
      : null;

  return { text, routePath, spanId };
}

/**
 * Wrap the first occurrence of `quote` inside a text node under `rootEl` with a
 * `<mark class="coprocessor-highlight" data-highlight-id="...">` element.
 * Returns true if a mark was inserted.
 *
 * @param {Document} doc
 * @param {HTMLElement} rootEl
 * @param {string} quote
 * @param {string} highlightId
 * @returns {boolean}
 */
export function wrapQuoteInDom(doc, rootEl, quote, highlightId) {
  if (!quote) return false;
  if (rootEl.querySelector(`mark[data-highlight-id="${highlightId}"]`)) {
    return true;
  }

  const walker = doc.createTreeWalker(rootEl, 4 /* NodeFilter.SHOW_TEXT */);
  const needleLower = quote.toLowerCase();
  /** @type {Text | null} */
  let node = /** @type {Text | null} */ (walker.nextNode());

  while (node) {
    const parent = node.parentElement;
    if (
      parent &&
      !parent.closest("button, script, style, mark.coprocessor-highlight")
    ) {
      const value = node.nodeValue ?? "";
      const idx = value.toLowerCase().indexOf(needleLower);
      if (idx >= 0) {
        const range = doc.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + quote.length);
        const mark = doc.createElement("mark");
        mark.className = "coprocessor-highlight";
        mark.dataset.highlightId = highlightId;
        range.surroundContents(mark);
        return true;
      }
    }
    node = /** @type {Text | null} */ (walker.nextNode());
  }
  return false;
}

/**
 * Unwrap all `<mark data-highlight-id="...">` nodes and clear matching element classes.
 *
 * @param {HTMLElement | null} mainEl
 * @param {string} highlightId
 * @returns {boolean}
 */
export function removeHighlightFromDom(mainEl, highlightId) {
  if (!mainEl) return false;
  let removed = false;

  const marks = mainEl.querySelectorAll(`mark[data-highlight-id="${highlightId}"]`);
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    if (typeof parent.normalize === "function") {
      parent.normalize();
    }
    removed = true;
  }

  const highlightedEls = mainEl.querySelectorAll(`[data-dom-highlight-id="${highlightId}"]`);
  for (const el of highlightedEls) {
    el.classList.remove("coprocessor-dom-highlight");
    el.removeAttribute("data-dom-highlight-id");
    removed = true;
  }

  return removed;
}

/**
 * Create a reversible highlight/undo stack that survives Navigation API route swaps.
 */
export function createHostHighlightStore() {
  /** @type {HostHighlightRecord[]} */
  const stack = [];
  let seq = 0;

  /**
   * Apply a highlight record directly to the live DOM for the active route.
   * @param {Document} doc
   * @param {HTMLElement | null} mainEl
   * @param {HostHighlightRecord} record
   * @returns {boolean}
   */
  function applyRecordToDom(doc, mainEl, record) {
    if (!mainEl) return false;
    if (record.kind === "quote" && record.quote) {
      const wrapped = wrapQuoteInDom(doc, mainEl, record.quote, record.id);
      if (wrapped) return true;
    }
    if (record.spanId) {
      const card = mainEl.querySelector(`.span-card[data-span-id="${record.spanId}"]`);
      if (card instanceof HTMLElement) {
        card.classList.add("coprocessor-dom-highlight");
        card.setAttribute("data-dom-highlight-id", record.id);
        return true;
      }
    }
    return false;
  }

  /**
   * Push and apply a new highlight from either a live host selection or the next
   * unhighlighted span card on the active route.
   *
   * @param {Document | null} doc
   * @param {HTMLElement | null} mainEl
   * @param {string} routePath
   * @param {CapturedHostSelection | null} selection
   * @returns {{ ok: boolean, record?: HostHighlightRecord, reason?: string }}
   */
  function applyHighlight(doc, mainEl, routePath, selection) {
    seq += 1;
    const id = `hl-${Date.now().toString(36)}-${seq}`;

    if (selection && selection.routePath === routePath && selection.text.length > 0) {
      const quote = selection.text.slice(0, 120);
      /** @type {HostHighlightRecord} */
      const record = {
        id,
        routePath,
        kind: "quote",
        quote,
        spanId: selection.spanId,
        label: `Selection: "${quote.length > 42 ? `${quote.slice(0, 39)}...` : quote}"`,
        createdAt: Date.now(),
      };

      let applied = false;
      if (doc && mainEl) {
        applied = applyRecordToDom(doc, mainEl, record);
        if (!applied && !record.spanId) {
          // Multi-node selection fallback: highlight first span card containing a fragment or first span card.
          const firstWord = quote.split(" ").find((w) => w.length >= 4) ?? quote.slice(0, 12);
          const candidateCards = Array.from(mainEl.querySelectorAll(".span-card"));
          const matchedCard =
            candidateCards.find((el) =>
              (el.textContent ?? "").toLowerCase().includes(firstWord.toLowerCase())
            ) ?? candidateCards[0];
          if (matchedCard instanceof HTMLElement && matchedCard.dataset.spanId) {
            record.spanId = matchedCard.dataset.spanId;
            record.kind = "span";
            applied = applyRecordToDom(doc, mainEl, record);
          }
        }
      } else {
        // Headless test mode without DOM
        applied = true;
      }

      if (!applied) {
        return { ok: false, reason: "Selected text could not be anchored inside #workspace-main." };
      }

      stack.push(record);
      return { ok: true, record };
    }

    // No live selection: highlight the next unhighlighted .span-card on this route.
    if (doc && mainEl) {
      const alreadyHighlightedSpanIds = new Set(
        stack.filter((r) => r.routePath === routePath && r.spanId).map((r) => r.spanId)
      );
      const cards = Array.from(mainEl.querySelectorAll(".span-card"));
      const nextCard = cards.find(
        (el) =>
          el instanceof HTMLElement &&
          el.dataset.spanId &&
          !alreadyHighlightedSpanIds.has(el.dataset.spanId)
      );
      if (!(nextCard instanceof HTMLElement) || !nextCard.dataset.spanId) {
        return {
          ok: false,
          reason: "All spans on this route are highlighted; select custom text or click Undo.",
        };
      }
      const sectionTitle =
        nextCard.querySelector(".span-section")?.textContent?.trim() || nextCard.dataset.spanId;
      /** @type {HostHighlightRecord} */
      const record = {
        id,
        routePath,
        kind: "span",
        quote: null,
        spanId: nextCard.dataset.spanId,
        label: `Span: ${sectionTitle}`,
        createdAt: Date.now(),
      };
      applyRecordToDom(doc, mainEl, record);
      stack.push(record);
      return { ok: true, record };
    }

    return { ok: false, reason: "Workspace DOM element #workspace-main is unavailable." };
  }

  /**
   * Re-apply active highlights for `routePath` after a Navigation API DOM swap.
   *
   * @param {Document} doc
   * @param {HTMLElement | null} mainEl
   * @param {string} routePath
   * @returns {number}
   */
  function reapplyForRoute(doc, mainEl, routePath) {
    if (!mainEl) return 0;
    let count = 0;
    for (const record of stack) {
      if (record.routePath === routePath) {
        if (applyRecordToDom(doc, mainEl, record)) {
          count += 1;
        }
      }
    }
    return count;
  }

  /**
   * Pop the top highlight entry from the undo stack and remove its DOM mutation
   * if its route is currently rendered.
   *
   * @param {HTMLElement | null} mainEl
   * @param {string} activeRoutePath
   * @returns {{ ok: boolean, undone?: HostHighlightRecord, domRemoved?: boolean }}
   */
  function undoLast(mainEl, activeRoutePath) {
    const popped = stack.pop();
    if (!popped) {
      return { ok: false };
    }
    let domRemoved = false;
    if (mainEl && popped.routePath === activeRoutePath) {
      domRemoved = removeHighlightFromDom(mainEl, popped.id);
    }
    return { ok: true, undone: popped, domRemoved };
  }

  /**
   * @returns {readonly HostHighlightRecord[]}
   */
  function getStack() {
    return stack.map((entry) => ({ ...entry }));
  }

  /**
   * @param {HTMLElement | null} mainEl
   */
  function clear(mainEl) {
    while (stack.length > 0) {
      const item = stack.pop();
      if (item && mainEl) {
        removeHighlightFromDom(mainEl, item.id);
      }
    }
  }

  return {
    applyHighlight,
    reapplyForRoute,
    undoLast,
    getStack,
    clear,
  };
}
