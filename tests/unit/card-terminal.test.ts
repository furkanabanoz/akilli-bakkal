import { describe, expect, it } from "vitest";
import { decodeCardTerminalConfiguration, parseCardTerminalConfiguration, terminalReadyForManual } from "@/lib/card-terminal";

describe("external card terminal configuration", () => {
  const form = () => { const f = new FormData(); f.set("label", " Ana kasa "); f.set("provider", "Banka"); f.set("model", "Model"); return f; };
  it("normalizes names and defaults to disabled", () => {
    const config = parseCardTerminalConfiguration(form());
    expect(config).toEqual({ label: "Ana kasa", provider: "Banka", model: "Model", enabled: false });
    expect(terminalReadyForManual(config)).toBe(false);
  });
  it("can configure manual use, not automatic payment", () => {
    const f = form(); f.set("enabled", "on");
    expect(terminalReadyForManual(parseCardTerminalConfiguration(f))).toBe(true);
  });
  it("rejects empty/oversized/control values", () => {
    for (const value of ["", "a".repeat(81), "bank\nmodel"]) {
      const f = form(); f.set("provider", value); expect(parseCardTerminalConfiguration(f)).toBeNull();
    }
  });
  it("only accepts validated manual configuration events", () => {
    const config = { label: "Kasa", provider: "Banka", model: "Model", enabled: true };
    expect(decodeCardTerminalConfiguration(JSON.stringify({...config, mode:"MANUAL"}))).toEqual(config);
    expect(decodeCardTerminalConfiguration(JSON.stringify({...config, mode:"AUTO"}))).toBeNull();
    expect(decodeCardTerminalConfiguration(JSON.stringify({...config, enabled:"true", mode:"MANUAL"}))).toBeNull();
    expect(decodeCardTerminalConfiguration("bad-json")).toBeNull();
  });
});
