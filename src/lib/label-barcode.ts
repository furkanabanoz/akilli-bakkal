const left = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const parity = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function invert(bits: string) {
  return bits.replace(/[01]/g, bit => bit === "0" ? "1" : "0");
}

export function internalBarcode(serial: string) {
  if (!/^\d{10}$/.test(serial)) throw new Error("INVALID_INTERNAL_SERIAL");
  const body = "20" + serial;
  const sum = [...body].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return body + (10 - sum % 10) % 10;
}

export function retailBarcodeModules(barcode: string) {
  if (!/^(?:\d{8}|\d{13})$/.test(barcode)) return null;
  const digits = [...barcode].map(Number);
  const check = digits.pop()!;
  const sum = digits.reduceRight((total, digit, index) => total + digit * ((digits.length - index) % 2 ? 3 : 1), 0);
  if ((10 - sum % 10) % 10 !== check) return null;
  const split = barcode.length === 13 ? 7 : 4;
  const leftDigits = digits.slice(barcode.length === 13 ? 1 : 0, split);
  const leftModules = leftDigits.map((digit, index) => {
    const bits = left[digit];
    return barcode.length === 13 && parity[digits[0]][index] === "G"
      ? [...invert(bits)].reverse().join("") : bits;
  }).join("");
  return "101" + leftModules + "01010" + [...digits.slice(split), check].map(digit => invert(left[digit])).join("") + "101";
}
