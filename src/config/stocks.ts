export interface StockDef {
  symbol: string;
  name: string;
  /** Seed base price in INR (simulated, not a live quote). */
  base: number;
  sector: string;
}

export const STOCKS: StockDef[] = [
  { symbol: "RELIANCE", name: "Reliance Industries", base: 2850, sector: "Energy" },
  { symbol: "TCS", name: "Tata Consultancy Services", base: 3900, sector: "IT" },
  { symbol: "INFY", name: "Infosys", base: 1620, sector: "IT" },
  { symbol: "HDFCBANK", name: "HDFC Bank", base: 1680, sector: "Banking" },
  { symbol: "SBIN", name: "State Bank of India", base: 810, sector: "Banking" },
  { symbol: "ITC", name: "ITC Limited", base: 470, sector: "FMCG" },
  { symbol: "WIPRO", name: "Wipro", base: 540, sector: "IT" },
  { symbol: "TATAMOTORS", name: "Tata Motors", base: 740, sector: "Auto" },
  { symbol: "AXISBANK", name: "Axis Bank", base: 1150, sector: "Banking" },
  { symbol: "ICICIBANK", name: "ICICI Bank", base: 1260, sector: "Banking" },
];

export const SYMBOLS = STOCKS.map((s) => s.symbol);
export const stockDef = (symbol: string) => STOCKS.find((s) => s.symbol === symbol);
