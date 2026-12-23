import { afterEach, describe, expect, it, vi } from "vitest";
import { addressKey, networkOf, personKey } from "./who";

const sentFrom = (headers: Record<string, string>) => networkOf(new Headers(headers));

afterEach(() => vi.unstubAllEnvs());

describe("the network a request came from", () => {
  it("is the address the host says the visitor has", () => {
    expect(sentFrom({ "x-real-ip": "203.0.113.7" })).toBe("203.0.113.7");
    expect(sentFrom({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })).toBe("203.0.113.7");
    expect(sentFrom({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.9" })).toBe("203.0.113.7");
  });

  it("reads an IPv4 address written the IPv6 way as that IPv4 address", () => {
    expect(sentFrom({ "x-real-ip": "::ffff:203.0.113.7" })).toBe("203.0.113.7");
  });

  it("cuts an IPv6 address to its first half, however it is written", () => {
    for (const address of ["2001:db8:12:3400::1", "2001:0DB8:0012:3400:aaaa:bbbb:cccc:dddd", "2001:db8:12:3400:1::"]) {
      expect(sentFrom({ "x-real-ip": address })).toBe("2001:db8:12:3400");
    }
    expect(sentFrom({ "x-real-ip": "2001:db8::1" })).toBe("2001:db8:0:0");
    expect(sentFrom({ "x-real-ip": "::1" })).toBe("0:0:0:0");
    expect(sentFrom({ "x-real-ip": "fe80::1%eth0" })).toBe("fe80:0:0:0");
  });

  it("is unknown when there is no address, or what was sent is not one", () => {
    const sent: Record<string, string>[] = [{}, { "x-real-ip": "" }, { "x-real-ip": "not an address" }, { "x-forwarded-for": "999.1.1.1" }];
    for (const headers of sent) {
      expect(sentFrom(headers)).toBe("unknown");
    }
  });
});

describe("the key a count is kept under", () => {
  const tess = "11111111-1111-4111-8111-111111111111";
  const visitor = new Headers({ "x-real-ip": "203.0.113.7" });

  it("never holds the person's id or the network address", () => {
    expect(personKey(tess)).not.toContain(tess);
    expect(addressKey(visitor)).not.toContain("203.0.113.7");
    expect(personKey(tess)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("is the same every time for one person, and different for another, and for an address that reads the same", () => {
    expect(personKey(tess)).toBe(personKey(tess));
    expect(personKey(tess)).not.toBe(personKey("22222222-2222-4222-8222-222222222222"));
    expect(addressKey(visitor)).toBe(addressKey(new Headers({ "x-forwarded-for": "203.0.113.7" })));
    expect(addressKey(new Headers({ "x-real-ip": "unknown" }))).not.toBe(personKey("unknown"));
  });

  it("cannot be worked out without the server's secret", () => {
    const before = addressKey(visitor);
    vi.stubEnv("DATABASE_URL", "postgres://made-up:secret@db.example/halation");
    expect(addressKey(visitor)).not.toBe(before);
  });
});
