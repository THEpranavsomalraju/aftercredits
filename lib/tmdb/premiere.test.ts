import { describe, expect, it } from "vitest";
import { FILM_PREMIERE_NOTE_MAX_LENGTH } from "@/lib/config";
import { festivalName, festivalPremiere, type Release } from "./premiere";

const PREMIERE = 1;
const LIMITED = 2;
const IN_CINEMAS = 3;

describe("festivalName", () => {
  it("gives a big festival its usual name, however the note spells it", () => {
    const spellings: [note: string, name: string][] = [
      ["Cannes", "Cannes Film Festival"],
      ["Cannes Film Festival", "Cannes Film Festival"],
      ["Festival de Cannes", "Cannes Film Festival"],
      ["Venice Film Festival", "Venice Film Festival"],
      ["Venice International Film Festival", "Venice Film Festival"],
      ["Mostra di Venezia", "Venice Film Festival"],
      ["Berlin International Film Festival", "Berlin International Film Festival"],
      ["Berlinale", "Berlin International Film Festival"],
      ["TIFF", "Toronto International Film Festival"],
      ["Toronto International Film Festival", "Toronto International Film Festival"],
      ["Toronto Film Festival", "Toronto International Film Festival"],
      ["Sundance", "Sundance Film Festival"],
      ["Sundance Film Festival", "Sundance Film Festival"],
      ["Telluride Film Festival", "Telluride Film Festival"],
      ["New York Film Festival", "New York Film Festival"],
      ["NYFF", "New York Film Festival"],
      ["Locarno Film Festival", "Locarno Film Festival"],
      ["San Sebastian Film Festival", "San Sebastián Film Festival"],
      ["Festival de San Sebastián", "San Sebastián Film Festival"],
      ["International Film Festival Rotterdam", "International Film Festival Rotterdam"],
      ["IFFR", "International Film Festival Rotterdam"],
      ["SXSW", "South by Southwest"],
      ["South by Southwest Film Festival", "South by Southwest"],
      ["Tribeca Film Festival", "Tribeca Film Festival"],
      ["Busan International Film Festival", "Busan International Film Festival"],
      ["Karlovy Vary International Film Festival", "Karlovy Vary International Film Festival"],
      ["BFI London Film Festival", "BFI London Film Festival"],
      ["London Film Festival", "BFI London Film Festival"],
    ];
    for (const [note, name] of spellings) {
      expect(festivalName(note), note).toBe(name);
    }
  });

  it("does not mind capitals or spaces around the note", () => {
    expect(festivalName("  sundance film festival ")).toBe("Sundance Film Festival");
    expect(festivalName("VENICE FILM FESTIVAL")).toBe("Venice Film Festival");
  });

  it("names the two Cannes side programs as themselves", () => {
    expect(festivalName("Cannes Directors' Fortnight")).toBe("Directors' Fortnight, Cannes");
    expect(festivalName("Cannes Critics' Week")).toBe("Critics' Week, Cannes");
  });

  it("gives any other festival as the note writes it", () => {
    expect(festivalName("Mar del Plata Film Festival")).toBe("Mar del Plata Film Festival");
    expect(festivalName(" Göteborg Film Festival ")).toBe("Göteborg Film Festival");
  });

  it("gives nothing for a note that names no festival", () => {
    for (const note of ["", "Los Angeles premiere", "Los Angeles, California", "limited", "DVD", "Re-release"]) {
      expect(festivalName(note), note).toBe("");
    }
  });

  it("does not take a city for its festival", () => {
    for (const note of ["Berlin", "Toronto", "Toronto, Ontario", "London", "New York City, New York"]) {
      expect(festivalName(note), note).toBe("");
    }
  });

  it("does not take part of a word for a festival", () => {
    expect(festivalName("Plaintiff's cut")).toBe("");
  });

  it("gives nothing for a note too long to be a name", () => {
    const sentence = `Shown at a small festival ${"and then again ".repeat(FILM_PREMIERE_NOTE_MAX_LENGTH)}`;
    expect(festivalName(sentence)).toBe("");
  });
});

describe("festivalPremiere", () => {
  it("gives the earliest premiere at a festival", () => {
    const releases: Release[] = [
      {
        type: PREMIERE,
        date: "2014-09-08",
        note: "Toronto International Film Festival",
      },
      { type: PREMIERE, date: "2014-01-16", note: "Sundance Film Festival" },
      {
        type: PREMIERE,
        date: "2014-05-20",
        note: "Cannes Directors' Fortnight",
      },
      { type: IN_CINEMAS, date: "2014-10-10", note: "" },
    ];
    expect(festivalPremiere(releases)).toEqual({
      festival: "Sundance Film Festival",
      date: "2014-01-16",
    });
  });

  it("gives nothing when the film has no premieres", () => {
    expect(festivalPremiere([])).toBeUndefined();
    expect(festivalPremiere([{ type: IN_CINEMAS, date: "1980-05-23", note: "" }])).toBeUndefined();
  });

  it("only reads premieres, not other releases whose note names a festival", () => {
    const releases: Release[] = [
      {
        type: IN_CINEMAS,
        date: "2019-05-17",
        note: "restored version, Cannes Film Festival",
      },
    ];
    expect(festivalPremiere(releases)).toBeUndefined();
  });

  it("gives nothing when no premiere is at a festival", () => {
    const releases: Release[] = [
      { type: PREMIERE, date: "2017-10-03", note: "Los Angeles, California" },
      { type: PREMIERE, date: "2017-10-05", note: "" },
    ];
    expect(festivalPremiere(releases)).toBeUndefined();
  });

  it("gives nothing when the film opened before it played the festival", () => {
    // Out in cinemas in May, at a festival in September: the festival was not its premiere.
    const opened: Release[] = [
      { type: IN_CINEMAS, date: "1980-05-23", note: "" },
      {
        type: PREMIERE,
        date: "1980-09-25",
        note: "San Sebastian Film Festival",
      },
    ];
    expect(festivalPremiere(opened)).toBeUndefined();

    const cityFirst: Release[] = [
      { type: PREMIERE, date: "1954-08-04", note: "New York City, New York" },
      { type: PREMIERE, date: "1954-08-22", note: "Venice Film Festival" },
    ];
    expect(festivalPremiere(cityFirst)).toBeUndefined();
  });

  it("still counts a festival premiere on the same day as another release", () => {
    const releases: Release[] = [
      { type: LIMITED, date: "2014-01-16", note: "" },
      { type: PREMIERE, date: "2014-01-16", note: "Sundance" },
    ];
    expect(festivalPremiere(releases)).toEqual({
      festival: "Sundance Film Festival",
      date: "2014-01-16",
    });
  });
});
