// Live USD currency editing for shopping-list price fields.
// Display is always `$D.CC` while focused. Digits fill dollars first;
// `.` moves into cents. Empty/cleared fields stay blank when blurred.

import { formatCents, parsePriceToCents } from './cartTax.js';

const MAX_DOLLAR_DIGITS = 6;

function cloneState(state) {
  return {
    empty: Boolean(state.empty),
    pristine: Boolean(state.pristine),
    dollars: String(state.dollars ?? '0'),
    centsDigits: String(state.centsDigits ?? ''),
    inCents: Boolean(state.inCents)
  };
}

function zeroState({ pristine = true, empty = true } = {}) {
  return {
    empty,
    pristine,
    dollars: '0',
    centsDigits: '',
    inCents: false
  };
}

function centsDisplay(centsDigits) {
  return String(centsDigits || '').padEnd(2, '0').slice(0, 2);
}

function dollarsFromCents(cents) {
  return String(Math.floor(Math.abs(cents) / 100));
}

function centsDigitsFromCents(cents) {
  const rem = Math.abs(cents) % 100;
  if (rem === 0) return '';
  return String(rem).padStart(2, '0');
}

/** Build editor state from a stored price, typed string, or blank. */
export function createCurrencyEditState(rawPrice) {
  if (rawPrice === '' || rawPrice === null || rawPrice === undefined) {
    return zeroState({ pristine: true, empty: true });
  }
  const cents = parsePriceToCents(rawPrice);
  if (cents === null) {
    return zeroState({ pristine: true, empty: true });
  }
  return {
    empty: false,
    pristine: false,
    dollars: dollarsFromCents(cents),
    centsDigits: centsDigitsFromCents(cents),
    inCents: false
  };
}

export function currencyDisplay(state, { focused = false } = {}) {
  if (!state) return focused ? '$0.00' : '';
  if (state.empty && !focused) return '';
  const dollars = state.dollars === '' ? '0' : state.dollars;
  return `$${dollars}.${centsDisplay(state.centsDigits)}`;
}

export function currencyCaretIndex(state) {
  const display = currencyDisplay(state, { focused: true });
  const dot = display.indexOf('.');
  if (!state || !state.inCents) return Math.max(1, dot);
  const typed = String(state.centsDigits || '').length;
  return Math.min(display.length, dot + 1 + typed);
}

export function currencyStateToCents(state) {
  if (!state || state.empty || state.pristine) return null;
  const dollars = Number(state.dollars === '' ? '0' : state.dollars);
  const cents = Number(centsDisplay(state.centsDigits));
  if (!Number.isFinite(dollars) || !Number.isFinite(cents)) return null;
  return Math.round(dollars * 100 + cents);
}

export function currencyStateToPrice(state) {
  const cents = currencyStateToCents(state);
  if (cents === null) return null;
  return cents / 100;
}

export function formatCurrencyFromState(state) {
  const cents = currencyStateToCents(state);
  if (cents === null) return '';
  return formatCents(cents);
}

function markEdited(state) {
  state.empty = false;
  state.pristine = false;
  return state;
}

function applyDigit(state, digit) {
  const next = cloneState(state);
  if (next.inCents) {
    if (next.centsDigits.length >= 2) return next;
    next.centsDigits += digit;
    return markEdited(next);
  }

  if (next.pristine || next.empty || next.dollars === '' || next.dollars === '0') {
    next.dollars = digit === '0' ? '0' : digit;
    return markEdited(next);
  }

  if (next.dollars.length >= MAX_DOLLAR_DIGITS) return next;
  next.dollars += digit;
  return markEdited(next);
}

function applyDecimal(state) {
  const next = cloneState(state);
  next.inCents = true;
  if (next.dollars === '') next.dollars = '0';
  // Moving into cents is an edit only if a real amount is already present
  // or the shopper later types a cent digit. Keep pristine $0.00 until then.
  if (!next.pristine) next.empty = false;
  return next;
}

function applyBackspace(state) {
  const next = cloneState(state);
  if (next.inCents) {
    if (next.centsDigits.length > 0) {
      next.centsDigits = next.centsDigits.slice(0, -1);
      if (!next.centsDigits && (next.dollars === '0' || next.dollars === '')) {
        next.empty = true;
        next.pristine = true;
        next.inCents = false;
        next.dollars = '0';
      }
      return next;
    }
    next.inCents = false;
    return next;
  }

  if (next.dollars.length > 1) {
    next.dollars = next.dollars.slice(0, -1);
    return markEdited(next);
  }

  next.dollars = '0';
  next.centsDigits = '';
  next.inCents = false;
  next.empty = true;
  next.pristine = true;
  return next;
}

function applyDelete(state) {
  const next = cloneState(state);
  if (!next.inCents) {
    next.inCents = true;
    next.centsDigits = '';
    return next;
  }
  if (next.centsDigits.length > 0) {
    next.centsDigits = next.centsDigits.slice(0, -1);
  }
  return next;
}

function applyClear() {
  return zeroState({ pristine: true, empty: true });
}

/** Apply one key or editing command to the currency editor state. */
export function applyCurrencyKey(state, key) {
  const current = cloneState(state || zeroState());
  if (key === 'Backspace') return applyBackspace(current);
  if (key === 'Delete') return applyDelete(current);
  if (key === 'Clear' || key === 'Escape') return applyClear();
  if (key === '.' || key === ',' || key === 'Decimal') return applyDecimal(current);
  if (/^[0-9]$/.test(key)) return applyDigit(current, key);
  return current;
}

export function applyCurrencyPaste(state, rawText) {
  const text = String(rawText ?? '').trim();
  if (!text) return applyClear();
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!cleaned) return applyClear();
  const next = createCurrencyEditState(cleaned);
  if (cleaned.includes('.')) next.inCents = true;
  next.pristine = next.empty;
  return next;
}

/**
 * Rebuild editor state after a raw input/paste when the browser already
 * mutated the field (mobile fallback when beforeinput is unavailable).
 */
export function reconcileCurrencyInput(prevState, nextRaw) {
  const prev = cloneState(prevState || zeroState());
  const raw = String(nextRaw ?? '');
  const prevDisplay = currencyDisplay(prev, { focused: true });
  if (raw === prevDisplay) return prev;

  const stripped = raw.replace(/[$,\s]/g, '');
  if (!stripped) return applyClear();

  if (/^\d*\.?\d*$/.test(stripped) || stripped === '.') {
    if (stripped === '.') {
      const next = applyCurrencyKey(prev.empty || prev.pristine ? zeroState({ pristine: true, empty: true }) : prev, '.');
      return next;
    }

    const [dollarPartRaw, centsPartRaw = ''] = stripped.split('.');
    const dollarDigits = dollarPartRaw.replace(/^0+(?=\d)/, '') || '0';
    return {
      empty: false,
      pristine: false,
      dollars: dollarDigits,
      centsDigits: centsPartRaw.slice(0, 2),
      inCents: stripped.includes('.')
    };
  }

  if (raw.length < prevDisplay.length) {
    return applyCurrencyKey(prev, 'Backspace');
  }

  const added = raw.slice(-1);
  if (added === '.' || added === ',') return applyCurrencyKey(prev, '.');
  if (/^[0-9]$/.test(added)) return applyCurrencyKey(prev, added);

  return applyCurrencyPaste(prev, raw);
}

/** Format a complete typed price string the way blur/commit should display it. */
export function formatTypedPrice(rawPrice) {
  const cents = parsePriceToCents(rawPrice);
  if (cents === null) return '';
  return formatCents(cents);
}

export function focusCurrencyState(rawPrice) {
  const state = createCurrencyEditState(rawPrice);
  state.inCents = false;
  return state;
}
