/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Curated Everyday SMB & Operations Sample Datasets for ColumnFolio.
 * 100% browser-local deterministic spreadsheets showcasing multi-period
 * margin bridges, B2B collection ageing, and multi-branch cashflow monitoring.
 */

export interface BundledDatasetMeta {
  id: string;
  name: string;
  domainTag: string;
  atlasReference: string;
  description: string;
  csvText: string;
}

export const BUNDLED_DATASETS: BundledDatasetMeta[] = [
  {
    id: 'retail-sku-margin-ledger',
    name: 'Retail & D2C SKU Margin & Cost Ledger',
    domainTag: 'Retail · SKU Margin',
    atlasReference: 'SKU 4-Way Margin Bridge',
    description:
      'Multi-quarter retail and D2C SKU sales ledger showing how rising Marketplace unit volume masked discount-driven price dilution, low-margin mix shift, and packaging/input cost inflation.',
    csvText: `sale_id,period,item_sku,sales_channel,qty,unit_price_inr,net_sales_inr,unit_cost_inr,cogs_inr,promo_flag
SL-101,2026-Q1,Handloom Cotton Kurta K12,Direct Store,180,1450,261000,780,140400,0
SL-102,2026-Q1,Brass Desk Lamp B04,Direct Store,95,2400,228000,1220,115900,0
SL-103,2026-Q1,Ceramic Dinner Set 6Pc,Online Storefront,140,1850,259000,1120,156800,0
SL-104,2026-Q1,Organic Spice Gift Box,Online Storefront,210,980,205800,620,130200,0
SL-105,2026-Q1,Cold-Pressed Mustard Oil 1L,Marketplace,420,420,176400,315,132300,0
SL-106,2026-Q1,Woven Bamboo Storage Basket,Marketplace,360,540,194400,415,149400,0
SL-201,2026-Q2,Handloom Cotton Kurta K12,Direct Store,165,1420,234300,830,136950,0
SL-202,2026-Q2,Brass Desk Lamp B04,Direct Store,88,2420,212960,1310,115280,0
SL-203,2026-Q2,Ceramic Dinner Set 6Pc,Online Storefront,155,1800,279000,1190,184450,1
SL-204,2026-Q2,Organic Spice Gift Box,Online Storefront,240,940,225600,665,159600,1
SL-205,2026-Q2,Cold-Pressed Mustard Oil 1L,Marketplace,640,395,252800,340,217600,1
SL-206,2026-Q2,Woven Bamboo Storage Basket,Marketplace,590,510,300900,445,262550,1
SL-301,2026-Q3,Handloom Cotton Kurta K12,Direct Store,150,1400,210000,875,131250,0
SL-302,2026-Q3,Brass Desk Lamp B04,Direct Store,78,2440,190320,1390,108420,0
SL-303,2026-Q3,Ceramic Dinner Set 6Pc,Online Storefront,170,1760,299200,1260,214200,1
SL-304,2026-Q3,Organic Spice Gift Box,Online Storefront,275,910,250250,705,193875,1
SL-305,2026-Q3,Cold-Pressed Mustard Oil 1L,Marketplace,860,380,326800,355,305300,1
SL-306,2026-Q3,Woven Bamboo Storage Basket,Marketplace,790,490,387100,460,363400,1`,
  },
  {
    id: 'b2b-invoice-ageing-ledger',
    name: 'Local B2B Invoice & Collection Ageing Ledger',
    domainTag: 'Receivables · Collections',
    atlasReference: 'Ageing & Collection Triage',
    description:
      'Invoice-grain local B2B distributor ledger separating applied receipts, unadjusted advance receipts, and delivery-claim holds from clear collectible overdue dues.',
    csvText: `invoice_id,issue_date,customer_account,branch_city,age_bucket,days_overdue,gross_inr,applied_inr,unapplied_inr,disputed_inr,pod_confirmed
INV-2401,2026-08-04,Shree Ganesh Kirana Mart,Pune,90+ DPD,98,385000,95000,0,42000,1
INV-2402,2026-08-11,Narmada Hardware Depot,Indore,90+ DPD,91,310000,60000,75000,0,1
INV-2403,2026-08-22,Deccan Paper & Pack,Bengaluru,61–90 DPD,79,420000,110000,0,115000,0
INV-2404,2026-09-03,Kaveri Dairy Distributors,Bengaluru,61–90 DPD,68,265000,45000,65000,0,1
INV-2405,2026-09-12,Aravalli Garment House,Jaipur,61–90 DPD,62,340000,80000,0,0,1
INV-2406,2026-09-21,Suryavanshi Bakers Supply,Jaipur,31–60 DPD,53,225000,55000,0,48000,0
INV-2407,2026-09-29,Vindhya Electricals,Indore,31–60 DPD,45,295000,75000,50000,0,1
INV-2408,2026-10-06,Konkan Spice Traders,Pune,31–60 DPD,38,190000,40000,0,0,1
INV-2409,2026-10-14,Sabarmati Steel Hardware,Surat,31–60 DPD,32,360000,90000,0,85000,0
INV-2410,2026-10-22,Mahanadi Textile Traders,Surat,01–30 DPD,24,245000,65000,40000,0,1
INV-2411,2026-10-28,Malwa Stationery Hub,Indore,01–30 DPD,18,165000,25000,0,22000,0
INV-2412,2026-11-02,Cauvery Home Goods,Bengaluru,01–30 DPD,13,210000,50000,0,0,1
INV-2413,2026-11-06,Godavari Agro Depot,Pune,01–30 DPD,9,175000,35000,30000,0,1
INV-2414,2026-11-11,Yamuna Cold Storage,Jaipur,00 Current,0,280000,120000,0,0,1
INV-2415,2026-11-14,Tungabhadra Food Mart,Surat,00 Current,0,195000,85000,0,0,1`,
  },
  {
    id: 'branch-cashflow-expense-ledger',
    name: 'Multi-Branch Daily Expense & Cashflow Ledger',
    domainTag: 'Cashflow · Branch Ops',
    atlasReference: 'Branch Cash & Reserve Monitor',
    description:
      'Daily operating cashflow ledger across 3 local branches tracking counter receipts, supplier restocks, rent, payroll, and GST challans against earmarked deposits and minimum cash buffer.',
    csvText: `txn_ref,cash_date,branch_name,flow_category,inflow_inr,outflow_inr,net_cash_flow_inr,closing_cash_inr,reserved_inr,min_buffer_inr
CF-101,2026-11-02,Main Bazaar Store,Counter & UPI Sales,285000,0,285000,1535000,250000,500000
CF-102,2026-11-02,City Warehouse,Supplier Restock,0,340000,-340000,1195000,250000,500000
CF-103,2026-11-03,Online Fulfillment,Marketplace Settlement,320000,0,320000,1515000,250000,500000
CF-104,2026-11-03,Main Bazaar Store,Packaging & Freight,0,115000,-115000,1400000,250000,500000
CF-105,2026-11-04,Main Bazaar Store,B2B Receipt,210000,0,210000,1610000,250000,500000
CF-106,2026-11-04,City Warehouse,Supplier Restock,0,410000,-410000,1200000,250000,500000
CF-107,2026-11-05,Main Bazaar Store,Staff Payroll,0,485000,-485000,715000,250000,500000
CF-108,2026-11-05,City Warehouse,Shop Rent & Utilities,0,195000,-195000,520000,250000,500000
CF-109,2026-11-06,Online Fulfillment,GST & Tax Challan,0,245000,-245000,275000,250000,500000
CF-110,2026-11-06,Main Bazaar Store,Counter & UPI Sales,365000,0,365000,640000,250000,500000
CF-111,2026-11-07,Online Fulfillment,Marketplace Settlement,390000,0,390000,1030000,250000,500000
CF-112,2026-11-07,City Warehouse,Packaging & Freight,0,98000,-98000,932000,250000,500000
CF-113,2026-11-08,Main Bazaar Store,Counter & UPI Sales,410000,0,410000,1342000,250000,500000
CF-114,2026-11-08,City Warehouse,Supplier Restock,0,295000,-295000,1047000,250000,500000
CF-115,2026-11-09,Main Bazaar Store,B2B Receipt,260000,0,260000,1307000,250000,500000
CF-116,2026-11-09,Online Fulfillment,Packaging & Freight,0,112000,-112000,1195000,250000,500000
CF-117,2026-11-10,Online Fulfillment,Marketplace Settlement,345000,0,345000,1540000,250000,500000
CF-118,2026-11-10,City Warehouse,Supplier Restock,0,210000,-210000,1330000,250000,500000`,
  },
];
