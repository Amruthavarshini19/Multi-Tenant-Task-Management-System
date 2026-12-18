export const httpError = (status, message, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

export const isUuid = (v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
