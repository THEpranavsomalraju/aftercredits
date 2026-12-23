import { describe, expect, it } from "vitest";
import { crewAddress, crewIdSchema, crewJobSchema, crewRoleLine, initialsOf, pickCrewRole } from "./crew";

const none = { director: 0, cinematography: 0, editing: 0, music: 0, writing: 0, acting: 0 };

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

  it("shows acting when it is asked for, or is what the person has the most films in", () => {
    expect(pickCrewRole("acting", { ...none, director: 40, acting: 3 })).toBe("acting");
    expect(pickCrewRole(undefined, { ...none, director: 4, acting: 60 })).toBe("acting");
  });

  it("takes a crew role over acting on a tie", () => {
    expect(pickCrewRole(undefined, { ...none, writing: 4, acting: 4 })).toBe("writing");
  });
});

describe("initialsOf", () => {
  it("takes the first letter of the first and last names", () => {
    expect(initialsOf("Marlon Brando")).toBe("MB");
    expect(initialsOf("Richard S. Castellano")).toBe("RC");
    expect(initialsOf("  robert   de niro ")).toBe("RN");
  });

  it("gives one letter for a single name, and nothing for no name", () => {
    expect(initialsOf("Cher")).toBe("C");
    expect(initialsOf("  ")).toBe("");
  });

  it("keeps a letter that is more than one unit of text whole", () => {
    expect(initialsOf("Élodie Österberg")).toBe("ÉÖ");
    expect(initialsOf("𝒜da 𝒵ed")).toBe("𝒜𝒵");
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
