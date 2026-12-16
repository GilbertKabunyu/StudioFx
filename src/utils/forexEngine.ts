import type {
  Candle,
  ForexSymbol,
  PairSpec,
  PairSymbol,
  SyntheticSymbol,
  TechnicalSnapshot,
  Timeframe,
} from '../types/trading';

export const FOREX_LIST: ForexSymbol[] = [
  'XAU/USD',
  'EUR/USD',
  'GBP/USD',
  'USD/JPY',
  'AUD/USD',
  'USD/CHF',
  'EUR/GBP',
];

export const SYNTHETIC_LIST: SyntheticSymbol[] = [
  'V75',
  'V100',
  'V50',
  'V25',
  'V10',
  'V75 (1s)',
  'V100 (1s)',
  'V50 (1s)',
  'V25 (1s)',
  'V15 (1s)',
  'V30 (1s)',
  'V90 (1s)',
  'V10 (1s)',
  'BOOM 1000',
  'BOOM 600',
  'BOOM 500',
  'BOOM 300',
  'CRASH 1000',
  'CRASH 600',
  'CRASH 500',
  'CRASH 300',
  'STEP IDX',
  'STEP 200',
  'STEP 500',
  'JUMP 10',
  'JUMP 25',
  'JUMP 50',
  'JUMP 75',
  'JUMP 100',
  'RANGE 100',
  'RANGE 200',
  'BULL IDX',
  'BEAR IDX',
];

export const PAIR_LIST: PairSymbol[] = [...FOREX_LIST, ...SYNTHETIC_LIST];

export const PAIR_SPECS: Record<PairSymbol, PairSpec> = {
  'XAU/USD': {
    symbol: 'XAU/USD',
    category: 'forex',
    brokerLabel: 'Spot Gold',
    name: 'Gold / US Dollar',
    base: 'XAU',
    quote: 'USD',
    decimals: 2,
    pipSize: 0.1,
    unitLabel: 'p',
    spreadPips: 3.5,
    basePrice: 3782.8,
    volatility: 14.5,
    minLot: 0.01,
    maxLot: 20,
    lotStep: 0.01,
    contractMultiplier: 100,
    sessionNote: 'COMEX / London Bullion',
  },
  'EUR/USD': {
    symbol: 'EUR/USD',
    category: 'forex',
    brokerLabel: 'FX Spot',
    name: 'Euro / US Dollar',
    base: 'EUR',
    quote: 'USD',
    decimals: 5,
    pipSize: 0.0001,
    unitLabel: 'p',
    spreadPips: 0.8,
    basePrice: 1.0842,
    volatility: 0.0011,
    minLot: 0.01,
    maxLot: 25,
    lotStep: 0.01,
    contractMultiplier: 100_000,
    sessionNote: 'London / New York Overlap',
  },
  'GBP/USD': {
    symbol: 'GBP/USD',
    category: 'forex',
    brokerLabel: 'FX Spot',
    name: 'British Pound / US Dollar',
    base: 'GBP',
    quote: 'USD',
    decimals: 5,
    pipSize: 0.0001,
    unitLabel: 'p',
    spreadPips: 1.1,
    basePrice: 1.2718,
    volatility: 0.0014,
    minLot: 0.01,
    maxLot: 25,
    lotStep: 0.01,
    contractMultiplier: 100_000,
    sessionNote: 'London Session Liquidity',
  },
  'USD/JPY': {
    symbol: 'USD/JPY',
    category: 'forex',
    brokerLabel: 'FX Spot',
    name: 'US Dollar / Japanese Yen',
    base: 'USD',
    quote: 'JPY',
    decimals: 3,
    pipSize: 0.01,
    unitLabel: 'p',
    spreadPips: 0.9,
    basePrice: 151.64,
    volatility: 0.19,
    minLot: 0.01,
    maxLot: 25,
    lotStep: 0.01,
    contractMultiplier: 100_000,
    sessionNote: 'Tokyo / NY Yield Spread',
  },
  'AUD/USD': {
    symbol: 'AUD/USD',
    category: 'forex',
    brokerLabel: 'FX Spot',
    name: 'Australian Dollar / US Dollar',
    base: 'AUD',
    quote: 'USD',
    decimals: 5,
    pipSize: 0.0001,
    unitLabel: 'p',
    spreadPips: 1.2,
    basePrice: 0.6548,
    volatility: 0.0009,
    minLot: 0.01,
    maxLot: 25,
    lotStep: 0.01,
    contractMultiplier: 100_000,
    sessionNote: 'Sydney / Asia Commodities',
  },
  'USD/CHF': {
    symbol: 'USD/CHF',
    category: 'forex',
    brokerLabel: 'FX Spot',
    name: 'US Dollar / Swiss Franc',
    base: 'USD',
    quote: 'CHF',
    decimals: 5,
    pipSize: 0.0001,
    unitLabel: 'p',
    spreadPips: 1.3,
    basePrice: 0.8836,
    volatility: 0.001,
    minLot: 0.01,
    maxLot: 25,
    lotStep: 0.01,
    contractMultiplier: 100_000,
    sessionNote: 'Zurich / European Flow',
  },
  'EUR/GBP': {
    symbol: 'EUR/GBP',
    category: 'forex',
    brokerLabel: 'FX Spot',
    name: 'Euro / British Pound',
    base: 'EUR',
    quote: 'GBP',
    decimals: 5,
    pipSize: 0.0001,
    unitLabel: 'p',
    spreadPips: 1.1,
    basePrice: 0.8525,
    volatility: 0.0007,
    minLot: 0.01,
    maxLot: 25,
    lotStep: 0.01,
    contractMultiplier: 100_000,
    sessionNote: 'European Cross Desk',
  },

  // Deriv Synthetic Indices (24/7 algorithmic indices)
  V75: {
    symbol: 'V75',
    derivSymbol: 'R_75',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 75 Index',
    base: 'V75',
    quote: 'USD',
    decimals: 4,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 8.0,
    basePrice: 41365.0,
    volatility: 260.0,
    minLot: 0.001,
    maxLot: 5,
    lotStep: 0.001,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 75% Volatility',
  },
  V100: {
    symbol: 'V100',
    derivSymbol: 'R_100',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 100 Index',
    base: 'V100',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 1.2,
    basePrice: 489.55,
    volatility: 3.8,
    minLot: 0.5,
    maxLot: 40,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 100% Volatility',
  },
  V25: {
    symbol: 'V25',
    derivSymbol: 'R_25',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 25 Index',
    base: 'V25',
    quote: 'USD',
    decimals: 3,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.5,
    basePrice: 3063.98,
    volatility: 5.5,
    minLot: 0.5,
    maxLot: 50,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 25% Volatility',
  },
  'V75 (1s)': {
    symbol: 'V75 (1s)',
    derivSymbol: '1HZ75V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 75 (1s) Index',
    base: 'V75_1S',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 1.5,
    basePrice: 2784.0,
    volatility: 16.0,
    minLot: 0.05,
    maxLot: 20,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second Tick Engine',
  },
  'BOOM 1000': {
    symbol: 'BOOM 1000',
    derivSymbol: 'BOOM1000',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Boom 1000 Index',
    base: 'BOOM1000',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 0.8,
    basePrice: 16257.13,
    volatility: 16.5,
    minLot: 0.2,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · Upward Spike Regime',
  },
  'CRASH 1000': {
    symbol: 'CRASH 1000',
    derivSymbol: 'CRASH1000',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Crash 1000 Index',
    base: 'CRASH1000',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 0.8,
    basePrice: 5584.49,
    volatility: 12.2,
    minLot: 0.2,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · Downward Drop Regime',
  },
  'STEP IDX': {
    symbol: 'STEP IDX',
    derivSymbol: 'stpRNG',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Step Index',
    base: 'STEP',
    quote: 'USD',
    decimals: 1,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 7281.5,
    volatility: 2.6,
    minLot: 0.1,
    maxLot: 20,
    lotStep: 0.1,
    contractMultiplier: 10,
    sessionNote: 'Deriv 24/7 · Symmetric 0.1 Step',
  },
  V10: {
    symbol: 'V10',
    derivSymbol: 'R_10',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 10 Index',
    base: 'V10',
    quote: 'USD',
    decimals: 3,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 1.5,
    basePrice: 4969.763,
    volatility: 7.3,
    minLot: 0.5,
    maxLot: 50,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 10% Volatility',
  },
  V50: {
    symbol: 'V50',
    derivSymbol: 'R_50',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 50 Index',
    base: 'V50',
    quote: 'USD',
    decimals: 4,
    pipSize: 0.01,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 81.1583,
    volatility: 0.65,
    minLot: 4.0,
    maxLot: 200,
    lotStep: 0.5,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 50% Volatility',
  },
  'V10 (1s)': {
    symbol: 'V10 (1s)',
    derivSymbol: '1HZ10V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 10 (1s) Index',
    base: 'V10_1S',
    quote: 'USD',
    decimals: 2,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 9798.01,
    volatility: 16.5,
    minLot: 0.5,
    maxLot: 50,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second 10% Vol',
  },
  'V50 (1s)': {
    symbol: 'V50 (1s)',
    derivSymbol: '1HZ50V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 50 (1s) Index',
    base: 'V50_1S',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 15.0,
    basePrice: 242740.11,
    volatility: 1850.0,
    minLot: 0.005,
    maxLot: 5,
    lotStep: 0.005,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second 50% Vol',
  },
  'V100 (1s)': {
    symbol: 'V100 (1s)',
    derivSymbol: '1HZ100V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 100 (1s) Index',
    base: 'V100_1S',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 1.8,
    basePrice: 2370.7,
    volatility: 42.0,
    minLot: 0.2,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second 100% Vol',
  },
  'BOOM 500': {
    symbol: 'BOOM 500',
    derivSymbol: 'BOOM500',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Boom 500 Index',
    base: 'BOOM500',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 0.8,
    basePrice: 5990.547,
    volatility: 24.0,
    minLot: 0.2,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 500-Tick Upward Spike',
  },
  'BOOM 300': {
    symbol: 'BOOM 300',
    derivSymbol: 'BOOM300N',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Boom 300 Index',
    base: 'BOOM300N',
    quote: 'USD',
    decimals: 3,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 516.061,
    volatility: 7.5,
    minLot: 1.0,
    maxLot: 50,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 300-Tick Upward Spike',
  },
  'CRASH 500': {
    symbol: 'CRASH 500',
    derivSymbol: 'CRASH500',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Crash 500 Index',
    base: 'CRASH500',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 0.8,
    basePrice: 2858.917,
    volatility: 11.5,
    minLot: 0.2,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 500-Tick Downward Drop',
  },
  'CRASH 300': {
    symbol: 'CRASH 300',
    derivSymbol: 'CRASH300N',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Crash 300 Index',
    base: 'CRASH300N',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 1.0,
    basePrice: 2157.026,
    volatility: 38.0,
    minLot: 0.5,
    maxLot: 40,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 300-Tick Downward Drop',
  },
  'JUMP 25': {
    symbol: 'JUMP 25',
    derivSymbol: 'JD25',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Jump 25 Index',
    base: 'JD25',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 8.0,
    basePrice: 121518.21,
    volatility: 680.0,
    minLot: 0.01,
    maxLot: 5,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 25% Vol + Jumps',
  },
  'JUMP 75': {
    symbol: 'JUMP 75',
    derivSymbol: 'JD75',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Jump 75 Index',
    base: 'JD75',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 2.5,
    basePrice: 3287.5,
    volatility: 22.0,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 75% Vol + Jumps',
  },
  'JUMP 100': {
    symbol: 'JUMP 100',
    derivSymbol: 'JD100',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Jump 100 Index',
    base: 'JD100',
    quote: 'USD',
    decimals: 2,
    pipSize: 0.01,
    unitLabel: 'pt',
    spreadPips: 3.0,
    basePrice: 24.81,
    volatility: 0.52,
    minLot: 0.01,
    maxLot: 50,
    lotStep: 0.01,
    contractMultiplier: 100,
    sessionNote: 'Deriv 24/7 · 100% Vol + Jumps',
  },
  'RANGE 100': {
    symbol: 'RANGE 100',
    derivSymbol: 'RB100',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Range Break 100 Index',
    base: 'RB100',
    quote: 'USD',
    decimals: 1,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 3.0,
    basePrice: 49891.0,
    volatility: 80.0,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · Range Breakout Engine',
  },
  'V15 (1s)': {
    symbol: 'V15 (1s)',
    derivSymbol: '1HZ15V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 15 (1s) Index',
    base: 'V15_1S',
    quote: 'USD',
    decimals: 3,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 14161.671,
    volatility: 32.0,
    minLot: 0.2,
    maxLot: 50,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second 15% Vol',
  },
  'V25 (1s)': {
    symbol: 'V25 (1s)',
    derivSymbol: '1HZ25V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 25 (1s) Index',
    base: 'V25_1S',
    quote: 'USD',
    decimals: 2,
    pipSize: 10.0,
    unitLabel: 'pt',
    spreadPips: 18.0,
    basePrice: 992941.27,
    volatility: 3800.0,
    minLot: 0.005,
    maxLot: 5,
    lotStep: 0.005,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second 25% Vol',
  },
  'V30 (1s)': {
    symbol: 'V30 (1s)',
    derivSymbol: '1HZ30V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 30 (1s) Index',
    base: 'V30_1S',
    quote: 'USD',
    decimals: 3,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.5,
    basePrice: 7013.941,
    volatility: 30.0,
    minLot: 0.2,
    maxLot: 50,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second 30% Vol',
  },
  'V90 (1s)': {
    symbol: 'V90 (1s)',
    derivSymbol: '1HZ90V',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Volatility 90 (1s) Index',
    base: 'V90_1S',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 3.0,
    basePrice: 23386.375,
    volatility: 280.0,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 1-Second 90% Vol',
  },
  'BOOM 600': {
    symbol: 'BOOM 600',
    derivSymbol: 'BOOM600',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Boom 600 Index',
    base: 'BOOM600',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 0.8,
    basePrice: 5544.94,
    volatility: 19.0,
    minLot: 0.2,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 600-Tick Upward Spike',
  },
  'CRASH 600': {
    symbol: 'CRASH 600',
    derivSymbol: 'CRASH600',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Crash 600 Index',
    base: 'CRASH600',
    quote: 'USD',
    decimals: 3,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 1.2,
    basePrice: 21536.096,
    volatility: 75.0,
    minLot: 0.05,
    maxLot: 20,
    lotStep: 0.05,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 600-Tick Downward Drop',
  },
  'STEP 200': {
    symbol: 'STEP 200',
    derivSymbol: 'stpRNG2',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Step Index 200',
    base: 'STEP200',
    quote: 'USD',
    decimals: 1,
    pipSize: 0.2,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 11388.6,
    volatility: 16.0,
    minLot: 0.1,
    maxLot: 20,
    lotStep: 0.1,
    contractMultiplier: 5,
    sessionNote: 'Deriv 24/7 · Symmetric 0.2 Step',
  },
  'STEP 500': {
    symbol: 'STEP 500',
    derivSymbol: 'stpRNG5',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Step Index 500',
    base: 'STEP500',
    quote: 'USD',
    decimals: 1,
    pipSize: 0.5,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 3825.0,
    volatility: 42.0,
    minLot: 0.1,
    maxLot: 20,
    lotStep: 0.1,
    contractMultiplier: 2,
    sessionNote: 'Deriv 24/7 · Symmetric 0.5 Step',
  },
  'JUMP 10': {
    symbol: 'JUMP 10',
    derivSymbol: 'JD10',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Jump 10 Index',
    base: 'JD10',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 5.0,
    basePrice: 88481.56,
    volatility: 165.0,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 10% Vol + Jumps',
  },
  'JUMP 50': {
    symbol: 'JUMP 50',
    derivSymbol: 'JD50',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Jump 50 Index',
    base: 'JD50',
    quote: 'USD',
    decimals: 2,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 6.0,
    basePrice: 67674.97,
    volatility: 520.0,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 50% Vol + Jumps',
  },
  'RANGE 200': {
    symbol: 'RANGE 200',
    derivSymbol: 'RB200',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Range Break 200 Index',
    base: 'RB200',
    quote: 'USD',
    decimals: 1,
    pipSize: 1.0,
    unitLabel: 'pt',
    spreadPips: 3.5,
    basePrice: 72178.0,
    volatility: 105.0,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · 200-Touch Range Breakout',
  },
  'BULL IDX': {
    symbol: 'BULL IDX',
    derivSymbol: 'RDBULL',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Bull Market Index',
    base: 'RDBULL',
    quote: 'USD',
    decimals: 4,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 1180.7964,
    volatility: 26.0,
    minLot: 0.1,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · Bullish Market Simulation',
  },
  'BEAR IDX': {
    symbol: 'BEAR IDX',
    derivSymbol: 'RDBEAR',
    category: 'synthetic',
    brokerLabel: 'Deriv Synthetics',
    name: 'Bear Market Index',
    base: 'RDBEAR',
    quote: 'USD',
    decimals: 4,
    pipSize: 0.1,
    unitLabel: 'pt',
    spreadPips: 2.0,
    basePrice: 934.6084,
    volatility: 18.0,
    minLot: 0.1,
    maxLot: 30,
    lotStep: 0.1,
    contractMultiplier: 1,
    sessionNote: 'Deriv 24/7 · Bearish Market Simulation',
  },
};

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 5 * 60,
  '15m': 15 * 60,
  '30m': 30 * 60,
  '1H': 60 * 60,
  '4H': 4 * 60 * 60,
  '1D': 24 * 60 * 60,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(pair: PairSymbol, timeframe: Timeframe): number {
  const str = `${pair}:${timeframe}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function roundPrice(price: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(price * factor) / factor;
}

export function formatPrice(price: number, decimals: number): string {
  return price.toFixed(decimals);
}

export function getBidAsk(
  midPrice: number,
  spec: PairSpec
): { bid: number; ask: number } {
  const spread = spec.spreadPips * spec.pipSize;
  const bid = roundPrice(midPrice - spread / 2, spec.decimals);
  const ask = roundPrice(bid + spread, spec.decimals);
  return { bid, ask };
}

export function generateInitialCandles(
  pair: PairSymbol,
  timeframe: Timeframe,
  count = 96,
  anchorEndTimeSec = 1796736000
): Candle[] {
  const spec = PAIR_SPECS[pair];
  const stepSec = TIMEFRAME_SECONDS[timeframe];
  const tfMultiplier =
    timeframe === '1m'
      ? 0.16
      : timeframe === '5m'
        ? 0.34
        : timeframe === '15m'
          ? 0.55
          : timeframe === '30m'
            ? 0.75
            : timeframe === '1H'
              ? 1
              : timeframe === '4H'
                ? 1.75
                : 2.8;

  const rand = mulberry32(hashSeed(pair, timeframe));
  const stepVol = spec.volatility * tfMultiplier;

  const raw: Array<{
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }> = [];

  let price = spec.basePrice * (0.992 + rand() * 0.016);
  let regime = (rand() - 0.5) * 0.45;

  for (let i = 0; i < count; i++) {
    if (i % 12 === 0) {
      regime = (rand() - 0.48) * 0.72;
    }

    const open = price;
    let delta: number;

    if (pair.startsWith('BOOM ')) {
      // Characteristic downward drift with periodic sharp upward spikes
      const spike = rand() > 0.86 ? stepVol * (1.8 + rand() * 1.4) : 0;
      delta = spike > 0 ? spike : -Math.abs(rand() * stepVol * 0.36);
    } else if (pair.startsWith('CRASH ')) {
      // Characteristic upward drift with periodic sharp downward drops
      const drop = rand() > 0.86 ? -stepVol * (1.8 + rand() * 1.4) : 0;
      delta = drop < 0 ? drop : Math.abs(rand() * stepVol * 0.36);
    } else if (pair.startsWith('JUMP ')) {
      const jump = rand() > 0.88 ? (rand() > 0.5 ? 1 : -1) * stepVol * 2.4 : 0;
      const shock = (rand() + rand() - 1) * stepVol * 0.85;
      delta = jump + shock + regime * stepVol * 0.25;
    } else {
      const wave = Math.sin(i * 0.24) * 0.24;
      const shock = (rand() + rand() - 1) * stepVol;
      const drift = (regime + wave) * stepVol * 0.38;
      delta = drift + shock;
    }

    const close = Math.max(spec.pipSize * 10, open + delta);
    const upperWick = Math.abs(rand() * stepVol * 0.8);
    const lowerWick = Math.abs(rand() * stepVol * 0.8);
    const high = Math.max(open, close) + upperWick;
    const low = Math.min(open, close) - lowerWick;
    const volume = Math.round(
      950 + rand() * 2900 + (Math.abs(close - open) / spec.pipSize) * 18
    );

    raw.push({ open, high, low, close, volume });
    price = close;
  }

  const offset = spec.basePrice - raw[raw.length - 1].close;
  const startTime = anchorEndTimeSec - (count - 1) * stepSec;

  return raw.map((c, idx) => ({
    time: startTime + idx * stepSec,
    open: roundPrice(c.open + offset, spec.decimals),
    high: roundPrice(c.high + offset, spec.decimals),
    low: roundPrice(c.low + offset, spec.decimals),
    close: roundPrice(c.close + offset, spec.decimals),
    volume: c.volume,
  }));
}

export function advanceCandleSeries(
  candles: Candle[],
  spec: PairSpec,
  timeframe: Timeframe,
  randomValue: number
): Candle[] {
  if (candles.length === 0) return candles;
  const stepSec = TIMEFRAME_SECONDS[timeframe];
  const last = candles[candles.length - 1];

  let delta: number;
  if (spec.symbol.startsWith('BOOM ')) {
    delta =
      randomValue > 0.92
        ? spec.volatility * 1.35
        : -Math.abs(randomValue - 0.5) * spec.volatility * 0.16;
  } else if (spec.symbol.startsWith('CRASH ')) {
    delta =
      randomValue < 0.08
        ? -spec.volatility * 1.35
        : Math.abs(randomValue - 0.5) * spec.volatility * 0.16;
  } else if (spec.symbol.startsWith('STEP ')) {
    const steps = Math.round((randomValue - 0.5) * 8);
    delta = steps * spec.pipSize;
  } else {
    delta = (randomValue - 0.5) * spec.volatility * 0.34;
  }

  const nextClose = roundPrice(
    Math.max(spec.pipSize * 10, last.close + delta),
    spec.decimals
  );

  const shouldRoll = Math.abs(randomValue - 0.5) > 0.45;
  if (shouldRoll) {
    const newBar: Candle = {
      time: last.time + stepSec,
      open: last.close,
      high: roundPrice(Math.max(last.close, nextClose), spec.decimals),
      low: roundPrice(Math.min(last.close, nextClose), spec.decimals),
      close: nextClose,
      volume: Math.round(620 + (Math.abs(delta) / spec.pipSize) * 15),
    };
    return [...candles.slice(1), newBar];
  }

  const updatedLast: Candle = {
    ...last,
    close: nextClose,
    high: roundPrice(Math.max(last.high, nextClose), spec.decimals),
    low: roundPrice(Math.min(last.low, nextClose), spec.decimals),
    volume: last.volume + Math.round(40 + (Math.abs(delta) / spec.pipSize) * 8),
  };

  return [...candles.slice(0, -1), updatedLast];
}

export function applyExternalTick(
  candles: Candle[],
  spec: PairSpec,
  timeframe: Timeframe,
  liveMidPrice: number,
  tickTimeSec: number
): Candle[] {
  if (candles.length === 0) return candles;
  const stepSec = TIMEFRAME_SECONDS[timeframe];
  const last = candles[candles.length - 1];
  const rounded = roundPrice(liveMidPrice, spec.decimals);

  if (tickTimeSec >= last.time + stepSec) {
    const newBar: Candle = {
      time: Math.floor(tickTimeSec / stepSec) * stepSec,
      open: last.close,
      high: Math.max(last.close, rounded),
      low: Math.min(last.close, rounded),
      close: rounded,
      volume: 120,
    };
    return [...candles.slice(1), newBar];
  }

  return [
    ...candles.slice(0, -1),
    {
      ...last,
      close: rounded,
      high: roundPrice(Math.max(last.high, rounded), spec.decimals),
      low: roundPrice(Math.min(last.low, rounded), spec.decimals),
      volume: last.volume + 15,
    },
  ];
}

export function calculateEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const ema: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

export function calculateRSI(closes: number[], period = 14): number[] {
  if (closes.length === 0) return [];
  const rsi: number[] = new Array(closes.length).fill(50);
  if (closes.length <= period) return rsi;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const computeValue = (ag: number, al: number): number => {
    if (al === 0 && ag === 0) return 50;
    if (al === 0) return 100;
    const rs = ag / al;
    return 100 - 100 / (1 + rs);
  };

  rsi[period] = computeValue(avgGain, avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    rsi[i] = computeValue(avgGain, avgLoss);
  }

  return rsi;
}

export function calculateATR(candles: Candle[], period = 14): number[] {
  if (candles.length === 0) return [];
  const trs: number[] = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - prevClose),
      Math.abs(candles[i].low - prevClose)
    );
    trs.push(tr);
  }
  return calculateEMA(trs, period);
}

export function computeTechnicalSnapshot(
  candles: Candle[],
  spec: PairSpec
): TechnicalSnapshot {
  const closes = candles.map((c) => c.close);
  const ema20Arr = calculateEMA(closes, 20);
  const ema50Arr = calculateEMA(closes, 50);
  const rsiArr = calculateRSI(closes, 14);
  const atrArr = calculateATR(candles, 14);

  const lastClose = closes[closes.length - 1] ?? spec.basePrice;
  const ema20 = roundPrice(ema20Arr[ema20Arr.length - 1] ?? lastClose, spec.decimals);
  const ema50 = roundPrice(ema50Arr[ema50Arr.length - 1] ?? lastClose, spec.decimals);
  const rsi14 = Number((rsiArr[rsiArr.length - 1] ?? 50).toFixed(1));
  const atr14 = roundPrice(atrArr[atrArr.length - 1] ?? spec.volatility, spec.decimals);

  const lookback = candles.slice(-24);
  const high24h = Math.max(...lookback.map((c) => c.high));
  const low24h = Math.min(...lookback.map((c) => c.low));
  const open24h = lookback[0]?.open ?? lastClose;
  const changePct24h = Number(
    (((lastClose - open24h) / open24h) * 100).toFixed(2)
  );

  const swingWindow = candles.slice(-30);
  const support = roundPrice(Math.min(...swingWindow.map((c) => c.low)), spec.decimals);
  const resistance = roundPrice(Math.max(...swingWindow.map((c) => c.high)), spec.decimals);

  const emaDiffUnits = Math.abs(ema20 - ema50) / spec.pipSize;
  const threshold = spec.category === 'synthetic' ? 1.5 : 4;
  let trend: TechnicalSnapshot['trend'] = 'Ranging';
  if (emaDiffUnits >= threshold) {
    trend = ema20 > ema50 ? 'Bullish' : 'Bearish';
  }

  return {
    ema20,
    ema50,
    rsi14,
    atr14,
    trend,
    support,
    resistance,
    changePct24h,
    high24h: roundPrice(high24h, spec.decimals),
    low24h: roundPrice(low24h, spec.decimals),
  };
}
