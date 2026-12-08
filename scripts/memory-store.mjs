/** In-memory stand-in for the parts of Devvit Redis the game uses (local server and tests). */
export function memoryStore() {
  const strings = new Map();
  const hashes = new Map();
  const zsets = new Map();
  const hash = key => hashes.get(key) ?? hashes.set(key, new Map()).get(key);
  const zset = key => zsets.get(key) ?? zsets.set(key, new Map()).get(key);
  const sorted = key => [...zset(key)].map(([member, score]) => ({ member, score }))
    .sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));
  return {
    async get(key) { return strings.get(key); },
    async set(key, value, options = {}) {
      if (options.nx && strings.has(key)) return '';
      strings.set(key, value);
      return 'OK';
    },
    async hGet(key, field) { return hash(key).get(field); },
    async hGetAll(key) { return Object.fromEntries(hash(key)); },
    async hSet(key, fields) {
      const h = hash(key);
      let added = 0;
      for (const [f, v] of Object.entries(fields)) { if (!h.has(f)) added++; h.set(f, v); }
      return added;
    },
    async hSetNX(key, field, value) {
      const h = hash(key);
      if (h.has(field)) return 0;
      h.set(field, value);
      return 1;
    },
    async hIncrBy(key, field, value) {
      const h = hash(key);
      const next = Number(h.get(field) ?? 0) + value;
      h.set(field, String(next));
      return next;
    },
    async zAdd(key, ...members) {
      for (const { member, score } of members) zset(key).set(member, score);
      return members.length;
    },
    async zScore(key, member) { return zset(key).get(member); },
    async zRank(key, member) {
      const i = sorted(key).findIndex(r => r.member === member);
      return i < 0 ? undefined : i;
    },
    async zCard(key) { return zset(key).size; },
    async zRange(key, start, stop) {
      const rows = sorted(key);
      return rows.slice(start, stop < 0 ? rows.length + stop + 1 : stop + 1);
    },
  };
}
