type Pair = { left: string; right: string; count: number };

export function basketAssociations(baskets: readonly (readonly string[])[]) {
  const frequencies = new Map<string, number>();
  const pairs = new Map<string, Pair>();
  for (const basket of baskets) {
    const products = [...new Set(basket)].sort();
    products.forEach((left, index) => {
      frequencies.set(left, (frequencies.get(left) ?? 0) + 1);
      for (const right of products.slice(index + 1)) {
        const key = JSON.stringify([left, right]);
        const pair = pairs.get(key) ?? { left, right, count: 0 };
        pair.count += 1;
        pairs.set(key, pair);
      }
    });
  }
  if (baskets.length < 30) return [];
  return [...pairs.values()].filter(pair => pair.count >= 5).map(pair => {
    const leftFrequency = frequencies.get(pair.left)!;
    const rightFrequency = frequencies.get(pair.right)!;
    return {
      ...pair,
      support: pair.count / baskets.length,
      confidence: pair.count / leftFrequency,
      reverseConfidence: pair.count / rightFrequency,
      lift: pair.count * baskets.length / (leftFrequency * rightFrequency),
    };
  }).filter(pair => pair.lift > 1).sort((a, b) => b.count - a.count || b.lift - a.lift).slice(0, 10);
}
