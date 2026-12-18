import { expect, it } from "vitest";
import { pricingPreview, recommendedGrossPrice } from "../../src/lib/pricing-preview";

it("separates VAT, margin, and markup without floating point arithmetic", () => {
  const preview = pricingPreview("100", "180", "20");
  expect(preview?.net.toString()).toBe("150");
  expect(preview?.profit?.toString()).toBe("50");
  expect(preview?.margin?.toFixed(2)).toBe("33.33");
  expect(preview?.markup?.toString()).toBe("50");
  expect(recommendedGrossPrice("100", "20", "25", "markup")).toBe("150.00");
  expect(recommendedGrossPrice("100", "20", "25", "margin")).toBe("160.00");
  expect(recommendedGrossPrice("0", "20", "25", "margin")).toBeNull();
  expect(recommendedGrossPrice("100", "20", "100", "margin")).toBeNull();
  expect(pricingPreview("100", "180", "20", "72")?.profit?.toString()).toBe("-10");
  expect(pricingPreview("100", "180", "20", "180")).toBeNull();
});
