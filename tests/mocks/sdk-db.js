// Test doubles for the Telegram Serverless DB helpers.
export const eq = (col, val) => ({ op: 'eq', col, val });
export const and = (...parts) => ({ op: 'and', parts });
export const table = (name, columns) => ({ name, columns });
export const integer = (col) => ({
  _col: col,
  primaryKey() { return this; },
  notNull() { return this; },
});
export const text = (col) => ({
  _col: col,
  primaryKey() { return this; },
  notNull() { return this; },
});
export const json = (col) => ({
  _col: col,
  primaryKey() { return this; },
  notNull() { return this; },
});
