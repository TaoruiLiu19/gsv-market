export function memoryBucket() {
  const data = new Map();
  return {
    data,
    async head(key) { return data.get(key) ?? null; },
    async get(key) { return data.get(key) ?? null; },
    async put(key, value, { onlyIf } = {}) {
      const previous = data.get(key);
      if (onlyIf?.etagDoesNotMatch === '*' && previous) return null;
      if (onlyIf?.etagMatches && previous?.etag !== onlyIf.etagMatches) return null;
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
      const object = {
        key,
        etag: crypto.randomUUID(),
        uploaded: new Date(),
        get body() { return new Blob([bytes]).stream(); },
        async arrayBuffer() { return bytes.buffer.slice(0); },
        async json() { return JSON.parse(new TextDecoder().decode(bytes)); },
      };
      data.set(key, object);
      return object;
    },
    async list({ prefix }) {
      return { objects: [...data.values()].filter((item) => item.key.startsWith(prefix)), truncated: false };
    },
  };
}
