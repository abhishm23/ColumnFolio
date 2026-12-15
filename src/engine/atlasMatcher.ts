/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Deterministic Operational Rule & Schema Pattern Matcher
 *
 * Maps any profiled tabular dataset deterministically to its canonical
 * margin, receivables, cashflow, tax-credit, payables, or operations pattern
 * using pure schema & column-taxonomy rules — zero external services.
 */

import { ColumnProfile, DatasetProfile, MatchedBusinessProblem } from './types';

interface RuleSignal {
  role: string;
  patterns: RegExp[];
  requiredCode?: ColumnProfile['storageCode'][];
  excludeStock?: boolean;
  required?: boolean;
  weight: number;
}

interface ProblemRuleDefinition {
  problemCode: string;
  atlasCode: string;
  chapter: MatchedBusinessProblem['chapter'];
  decisionWindow: NonNullable<MatchedBusinessProblem['decisionWindow']>;
  canonicalSchemas: string[];
  executiveQuestion: string;
  businessScenario: string;
  methodologySummary: string;
  antiSlopGrainRule: string;
  signals: RuleSignal[];
}

const PROBLEM_RULES: ProblemRuleDefinition[] = [
  {
    problemCode: 'RCA-P09',
    atlasCode: 'SKU 4-Way Margin Bridge',
    chapter: 'Margin, Pricing & SKU Unit Economics',
    decisionWindow: 'Before Repricing',
    canonicalSchemas: ['sale', 'item', 'input_cost'],
    executiveQuestion: 'Why did sales revenue change while gross profit moved differently?',
    businessScenario:
      '4-way Price-Volume-Mix-Cost gross profit bridge across SKUs, channels, and comparative periods.',
    methodologySummary:
      'Decomposes gross margin delta into Volume scale, Product Mix shift toward lower/higher-margin items, Unit Selling Price realization, and Unit Input Cost pressure.',
    antiSlopGrainRule:
      'Aggregate unit sales and revenue by (period × item) before computing weighted unit price and unit cost; never average SKU margin percentages unweighted.',
    signals: [
      { role: 'period', patterns: [/period|month|quarter|sale_date|date/], weight: 18 },
      { role: 'item', patterns: [/item|sku|product|category|segment/], weight: 20 },
      { role: 'qty', patterns: [/qty|quantity|units|volume/], requiredCode: ['Q', 'N'], excludeStock: true, weight: 24 },
      { role: 'price_or_rev', patterns: [/unit_price|selling_price|price|net_sales|revenue|gross_sales/], requiredCode: ['M'], required: true, weight: 22 },
      { role: 'cost', patterns: [/unit_cost|cogs|cost|std_cost|input_cost/], requiredCode: ['M'], required: true, weight: 26 },
    ],
  },
  {
    problemCode: 'RCA-P03',
    atlasCode: 'Invoice Ageing & Collection Triage',
    chapter: 'Cashflow, Liquidity & Payables',
    decisionWindow: 'This Week',
    canonicalSchemas: ['invoice', 'application', 'collection', 'party'],
    executiveQuestion: 'Which overdue customer invoices represent clear collectible cash vs unapplied advances or claims?',
    businessScenario:
      'Accounts Receivable ageing, unapplied receipt reconciliation, and delivery-claim invoice triage.',
    methodologySummary:
      'Separates Gross Billed Receivables into Applied Receipts, Unapplied Advances sitting on account, Disputed Delivery/Pricing holds, and Clear Collectible Overdue Dues prioritized by days past due.',
    antiSlopGrainRule:
      'Aggregate receipt applications per invoice_id prior to joining claim logs so multi-receipt invoices never double-count open gross balance.',
    signals: [
      { role: 'invoice', patterns: [/invoice_id|inv_no|doc_id|bill_id/], weight: 22 },
      { role: 'customer', patterns: [/customer|party|buyer|client|account/], weight: 18 },
      { role: 'gross', patterns: [/gross|billed|invoice_amt|amount_inr/], requiredCode: ['M'], weight: 20 },
      { role: 'applied', patterns: [/applied|paid|collected|receipt/], requiredCode: ['M'], weight: 22 },
      { role: 'disputed', patterns: [/disputed|dispute|hold_amt|claim/], requiredCode: ['M', 'B'], weight: 24 },
      { role: 'overdue', patterns: [/dpd|overdue|due_date|days_past_due|age_days/], weight: 18 },
    ],
  },
  {
    problemCode: 'RCA-P01',
    atlasCode: 'Branch Cashflow & Reserve Monitor',
    chapter: 'Cashflow, Liquidity & Payables',
    decisionWindow: 'Before Paying',
    canonicalSchemas: ['bank_day', 'cash_plan', 'reserve_buffer'],
    executiveQuestion: 'Can daily branch inflows cover payroll, rent, and supplier payouts above our minimum cash buffer?',
    businessScenario:
      'Daily multi-branch operating cashflow & reserve monitor (usable cash minus earmarked deposits vs minimum operating buffer).',
    methodologySummary:
      'Tracks opening cash and daily closing snapshots (closing_cash_inr − reserved_inr) against inflows, supplier/payroll/rent outflows, and minimum cash buffer.',
    antiSlopGrainRule:
      'Closing cash balances are daily stock snapshots — never sum closing_cash_inr across dates; accumulate only net daily inflows/outflows onto opening cash.',
    signals: [
      { role: 'cash_day', patterns: [/cash_day|cash_date|value_date|plan_date|txn_date|day|date/], weight: 16 },
      { role: 'closing_cash', patterns: [/closing_inr|closing_cash|cash_balance|usable_cash|opening_cash/], requiredCode: ['M'], weight: 26 },
      { role: 'blocked', patterns: [/blocked_inr|reserved_inr|lien|restricted|floor_inr|min_buffer|reserve_floor/], requiredCode: ['M'], weight: 24 },
      { role: 'inflow_outflow', patterns: [/cash_effect|inflow|outflow|net_cash|scheduled_amt/], requiredCode: ['M'], weight: 22 },
      { role: 'category_or_branch', patterns: [/flow_category|branch|delay_days|priority|category/], weight: 16 },
    ],
  },
  {
    problemCode: 'RCA-P06',
    atlasCode: 'GSTR-2B / Purchase Credit Match',
    chapter: 'Cashflow, Liquidity & Payables',
    decisionWindow: 'Before Paying',
    canonicalSchemas: ['tax_doc', 'vendor_line', 'party'],
    executiveQuestion: 'Which supplier bills show GSTR-2B input credit gaps before releasing vendor payment?',
    businessScenario:
      'Purchase Register vs GSTR-2B Input Tax Credit (ITC) invoice-grain reconciliation.',
    methodologySummary:
      'Matches Purchase Register tax claims against GSTR-2B portal filings by normalized (supplier_gstin + doc_no), separating Matched Eligible ITC from Missing GSTR-1 Filings, Tax Rate Mismatches, and Blocked Credits.',
    antiSlopGrainRule:
      'Strip punctuation/spaces from invoice numbers (e.g. INV/25-26/008 -> INV2526008) before key matching and preserve leading zeros on 15-character GSTINs (`K`).',
    signals: [
      { role: 'gstin', patterns: [/gstin|tax_id|vat_id|tin/], weight: 26 },
      { role: 'supplier', patterns: [/supplier|vendor|party/], weight: 14 },
      { role: 'books_tax', patterns: [/books_itc|book_tax|purchase_tax|claimed_itc/], requiredCode: ['M'], weight: 26 },
      { role: 'portal_tax', patterns: [/portal_itc|gstr2b_itc|portal_tax|matched_itc/], requiredCode: ['M'], weight: 26 },
      { role: 'blocked_or_status', patterns: [/blocked_itc|ineligible_itc|filing_status|match_status/], weight: 20 },
    ],
  },
  {
    problemCode: 'RCA-P05',
    atlasCode: '3-Way Supplier Bill Match',
    chapter: 'Cashflow, Liquidity & Payables',
    decisionWindow: 'Before Paying',
    canonicalSchemas: ['purchase', 'receipt', 'vendor_line', 'payee_change', 'party'],
    executiveQuestion: 'Should payables release these supplier bills, or hold rate variances and unverified payee changes?',
    businessScenario:
      '3-Way Accounts Payable Match (PO vs Goods Receipt vs Supplier Bill) and payee bank change verification.',
    methodologySummary:
      'Decomposes invoice variance into Price Effect = billed_qty × (inv_rate − po_rate) and Quantity Effect = (billed_qty − accepted_qty) × po_rate, while flagging unverified payee bank changes.',
    antiSlopGrainRule:
      'Aggregate multiple goods-receipt lots to po_line before matching against supplier invoice lines so split deliveries do not multiply PO quantities.',
    signals: [
      { role: 'po_line', patterns: [/po_line|po_id|purchase_id/], weight: 22 },
      { role: 'supplier', patterns: [/supplier|vendor|party/], weight: 16 },
      { role: 'po_rate', patterns: [/po_rate|contract_rate|std_rate/], requiredCode: ['M', 'R'], weight: 24 },
      { role: 'inv_rate', patterns: [/inv_rate|billed_rate|actual_rate/], requiredCode: ['M', 'R'], weight: 24 },
      { role: 'accepted_qty', patterns: [/accepted_qty|received_qty|grn_qty/], requiredCode: ['Q', 'N'], weight: 22 },
      { role: 'billed_qty', patterns: [/billed_qty|inv_qty/], requiredCode: ['Q', 'N'], weight: 20 },
      { role: 'bank_verified', patterns: [/verified|bank_verified|payee_verified/], requiredCode: ['B'], weight: 18 },
    ],
  },
  {
    problemCode: 'RCA-P02',
    atlasCode: 'Operating Profit-to-Cash Bridge',
    chapter: 'Cashflow, Liquidity & Payables',
    decisionWindow: 'Monthly Review',
    canonicalSchemas: ['cash_bridge', 'gl_entry', 'working_capital'],
    executiveQuestion: 'Why did operating profit diverge from net cash generated by operations?',
    businessScenario:
      'Profit-to-Cash Operating Working Capital Bridge across inventory, receivables, payables, and taxes.',
    methodologySummary:
      'Reconciles Operating Profit before working capital through Inventory cash movement, Receivables movement, Payables movement, and Taxes Paid to Net Operating Cash Flow.',
    antiSlopGrainRule:
      'An inventory or receivable build absorbs cash (negative cash effect), whereas a reduction releases cash (positive cash effect); keep closing stocks separate from period cash-flow movements.',
    signals: [
      { role: 'period_or_unit', patterns: [/period|fiscal_year|fy|quarter|branch|division/], weight: 16 },
      { role: 'op_profit', patterns: [/op_profit|operating_profit|ebitda|profit_before_wc/], requiredCode: ['M'], weight: 26 },
      { role: 'inventory_wc', patterns: [/inventory_cash|inv_effect|inventory_delta|wc_inventory/], requiredCode: ['M'], weight: 24 },
      { role: 'receivable_wc', patterns: [/receivable_cash|ar_effect|receivables_delta|wc_receivables/], requiredCode: ['M'], weight: 22 },
      { role: 'payable_wc', patterns: [/payable_cash|ap_effect|payables_delta|wc_payables/], requiredCode: ['M'], weight: 22 },
      { role: 'tax_or_cfo', patterns: [/tax_paid|taxes_paid|net_operating_cash|cfo_inr/], requiredCode: ['M'], weight: 20 },
    ],
  },
  {
    problemCode: 'RCA-P16',
    atlasCode: 'Import FX Rate Variance Bridge',
    chapter: 'Margin, Pricing & SKU Unit Economics',
    decisionWindow: 'Before Repricing',
    canonicalSchemas: ['fx_bill', 'fx_quote', 'purchase'],
    executiveQuestion: 'How much landed import cost variance came from market rate movement vs bank execution spread?',
    businessScenario:
      'Cross-border import settlement bridge separating market reference movement from bank execution markup.',
    methodologySummary:
      'Decomposes total local-currency FX variance Σ FCY × (Booked_FX − Budget_FX) into Market FX Drift Σ FCY × (Benchmark_FX − Budget_FX) and Execution Spread Σ FCY × (Booked_FX − Benchmark_FX).',
    antiSlopGrainRule:
      'Weight all FX rates strictly by foreign-currency notional (`foreign_amt`) — unweighted averages of daily spot rates distort true landed cost exposure.',
    signals: [
      { role: 'bill_or_ccy', patterns: [/bill_id|ccy|currency|shipment/], weight: 16 },
      { role: 'foreign_amt', patterns: [/foreign_amt|usd_amt|fcy_amt|notional_usd|eur_amt/], requiredCode: ['M', 'Q'], weight: 26 },
      { role: 'budget_fx', patterns: [/budget_fx|plan_fx|std_fx/], requiredCode: ['R', 'M'], weight: 24 },
      { role: 'market_fx', patterns: [/market_fx|benchmark_fx|rbi_fx|mid_fx/], requiredCode: ['R', 'M'], weight: 26 },
      { role: 'booked_fx', patterns: [/booked_fx|exec_fx|settled_fx|paid_fx/], requiredCode: ['R', 'M'], weight: 26 },
    ],
  },
  {
    problemCode: 'RCA-P24',
    atlasCode: 'Utility Energy vs Peak Demand Schedule',
    chapter: 'Inventory, Fulfilment & Operations',
    decisionWindow: 'Before Investing',
    canonicalSchemas: ['meter', 'tariff', 'work_slot'],
    executiveQuestion: 'Did electricity costs rise due to kWh consumption or 15-minute peak kW demand charges?',
    businessScenario:
      'Utility tariff decomposition separating active kWh energy charges from peak demand kW surcharge penalties.',
    methodologySummary:
      'Separates base active energy charges (kWh × tariff) from contracted kW demand overruns (MAX(peak_kw − contract_kw, 0) × penalty_rate) caused by simultaneous heavy-load startups.',
    antiSlopGrainRule:
      'kWh is additive across intervals (`SUM`), whereas billed kW demand is governed by the single highest coincident interval (`MAX`) in the billing cycle.',
    signals: [
      { role: 'feeder', patterns: [/feeder|meter|plant_zone|load_group|tariff_band/], weight: 18 },
      { role: 'kwh', patterns: [/kwh|energy_kwh|units_kwh/], requiredCode: ['Q', 'N'], weight: 26 },
      { role: 'peak_kw', patterns: [/peak_kw|max_kw|demand_kw|recorded_kw/], requiredCode: ['Q', 'N'], weight: 26 },
      { role: 'contract_kw', patterns: [/contract_kw|sanctioned_kw|limit_kw/], requiredCode: ['Q', 'N'], weight: 22 },
      { role: 'charges', patterns: [/energy_charge|demand_charge|penalty_inr|bill_inr/], requiredCode: ['M'], weight: 24 },
    ],
  },
  {
    problemCode: 'PLAYBOOK-X3',
    atlasCode: 'Recurring Cohort Retention Bridge',
    chapter: 'Subscription & Repeat Customer Cohorts',
    decisionWindow: 'Before Repricing',
    canonicalSchemas: ['subscription_mrr', 'account_cohort', 'party'],
    executiveQuestion: 'Is recurring revenue growth healthy, or are new signups masking cohort churn and downgrades?',
    businessScenario:
      'Recurring revenue cohort waterfall bridge, Gross Revenue Retention (GRR), and Net Revenue Retention (NRR).',
    methodologySummary:
      'Reconciles Opening MRR − Churned MRR − Contraction MRR + Expansion MRR + New MRR = Closing MRR, isolating existing-cohort NRR from new customer acquisition.',
    antiSlopGrainRule:
      'Opening and Closing MRR are point-in-time stock snapshots (never sum across months); GRR caps existing-customer retention before expansion at 100%.',
    signals: [
      { role: 'period', patterns: [/month|period|cohort/], weight: 16 },
      { role: 'opening_mrr', patterns: [/opening_mrr|start_mrr|mrr_open|arr_open/], requiredCode: ['M'], weight: 26 },
      { role: 'new_mrr', patterns: [/new_mrr|new_arr|new_booking/], requiredCode: ['M'], weight: 20 },
      { role: 'expansion', patterns: [/expansion|upsell|upgrade/], requiredCode: ['M'], weight: 22 },
      { role: 'churn', patterns: [/churn|cancelled_mrr|lost_mrr/], requiredCode: ['M'], weight: 24 },
      { role: 'contraction', patterns: [/contraction|downgrade/], requiredCode: ['M'], weight: 18 },
    ],
  },
  {
    problemCode: 'RCA-P21',
    atlasCode: 'Work-Center Bottleneck & Downtime',
    chapter: 'Inventory, Fulfilment & Operations',
    decisionWindow: 'Before Investing',
    canonicalSchemas: ['work_slot', 'job', 'stop_event', 'material'],
    executiveQuestion: 'Why are orders late despite moderate average utilization, and is wait time exceeding repair time?',
    businessScenario:
      'Work-center bottleneck capacity load (>100% effective load) and unplanned downtime decomposition (Wait vs Repair).',
    methodologySummary:
      'Computes station load = required_min / (gross_min − wait_min − repair_min) to expose hidden >100% bottlenecks, valuing wait_min vs repair_min at lost throughput rate.',
    antiSlopGrainRule:
      'Never average utilization across bottleneck and non-bottleneck stations; total throughput is bounded by the most constrained work center.',
    signals: [
      { role: 'station', patterns: [/station|work_center|line|machine|slot_id/], weight: 22 },
      { role: 'gross_min', patterns: [/gross_min|available_min|staff_cap|capacity_min/], requiredCode: ['N', 'Q'], weight: 24 },
      { role: 'required_min', patterns: [/required_min|run_min|setup_min|plan_qty/], requiredCode: ['N', 'Q'], weight: 22 },
      { role: 'wait_min', patterns: [/wait_min|response_min/], requiredCode: ['N', 'Q'], weight: 24 },
      { role: 'repair_min', patterns: [/repair_min|lost_min|downtime_min/], requiredCode: ['N', 'Q'], weight: 24 },
    ],
  },
  {
    problemCode: 'PLAYBOOK-O3',
    atlasCode: 'Channel Yield & Commission Leakage',
    chapter: 'Channel Yield & Marketplace Payouts',
    decisionWindow: 'Before Repricing',
    canonicalSchemas: ['booking_stay', 'room_night_yield', 'channel_commission'],
    executiveQuestion: 'Which booking or marketplace channels maximize net contribution after commissions and cancellations?',
    businessScenario:
      'Channel yield analysis comparing gross bookings, promotional discounts, platform commissions, and net contribution.',
    methodologySummary:
      'Bridges Gross Revenue minus Promotional Discounts, Cancellation Leakage, and Channel Commissions down to Net Realized Contribution per unit.',
    antiSlopGrainRule:
      'Keep booking creation date separate from service/delivery date so cancellation timing and daily capacity never mix grains.',
    signals: [
      { role: 'channel', patterns: [/channel|ota|booking_source|segment/], weight: 18 },
      { role: 'room_or_stay', patterns: [/room|nights|stay_date|occupancy|property/], weight: 26 },
      { role: 'adr', patterns: [/adr|room_rate|tariff|revpar/], requiredCode: ['M', 'R'], weight: 26 },
      { role: 'commission', patterns: [/commission|ota_fee|channel_fee/], requiredCode: ['M', 'R'], weight: 24 },
      { role: 'cancelled', patterns: [/cancel|no_show|refund/], weight: 18 },
    ],
  },
  {
    problemCode: 'RCA-P10',
    atlasCode: 'Customer Pocket Margin & Freight Cost',
    chapter: 'Margin, Pricing & SKU Unit Economics',
    decisionWindow: 'Before Repricing',
    canonicalSchemas: ['sale', 'serve_cost', 'party'],
    executiveQuestion: 'Are top-revenue customers actually losing margin after discounts, rush freight, and rework?',
    businessScenario:
      'Customer pocket-margin & fulfilment cost waterfall plus buyer concentration analysis.',
    methodologySummary:
      'Deducts product COGS, rebates, expedited freight, and rework cost from gross sales to rank accounts by true net pocket contribution.',
    antiSlopGrainRule:
      'Aggregate child order lines to customer account before calculating net margin percentage.',
    signals: [
      { role: 'customer', patterns: [/customer|account|buyer|parent_key|client/], weight: 20 },
      { role: 'revenue', patterns: [/revenue|gross_sales|billed/], requiredCode: ['M'], weight: 18 },
      { role: 'rebate', patterns: [/rebate|discount|allowance/], requiredCode: ['M'], weight: 22 },
      { role: 'freight', patterns: [/freight|shipping|logistics_cost|delivery_cost/], requiredCode: ['M'], weight: 24 },
      { role: 'serve_cost', patterns: [/serve_cost|support_cost|rework|return_cost/], requiredCode: ['M'], weight: 26 },
    ],
  },
  {
    problemCode: 'RCA-P18',
    atlasCode: 'Available-to-Promise Stock & OTIF',
    chapter: 'Inventory, Fulfilment & Operations',
    decisionWindow: 'This Week',
    canonicalSchemas: ['stock', 'stock_plan', 'order_line', 'delivery'],
    executiveQuestion: 'Why do stockouts and late deliveries happen despite high book stock on hand?',
    businessScenario:
      'Available-to-Promise inventory bridge (Book − Hold − Reserved vs Safety Buffer) and order-level OTIF.',
    methodologySummary:
      'Reconciles physical book stock down to free available-to-promise units after quality holds and order reservations.',
    antiSlopGrainRule:
      'Order OTIF requires every line of a customer order to be delivered on time and in full.',
    signals: [
      { role: 'sku_wh', patterns: [/sku|item|warehouse|depot/], weight: 18 },
      { role: 'book_stock', patterns: [/book|on_hand|closing_stock|counted/], requiredCode: ['Q', 'N'], weight: 24 },
      { role: 'held_reserved', patterns: [/held|reserved|quarantine|allocated|buffer/], requiredCode: ['Q', 'N'], weight: 26 },
      { role: 'otif', patterns: [/otif|on_time|in_full|promised_date|delivered_qty/], weight: 22 },
    ],
  },
];

export function matchBusinessProblems(profile: DatasetProfile): {
  primary: MatchedBusinessProblem;
  secondary: MatchedBusinessProblem[];
} {
  const scored: MatchedBusinessProblem[] = [];

  for (const rule of PROBLEM_RULES) {
    let earnedWeight = 0;
    let totalWeight = 0;
    let missingRequired = false;
    const matchedColumns: Record<string, string> = {};

    for (const sig of rule.signals) {
      totalWeight += sig.weight;
      let bestCol: ColumnProfile | null = null;

      for (const col of profile.columns) {
        if (col.validCount === 0) continue;
        const codeOk =
          !sig.requiredCode || sig.requiredCode.includes(col.storageCode);
        if (!codeOk) continue;
        if (sig.excludeStock && col.isCumulativeOrStock) continue;

        if (sig.patterns.some((rx) => rx.test(col.normalizedName))) {
          bestCol = col;
          break;
        }
      }

      if (bestCol) {
        earnedWeight += sig.weight;
        matchedColumns[sig.role] = bestCol.name;
      } else if (sig.required) {
        missingRequired = true;
      }
    }

    const score = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
    if (!missingRequired && score >= 42) {
      scored.push({
        problemCode: rule.problemCode,
        atlasCode: rule.atlasCode,
        chapter: rule.chapter,
        decisionWindow: rule.decisionWindow,
        canonicalSchemas: rule.canonicalSchemas,
        executiveQuestion: rule.executiveQuestion,
        businessScenario: rule.businessScenario,
        confidenceScore: score,
        matchedColumns,
        methodologySummary: rule.methodologySummary,
        antiSlopGrainRule: rule.antiSlopGrainRule,
      });
    }
  }

  scored.sort((a, b) => b.confidenceScore - a.confidenceScore || a.problemCode.localeCompare(b.problemCode));

  const universalFallback: MatchedBusinessProblem = {
    problemCode: 'CF-UNIVERSAL',
    atlasCode: 'Multi-Dimensional Ledger',
    chapter: 'General Operations & Business Ledger',
    decisionWindow: 'Monthly Review',
    canonicalSchemas: ['business_ledger', 'operational_fact'],
    executiveQuestion:
      'Which segments, periods, and cost or revenue drivers explain the net variance and concentration across this table?',
    businessScenario:
      'Deterministic multi-dimensional operational variance decomposition, Pareto concentration, and outlier diagnostics.',
    methodologySummary:
      'Separates additive flow measures from non-additive stock balances and weighted rates, constructing a period/segment contribution bridge, Pareto concentration curve, and 3D cross-dimensional surface.',
    antiSlopGrainRule:
      'Respects column storage taxonomy (`K/S/D/T/N/M/Q/R/B`): sums additive flows, reads end-of-period stock snapshots, and weights rates by volume denominators.',
    confidenceScore: 92,
    matchedColumns: Object.fromEntries(
      profile.columns.slice(0, 6).map((c) => [c.storageCode + '_' + c.normalizedName, c.name]),
    ),
  };

  if (scored.length === 0) {
    return { primary: universalFallback, secondary: [] };
  }

  return {
    primary: scored[0],
    secondary: scored.slice(1, 4),
  };
}
