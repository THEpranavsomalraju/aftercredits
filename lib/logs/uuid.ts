// A uuid worked out from a name (version 5 of RFC 9562): the same name always gives the same uuid. It is here for
// ids a browser kept that the account cannot take as they are (see lib/logs/move.ts). Plain functions: nothing
// here reads the clock, the browser or the network, which is why SHA-1 is written out and the browser's own
// (which answers later, not at once) is not used. It is not used to keep anything secret.

/** SHA-1 of some bytes, as twenty bytes. */
function sha1(bytes: Uint8Array): Uint8Array {
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  // The length in bits goes last, as a 64-bit number.
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(padded.length - 4, (bytes.length << 3) >>> 0);

  const hash = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const words = new Uint32Array(80);
  const turn = (value: number, by: number) => (value << by) | (value >>> (32 - by));
  for (let at = 0; at < padded.length; at += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 80; i++) words[i] = turn(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1);
    let [a, b, c, d, e] = hash;
    for (let i = 0; i < 80; i++) {
      const mixed = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
      const next = (turn(a, 5) + mixed + e + words[i]) | 0;
      e = d;
      d = c;
      c = turn(b, 30);
      b = a;
      a = next;
    }
    hash[0] = (hash[0] + a) | 0;
    hash[1] = (hash[1] + b) | 0;
    hash[2] = (hash[2] + c) | 0;
    hash[3] = (hash[3] + d) | 0;
    hash[4] = (hash[4] + e) | 0;
  }
  const out = new Uint8Array(20);
  hash.forEach((word, at) => new DataView(out.buffer).setUint32(at * 4, word >>> 0));
  return out;
}

/** The uuid for `name` within `namespace`, which is itself a uuid. In lower case. */
export function uuidFromName(name: string, namespace: string): string {
  const space = namespace.replaceAll("-", "");
  const spaceBytes = Uint8Array.from({ length: 16 }, (_, at) => parseInt(space.slice(at * 2, at * 2 + 2), 16));
  const nameBytes = new TextEncoder().encode(name);
  const all = new Uint8Array(16 + nameBytes.length);
  all.set(spaceBytes);
  all.set(nameBytes, 16);

  const bytes = sha1(all).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
