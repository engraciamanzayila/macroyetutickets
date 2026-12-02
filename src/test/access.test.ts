import { describe, expect, it } from "vitest";
import { canOpen } from "@/lib/access";

describe("workspace access", () => {
  it("administrator and promoter dashboards are strictly separated", () => {
    expect(canOpen("/painel-admin", ["admin"])).toBe(true);
    expect(canOpen("/painel-admin", ["promoter"])).toBe(false);
    expect(canOpen("/painel-promotor", ["promoter"])).toBe(true);
    expect(canOpen("/painel-promotor", ["admin"])).toBe(false);
  });
  it("promoters cannot open the admin team page", () => {
    expect(canOpen("/equipa", ["promoter"])).toBe(false);
  });
  it("gate staff only opens the gate", () => {
    expect(canOpen("/portaria", ["staff"])).toBe(true);
    expect(canOpen("/encomendas", ["staff"])).toBe(false);
    expect(canOpen("/eventos", ["staff"])).toBe(false);
  });
  it("customer support is restricted to its assigned support desk", () => {
    expect(canOpen("/apoio", ["consumer_support"])).toBe(true);
    expect(canOpen("/encomendas", ["consumer_support"])).toBe(false);
    expect(canOpen("/eventos/abc", ["consumer_support"])).toBe(false);
    expect(canOpen("/equipa", ["consumer_support"])).toBe(false);
  });
  it("promoter support is restricted to its assigned support desk", () => {
    expect(canOpen("/apoio", ["promoter_support"])).toBe(true);
    expect(canOpen("/eventos/abc", ["promoter_support"])).toBe(false);
    expect(canOpen("/encomendas", ["promoter_support"])).toBe(false);
    expect(canOpen("/equipa", ["promoter_support"])).toBe(false);
  });
  it("does not merge customer and promoter support into one role", () => {
    expect(canOpen("/apoio", ["consumer_support", "promoter_support"])).toBe(true);
    expect(canOpen("/eventos/abc", ["consumer_support", "promoter_support"])).toBe(false);
    expect(canOpen("/encomendas", ["consumer_support", "promoter_support"])).toBe(false);
  });
  it("admins open everything", () => {
    expect(canOpen("/zoho", ["admin"])).toBe(true);
  });
});
