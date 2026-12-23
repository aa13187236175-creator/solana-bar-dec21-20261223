import { runBars } from "./vendor/makefun-bars.ts";

// EMA trend follower: long symbols whose 8h EMA sits above the 32h EMA.
const emaFast = new Map<string, number>();
const emaSlow = new Map<string, number>();
const seen = new Map<string, number>();
let tick = 0;

function step(map: Map<string, number>, sym: string, price: number, span: number) {
  const prev = map.get(sym);
  const k = 2 / (span + 1);
  map.set(sym, prev === undefined ? price : prev + k * (price - prev));
}

await runBars({
  onBatch(state, batch) {
    tick++;
    for (const b of batch.bars) {
      const p = Number(BigInt(b.c));
      step(emaFast, b.symbol, p, 8);
      step(emaSlow, b.symbol, p, 32);
      seen.set(b.symbol, (seen.get(b.symbol) ?? 0) + 1);
    }
    if (state.warmingUp || tick % 4 !== 0) return [];
    const strong: { sym: string; edge: number }[] = [];
    for (const [sym, n] of seen) {
      if (n < 20) continue;
      const edge = emaFast.get(sym)! / emaSlow.get(sym)! - 1;
      if (edge > 0.002) strong.push({ sym, edge });
    }
    strong.sort((a, b) => b.edge - a.edge);
    const want = new Set(strong.slice(0, 4).map((s) => s.sym));
    const orders: any[] = [];
    for (const [sym, pos] of state.positions) {
      if (!want.has(sym) && pos.qty > 0n) orders.push({ side: "sell", symbol: sym, qty: pos.qty, max_slippage_bps: 250 });
    }
    const fresh = [...want].filter((s) => !state.positions.has(s));
    if (fresh.length && state.cash > 0n) {
      const slice = (state.cash * 85n) / 100n / BigInt(fresh.length);
      for (const sym of fresh) orders.push({ side: "buy", symbol: sym, notional_quote_units: slice, max_slippage_bps: 250 });
    }
    return orders.slice(0, 8);
  },
});
