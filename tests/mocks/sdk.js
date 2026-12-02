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
export const db = {};
