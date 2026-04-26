// ============================================================
// FIELDMATE BETA 1 — Canadian Payroll Engine
// Core calculator following CRA rules for 2026
// ============================================================
// References:
//   - CRA T4127 Payroll Deductions Formulas
//   - CPP/CPP2 rates: https://www.canada.ca/en/revenue-agency
//   - EI rates: https://www.canada.ca/en/revenue-agency
// ============================================================

import { Decimal } from '@prisma/client/runtime/library';

// ============================================================
// 2026 TAX CONSTANTS (update annually from CRA)
// ============================================================

export const CRA_2026 = {
  // CPP (Canada Pension Plan)
  cpp: {
    rate: 0.0595,           // Employee rate
    employerRate: 0.0595,   // Employer matches
    maxPensionableEarnings: 71_300,
    basicExemption: 3_500,
    maxContribution: 4_034.10,
  },

  // CPP2 (second additional CPP - introduced 2024, expanded 2025-2026)
  cpp2: {
    rate: 0.04,
    upperEarningsLimit: 81_200,  // CPP2 ceiling
    maxContribution: 396.00,
  },

  // EI (Employment Insurance)
  ei: {
    employeeRate: 0.0166,
    employerMultiplier: 1.4,  // Employer pays 1.4x employee rate
    maxInsurableEarnings: 65_700,
    maxPremium: 1_090.62,
  },

  // Federal Tax Brackets (2026 estimated / indexed)
  federalBrackets: [
    { min: 0,       max: 57_375,   rate: 0.15 },
    { min: 57_375,  max: 114_750,  rate: 0.205 },
    { min: 114_750, max: 158_468,  rate: 0.26 },
    { min: 158_468, max: 225_599,  rate: 0.29 },
    { min: 225_599, max: Infinity, rate: 0.33 },
  ],

  // Federal Basic Personal Amount
  federalBasicPersonal: 16_129,

  // Pay periods
  payPeriodsPerYear: {
    weekly: 52,
    biweekly: 26,
    semimonthly: 24,
    monthly: 12,
  } as Record<string, number>,
};

// ============================================================
// PROVINCIAL TAX TABLES (2026 estimated)
// ============================================================

export const PROVINCIAL_TAX: Record<
  string,
  { brackets: { min: number; max: number; rate: number }[]; basicPersonal: number }
> = {
  ON: {
    brackets: [
      { min: 0,       max: 52_886,   rate: 0.0505 },
      { min: 52_886,  max: 105_775,  rate: 0.0915 },
      { min: 105_775, max: 150_000,  rate: 0.1116 },
      { min: 150_000, max: 220_000,  rate: 0.1216 },
      { min: 220_000, max: Infinity, rate: 0.1316 },
    ],
    basicPersonal: 11_865,
  },
  BC: {
    brackets: [
      { min: 0,       max: 47_937,   rate: 0.0506 },
      { min: 47_937,  max: 95_875,   rate: 0.077 },
      { min: 95_875,  max: 110_076,  rate: 0.105 },
      { min: 110_076, max: 133_664,  rate: 0.1229 },
      { min: 133_664, max: 181_232,  rate: 0.147 },
      { min: 181_232, max: 252_752,  rate: 0.168 },
      { min: 252_752, max: Infinity, rate: 0.205 },
    ],
    basicPersonal: 12_580,
  },
  AB: {
    brackets: [
      { min: 0,       max: 148_269,  rate: 0.10 },
      { min: 148_269, max: 177_922,  rate: 0.12 },
      { min: 177_922, max: 237_230,  rate: 0.13 },
      { min: 237_230, max: 355_845,  rate: 0.14 },
      { min: 355_845, max: Infinity, rate: 0.15 },
    ],
    basicPersonal: 21_885,
  },
  QC: {
    brackets: [
      { min: 0,       max: 51_780,   rate: 0.14 },
      { min: 51_780,  max: 103_545,  rate: 0.19 },
      { min: 103_545, max: 126_000,  rate: 0.24 },
      { min: 126_000, max: Infinity, rate: 0.2575 },
    ],
    basicPersonal: 17_183,
  },
  // Add remaining provinces as needed (MB, SK, NB, NS, NL, PE, NT, NU, YT)
  // Using ON as default fallback
};

// ============================================================
// OVERTIME RULES BY PROVINCE
// ============================================================

export const OVERTIME_THRESHOLDS: Record<string, { dailyHours: number; weeklyHours: number }> = {
  ON: { dailyHours: Infinity, weeklyHours: 44 },    // Ontario: 44 hrs/week
  BC: { dailyHours: 8, weeklyHours: 40 },           // BC: 8 hrs/day, 40/week
  AB: { dailyHours: 8, weeklyHours: 44 },           // Alberta: 8 hrs/day, 44/week
  QC: { dailyHours: Infinity, weeklyHours: 40 },    // Quebec: 40 hrs/week
  SK: { dailyHours: 8, weeklyHours: 40 },
  MB: { dailyHours: 8, weeklyHours: 40 },
  NB: { dailyHours: Infinity, weeklyHours: 44 },
  NS: { dailyHours: Infinity, weeklyHours: 48 },
  NL: { dailyHours: Infinity, weeklyHours: 40 },
  PE: { dailyHours: Infinity, weeklyHours: 48 },
  NT: { dailyHours: 8, weeklyHours: 40 },
  NU: { dailyHours: 8, weeklyHours: 40 },
  YT: { dailyHours: 8, weeklyHours: 40 },
};

// ============================================================
// PAYROLL CALCULATION INTERFACES
// ============================================================

export interface PayrollInput {
  employeeId: string;
  hourlyRate: number;
  overtimeMultiplier: number;
  province: string;
  payFrequency: string;      // "biweekly", "weekly", etc.
  regularHours: number;
  overtimeHours: number;
  ytdGrossEarnings: number;  // Year-to-date gross before this period
  ytdCppContributions: number;
  ytdEiPremiums: number;
  customDeductions?: {
    name: string;
    amount: number;
  }[];
}

export interface PayrollResult {
  employeeId: string;
  regularHours: number;
  overtimeHours: number;
  totalHours: number;

  // Pay
  regularPay: number;
  overtimePay: number;
  grossPay: number;

  // Deductions
  cppContribution: number;
  cpp2Contribution: number;
  eiPremium: number;
  federalTax: number;
  provincialTax: number;
  customDeductions: { name: string; amount: number }[];
  totalDeductions: number;

  // Net
  netPay: number;

  // Audit
  calculatedAt: Date;
  deductionBreakdown: Record<string, number>;
}

// ============================================================
// CORE CALCULATION FUNCTIONS
// ============================================================

/**
 * Calculate CPP contribution for this pay period.
 * Prorated by pay frequency, respects annual max.
 */
function calculateCPP(
  grossPay: number,
  ytdGross: number,
  ytdCpp: number,
  payPeriods: number
): number {
  const { rate, maxPensionableEarnings, basicExemption, maxContribution } = CRA_2026.cpp;

  // Already maxed out for the year
  if (ytdCpp >= maxContribution) return 0;

  // Pensionable earnings for this period
  const periodExemption = basicExemption / payPeriods;
  const pensionableEarnings = Math.max(0, grossPay - periodExemption);

  // Check if we'd exceed max pensionable earnings
  const remainingPensionable = Math.max(0, maxPensionableEarnings - ytdGross);
  const applicableEarnings = Math.min(pensionableEarnings, remainingPensionable);

  const contribution = applicableEarnings * rate;
  const remainingRoom = maxContribution - ytdCpp;

  return Math.min(parseFloat(contribution.toFixed(2)), remainingRoom);
}

/**
 * Calculate CPP2 (second additional CPP) contribution.
 */
function calculateCPP2(
  grossPay: number,
  ytdGross: number,
  payPeriods: number
): number {
  const { rate, upperEarningsLimit, maxContribution } = CRA_2026.cpp2;
  const firstCeiling = CRA_2026.cpp.maxPensionableEarnings;

  // CPP2 applies only to earnings between first ceiling and upper limit
  const annualizedGross = ytdGross + grossPay;
  if (annualizedGross <= firstCeiling) return 0;

  const cpp2Earnings = Math.min(annualizedGross, upperEarningsLimit) - firstCeiling;
  const periodCpp2 = (cpp2Earnings / payPeriods) * rate;

  return Math.min(parseFloat(periodCpp2.toFixed(2)), maxContribution);
}

/**
 * Calculate EI premium for this pay period.
 */
function calculateEI(
  grossPay: number,
  ytdEi: number,
  payPeriods: number
): number {
  const { employeeRate, maxInsurableEarnings, maxPremium } = CRA_2026.ei;

  if (ytdEi >= maxPremium) return 0;

  const periodMax = maxInsurableEarnings / payPeriods;
  const insurableEarnings = Math.min(grossPay, periodMax);
  const premium = insurableEarnings * employeeRate;
  const remainingRoom = maxPremium - ytdEi;

  return Math.min(parseFloat(premium.toFixed(2)), remainingRoom);
}

/**
 * Calculate federal income tax using progressive brackets.
 * Uses CRA's cumulative averaging method.
 */
function calculateFederalTax(
  annualizedTaxableIncome: number,
  payPeriods: number
): number {
  const { federalBrackets, federalBasicPersonal } = CRA_2026;

  // Apply basic personal amount
  const taxableIncome = Math.max(0, annualizedTaxableIncome - federalBasicPersonal);

  let annualTax = 0;
  for (const bracket of federalBrackets) {
    if (taxableIncome <= bracket.min) break;
    const taxableInBracket = Math.min(taxableIncome, bracket.max) - bracket.min;
    annualTax += taxableInBracket * bracket.rate;
  }

  return parseFloat((annualTax / payPeriods).toFixed(2));
}

/**
 * Calculate provincial income tax using province-specific brackets.
 */
function calculateProvincialTax(
  annualizedTaxableIncome: number,
  province: string,
  payPeriods: number
): number {
  const provTable = PROVINCIAL_TAX[province] || PROVINCIAL_TAX['ON'];
  const taxableIncome = Math.max(0, annualizedTaxableIncome - provTable.basicPersonal);

  let annualTax = 0;
  for (const bracket of provTable.brackets) {
    if (taxableIncome <= bracket.min) break;
    const taxableInBracket = Math.min(taxableIncome, bracket.max) - bracket.min;
    annualTax += taxableInBracket * bracket.rate;
  }

  return parseFloat((annualTax / payPeriods).toFixed(2));
}

// ============================================================
// MAIN PAYROLL CALCULATOR
// ============================================================

export function calculatePayroll(input: PayrollInput): PayrollResult {
  const payPeriods =
    CRA_2026.payPeriodsPerYear[input.payFrequency] ||
    CRA_2026.payPeriodsPerYear.biweekly;

  // 1. Calculate Gross Pay
  const regularPay = input.regularHours * input.hourlyRate;
  const overtimeRate = input.hourlyRate * input.overtimeMultiplier;
  const overtimePay = input.overtimeHours * overtimeRate;
  const grossPay = parseFloat((regularPay + overtimePay).toFixed(2));
  const totalHours = input.regularHours + input.overtimeHours;

  // 2. Annualize for tax bracket calculation
  const annualizedIncome = grossPay * payPeriods;

  // 3. Calculate statutory deductions
  const cppContribution = calculateCPP(
    grossPay,
    input.ytdGrossEarnings,
    input.ytdCppContributions,
    payPeriods
  );

  const cpp2Contribution = calculateCPP2(
    grossPay,
    input.ytdGrossEarnings,
    payPeriods
  );

  const eiPremium = calculateEI(
    grossPay,
    input.ytdEiPremiums,
    payPeriods
  );

  // Taxable income = Gross - CPP - EI (as per CRA formula)
  const annualizedTaxable = (grossPay - cppContribution - eiPremium) * payPeriods;

  const federalTax = calculateFederalTax(annualizedTaxable, payPeriods);
  const provincialTax = calculateProvincialTax(
    annualizedTaxable,
    input.province,
    payPeriods
  );

  // 4. Custom deductions (union dues, benefits, etc.)
  const customDeductions = input.customDeductions || [];
  const customTotal = customDeductions.reduce((sum, d) => sum + d.amount, 0);

  // 5. Total deductions and net pay
  const totalDeductions = parseFloat(
    (cppContribution + cpp2Contribution + eiPremium + federalTax + provincialTax + customTotal).toFixed(2)
  );
  const netPay = parseFloat((grossPay - totalDeductions).toFixed(2));

  // 6. Build result
  return {
    employeeId: input.employeeId,
    regularHours: input.regularHours,
    overtimeHours: input.overtimeHours,
    totalHours,
    regularPay: parseFloat(regularPay.toFixed(2)),
    overtimePay: parseFloat(overtimePay.toFixed(2)),
    grossPay,
    cppContribution,
    cpp2Contribution,
    eiPremium,
    federalTax,
    provincialTax,
    customDeductions,
    totalDeductions,
    netPay,
    calculatedAt: new Date(),
    deductionBreakdown: {
      cpp: cppContribution,
      cpp2: cpp2Contribution,
      ei: eiPremium,
      federal_tax: federalTax,
      provincial_tax: provincialTax,
      custom: customTotal,
    },
  };
}
