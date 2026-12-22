import { describe, expect, it } from "vitest";
import { crewAddress, crewIdSchema, crewJobSchema, crewRoleLine, pickCrewRole } from "./crew";

const none = { director: 0, cinematography: 0, editing: 0, music: 0, writing: 0 };

describe("pickCrewRole", () => {
  it("keeps the role asked for when the person has films in it", () => {
    expect(pickCrewRole("writing", { ...none, cinematography: 34, writing: 2 })).toBe("writing");
  });

  it("falls back to the role with the most films when no role is asked for", () => {
    expect(pickCrewRole(undefined, { ...none, director: 3, cinematography: 34, writing: 2 })).toBe("cinematography");
  });

  it("falls back the same way when the person has no films in the role asked for", () => {
    expect(pickCrewRole("music", { ...none, director: 3, editing: 9 })).toBe("editing");
  });

  it("takes the earlier role on a tie", () => {
    expect(pickCrewRole(undefined, { ...none, director: 4, writing: 4 })).toBe("director");
  });

  it("gives null for a person with no films in any role", () => {
    expect(pickCrewRole("director", none)).toBeNull();
  });
});

describe("crewJobSchema", () => {
  it("accepts the known roles", () => {
    expect(crewJobSchema.parse("editing")).toBe("editing");
  });

  it("treats anything else as no job", () => {
    expect(crewJobSchema.parse("catering")).toBeUndefined();
    expect(crewJobSchema.parse(["editing", "music"])).toBeUndefined();
    expect(crewJobSchema.parse(undefined)).toBeUndefined();
  });
});

describe("crewIdSchema", () => {
  it("reads a person id written in digits", () => {
    expect(crewIdSchema.parse("151")).toBe(151);
  });

  it("refuses anything that is not a whole number above zero", () => {
    for (const bad of ["", "0", "-4", "1.5", "abc", "12abc", "1e3", "99999999999999999999"]) {
      expect(crewIdSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("crewAddress", () => {
  it("names the person and the role", () => {
    expect(crewAddress(151, "cinematography")).toBe("/crew/151?job=cinematography");
  });
});

describe("crewRoleLine", () => {
  it("names the role and counts the films", () => {
    expect(crewRoleLine("cinematography", 34)).toBe("Cinematography on 34 films");
    expect(crewRoleLine("director", 1)).toBe("Directed 1 film");
  });
});
