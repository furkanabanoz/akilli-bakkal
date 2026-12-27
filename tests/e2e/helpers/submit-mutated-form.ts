import { expect, type Locator } from "@playwright/test";

/** Mutate and submit in one hydrated browser task. Check the actual FormData
 * first, so React cannot silently restore a legitimate ID between steps. */
export async function submitMutatedForm(form: Locator, values: Record<string, string>) {
  await expect.poll(() => form.evaluate(node =>
    Object.keys(node).some(key => key.startsWith("__reactProps$")),
  )).toBe(true);
  await form.evaluate((node, inputs) => {
    if (!(node instanceof HTMLFormElement)) throw new Error("Expected form");
    for (const [name, value] of Object.entries(inputs)) {
      const field = node.elements.namedItem(name);
      if (field instanceof HTMLSelectElement) {
        if (![...field.options].some(option => option.value === value)) field.add(new Option(value, value));
        field.value = value;
      } else if (field instanceof HTMLInputElement) {
        if (field.type === "checkbox") field.checked = value === field.value;
        else field.value = value;
      } else if (field instanceof HTMLTextAreaElement) {
        field.value = value;
      } else throw new Error("Missing browser form field: " + name);
    }
    const data = new FormData(node);
    for (const [name, value] of Object.entries(inputs)) {
      if (data.get(name) !== value) throw new Error("Forged form payload was not applied: " + name);
    }
    if (!node.checkValidity()) throw new Error("Unexpected native form validation failure");
    node.requestSubmit();
  }, values);
}
