import { describe, expect, it } from "vitest";
import { isCurrentPage } from "@/components/nav-links";

describe("isCurrentPage", () => {
  it("marks Home only on the home page", () => {
    expect(isCurrentPage("/", "/")).toBe(true);
    expect(isCurrentPage("/films", "/")).toBe(false);
  });

  it("marks a link on its own page", () => {
    expect(isCurrentPage("/films", "/films")).toBe(true);
  });

  it("marks a link on pages inside it", () => {
    expect(isCurrentPage("/films/low-tide-motel", "/films")).toBe(true);
  });

  it("does not mark a link whose name only starts the same", () => {
    expect(isCurrentPage("/filmstrip", "/films")).toBe(false);
  });

  it("marks People on a person's profile, whose address starts with @", () => {
    expect(isCurrentPage("/@mara", "/people")).toBe(true);
    expect(isCurrentPage("/@mara/log", "/people")).toBe(true);
    expect(isCurrentPage("/@mara", "/profile")).toBe(false);
  });
});
