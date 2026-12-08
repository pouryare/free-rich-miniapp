// Test double for the Telegram Serverless SDK.
export class EndpointError extends Error {
  constructor(description, parameters) {
    super(description);
    this.name = 'EndpointError';
    this.parameters = parameters || {};
  }
}
export class BotApiError extends Error {
  constructor(description, code = 400) {
    super(description);
    this.description = description;
    this.code = code;
  }
}
export class InputFile {
  constructor(bytes, name, opts = {}) {
    this.bytes = bytes;
    this.name = name;
    this.type = opts.type;
  }
}
export const calls = [];
export const api = new Proxy(
  { getChatMember: async () => ({ status: 'member' }) },
  {
    get(target, method) {
      if (method in target) return target[method];
      return async (params) => {
        calls.push({ method, params });
        return { message_id: 42 };
      };
    },
    set(target, method, value) {
      target[method] = value;
      return true;
    },
  },
);
// Minimal chainable in-memory DB double: insert/select/delete with
// onConflictDoUpdate, mirroring the drizzle-style surface the endpoints use.
const tables = new Map();
function tableRows(t) { if (!tables.has(t)) tables.set(t, []); return tables.get(t); }
function matches(row, cond) {
  if (!cond) return true;
  if (cond.op === 'and') return cond.parts.every((c) => matches(row, c));
  if (cond.op === 'eq') {
    // col may be a column-builder object ({ _col }) or a plain key
    const key = typeof cond.col === 'string' ? cond.col : cond.col && cond.col._col;
    return row[key] === cond.val || row[cond.col] === cond.val;
  }
  return true;
}
class InsertBuilder {
  constructor(t) { this.t = t; this.vals = null; this.conflict = null; }
  values(v) { this.vals = v; return this; }
  onConflictDoUpdate(c) { this.conflict = c; return this; }
  async run() {
    const rows = tableRows(this.t);
    const keyOf = (r) => {
      for (const [k, v] of Object.entries(r)) if (v !== undefined && v !== null) return k + '=' + v;
      return '';
    };
    const idx = rows.findIndex((r) => keyOf(r) === keyOf(this.vals));
    if (idx >= 0 && this.conflict) rows[idx] = { ...rows[idx], ...this.vals };
    else if (idx < 0) rows.push({ ...this.vals });
    return { success: true };
  }
}
class SelectBuilder {
  constructor(t) { this.t = t; this.cond = null; }
  from(t) { this.t = t; return this; }
  where(c) { this.cond = c; return this; }
  async get() { return tableRows(this.t).find((r) => matches(r, this.cond)) || undefined; }
  async all() { return tableRows(this.t).filter((r) => matches(r, this.cond)); }
}
class DeleteBuilder {
  constructor(t) { this.t = t; this.cond = null; }
  where(c) { this.cond = c; return this; }
  async run() {
    const rows = tableRows(this.t);
    for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], this.cond)) rows.splice(i, 1);
    return { success: true };
  }
}
export const db = {
  insert: (t) => new InsertBuilder(t),
  select: () => new SelectBuilder(),
  delete: (t) => new DeleteBuilder(t),
  __tables: tables,
};
