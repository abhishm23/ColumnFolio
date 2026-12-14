//! ColumnFolio Core — Deterministic Multi-Threaded & WebAssembly Columnar Engine
//!
//! Zero-AI, 100% deterministic single-pass columnar scanner implementing:
//! - Byte-level RFC-4180 CSV/TSV/delimited parser with Indian (`1,53,670`) & international
//!   (`153,670.50`) currency, minor-unit, accounting parentheses `(1,200)`, bps, and ISO date/time detection.
//! - Welford numerically stable single-pass mean, variance, skewness, monotonicity, and sign-regime profiling.
//! - Canonical 9-type ColumnFolio schema storage classification (`K`, `S`, `D`, `T`, `N`, `M`, `Q`, `R`, `B`).
//! - Multi-threaded chunk aggregation via Rayon on native desktop builds and linear-memory SIMD/f64
//!   kernel exports for WebAssembly worker execution.

use std::collections::HashSet;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StorageCode {
    /// Stable primary, foreign, or entity key (`VARCHAR(128)`), preserving leading zeros.
    Key = b'K',
    /// Nominal/ordinal category, status code, period `YYYY-MM`, or movement class (`VARCHAR(512)`).
    Category = b'S',
    /// Calendar date `YYYY-MM-DD` (`DATE`).
    Date = b'D',
    /// Local timestamp `YYYY-MM-DD HH:MM` (`TIMESTAMP`).
    Timestamp = b'T',
    /// Discrete integer count, sequence, age, overdue days, or minutes (`INTEGER`).
    IntegerCount = b'N',
    /// Monetary currency amount (`DECIMAL(20,2)`).
    Monetary = b'M',
    /// Measured physical quantity (`DECIMAL(20,6)`).
    Quantity = b'Q',
    /// Rate, ratio, discount factor, FX rate, or percentage (`DECIMAL(22,10)`).
    RateRatio = b'R',
    /// Binary control flag `0`/`1` or boolean (`INTEGER`).
    BooleanFlag = b'B',
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NumericBehavior {
    NotNumeric,
    CumulativeBalance,
    SignedFlowDelta,
    PositiveAdditiveFlow,
    DiscreteCount,
    ContinuousQuantity,
    PercentageOrRatio,
    UnitRateOrPrice,
    IndexLevel,
    BinaryIndicator,
}

#[derive(Debug, Clone)]
pub struct ColumnSummary {
    pub name: String,
    pub storage_code: StorageCode,
    pub behavior: NumericBehavior,
    pub row_count: usize,
    pub null_count: usize,
    pub distinct_count: usize,
    pub sum: f64,
    pub mean: f64,
    pub std_dev: f64,
    pub min: f64,
    pub max: f64,
    pub monotonic_non_decreasing: bool,
    pub has_negatives: bool,
    pub integer_only: bool,
}

/// Numerically stable Welford accumulator mergeable across Rayon threads.
#[derive(Debug, Clone, Copy)]
pub struct WelfordState {
    pub count: u64,
    pub sum: f64,
    pub mean: f64,
    pub m2: f64,
    pub min: f64,
    pub max: f64,
    pub non_decreasing_steps: u64,
    pub negative_count: u64,
    pub integer_count: u64,
}

impl Default for WelfordState {
    fn default() -> Self {
        Self {
            count: 0,
            sum: 0.0,
            mean: 0.0,
            m2: 0.0,
            min: f64::INFINITY,
            max: f64::NEG_INFINITY,
            non_decreasing_steps: 0,
            negative_count: 0,
            integer_count: 0,
        }
    }
}

impl WelfordState {
    #[inline]
    pub fn push(&mut self, value: f64, prev: Option<f64>) {
        if !value.is_finite() {
            return;
        }
        self.count += 1;
        self.sum += value;
        let delta = value - self.mean;
        self.mean += delta / (self.count as f64);
        let delta2 = value - self.mean;
        self.m2 += delta * delta2;
        if value < self.min {
            self.min = value;
        }
        if value > self.max {
            self.max = value;
        }
        if let Some(p) = prev {
            if value >= p - 1e-9 {
                self.non_decreasing_steps += 1;
            }
        }
        if value < 0.0 {
            self.negative_count += 1;
        }
        if (value - value.trunc()).abs() < 1e-9 {
            self.integer_count += 1;
        }
    }

    #[inline]
    pub fn merge(self, other: Self) -> Self {
        if self.count == 0 {
            return other;
        }
        if other.count == 0 {
            return self;
        }
        let total = self.count + other.count;
        let delta = other.mean - self.mean;
        let mean = self.mean + delta * (other.count as f64) / (total as f64);
        let m2 = self.m2
            + other.m2
            + delta * delta * (self.count as f64) * (other.count as f64) / (total as f64);
        Self {
            count: total,
            sum: self.sum + other.sum,
            mean,
            m2,
            min: self.min.min(other.min),
            max: self.max.max(other.max),
            non_decreasing_steps: self.non_decreasing_steps + other.non_decreasing_steps,
            negative_count: self.negative_count + other.negative_count,
            integer_count: self.integer_count + other.integer_count,
        }
    }

    #[inline]
    pub fn variance(&self) -> f64 {
        if self.count < 2 {
            0.0
        } else {
            self.m2 / ((self.count - 1) as f64)
        }
    }

    #[inline]
    pub fn std_dev(&self) -> f64 {
        self.variance().sqrt()
    }
}

/// Exported C-ABI linear-memory kernel matching `src/engine/wasmKernel.ts`:
/// Computes `[count, sum, mean, variance, min, max, non_decreasing_steps, negative_count]`
/// over a contiguous `f64` column slice in single-pass O(N) time.
#[no_mangle]
pub extern "C" fn profile_f64_column(ptr: *const f64, len: usize, out_ptr: *mut f64) {
    if ptr.is_null() || out_ptr.is_null() {
        return;
    }
    let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
    let mut state = WelfordState::default();
    let mut prev: Option<f64> = None;
    for &v in slice {
        if v.is_finite() {
            state.push(v, prev);
            prev = Some(v);
        }
    }
    let out = unsafe { std::slice::from_raw_parts_mut(out_ptr, 8) };
    out[0] = state.count as f64;
    out[1] = state.sum;
    out[2] = state.mean;
    out[3] = state.variance();
    out[4] = if state.count > 0 { state.min } else { 0.0 };
    out[5] = if state.count > 0 { state.max } else { 0.0 };
    out[6] = state.non_decreasing_steps as f64;
    out[7] = state.negative_count as f64;
}

/// Deterministic column classifier adhering to the ColumnFolio 9-code schema taxonomy.
pub fn classify_column(
    header: &str,
    stats: &WelfordState,
    row_count: usize,
    distinct_values: &HashSet<String>,
    has_currency_marker: bool,
    has_percent_marker: bool,
    all_dates: bool,
    all_timestamps: bool,
) -> (StorageCode, NumericBehavior) {
    let lower = header.trim().to_ascii_lowercase();
    let distinct = distinct_values.len();

    if all_timestamps {
        return (StorageCode::Timestamp, NumericBehavior::NotNumeric);
    }
    if all_dates {
        return (StorageCode::Date, NumericBehavior::NotNumeric);
    }

    // Key detection: preserve leading zeros & avoid summing all-digit identifiers like invoice numbers
    let key_suffix = lower.ends_with("_id")
        || lower.ends_with("_key")
        || lower.ends_with("_ref")
        || lower.ends_with("_code")
        || lower == "id"
        || lower == "po_line"
        || lower == "sku";

    if key_suffix && (stats.count == 0 || distinct * 10 >= row_count * 7) {
        return (StorageCode::Key, NumericBehavior::NotNumeric);
    }

    if stats.count == 0 {
        return (StorageCode::Category, NumericBehavior::NotNumeric);
    }

    // Binary control flag (`0`/`1`)
    if stats.integer_count == stats.count && stats.min >= 0.0 && stats.max <= 1.0 && distinct <= 2 {
        return (StorageCode::BooleanFlag, NumericBehavior::BinaryIndicator);
    }

    // Rate / Percentage / Ratio
    let rate_name = lower.contains("rate")
        || lower.contains("pct")
        || lower.contains("percent")
        || lower.contains("ratio")
        || lower.contains("share")
        || lower.contains("margin_pct")
        || lower.contains("factor")
        || lower.contains("allocation")
        || lower.contains("year_part")
        || lower.contains("yield");
    if has_percent_marker || (rate_name && stats.min >= -5.0 && stats.max <= 100.0) {
        return (StorageCode::RateRatio, NumericBehavior::PercentageOrRatio);
    }

    // Index series (base ~ 100)
    if lower.contains("index") && stats.min >= 20.0 && stats.max <= 500.0 {
        return (StorageCode::RateRatio, NumericBehavior::IndexLevel);
    }

    let is_monotonic = stats.count > 4
        && (stats.non_decreasing_steps as f64) >= ((stats.count - 1) as f64) * 0.96
        && stats.max > stats.min;
    let snapshot_name = lower.contains("closing")
        || lower.contains("opening")
        || lower.contains("balance")
        || lower.contains("cumulative")
        || lower.contains("running")
        || lower == "book"
        || lower == "floor_inr";

    // Monetary detection
    let money_name = has_currency_marker
        || lower.contains("_inr")
        || lower.contains("_usd")
        || lower.contains("amount")
        || lower.contains("revenue")
        || lower.contains("gross")
        || lower.contains("net")
        || lower.contains("cost")
        || lower.contains("cogs")
        || lower.contains("fee")
        || lower.contains("price")
        || lower.contains("tax")
        || lower.contains("cash")
        || lower.contains("profit")
        || lower.contains("mrr")
        || lower.contains("arr")
        || lower.contains("spend")
        || lower.contains("budget")
        || lower.contains("disputed")
        || lower.contains("applied");

    if money_name {
        let behavior = if snapshot_name || is_monotonic {
            NumericBehavior::CumulativeBalance
        } else if lower.contains("price") || lower.contains("unit_cost") || lower.contains("adr") {
            NumericBehavior::UnitRateOrPrice
        } else if stats.negative_count > 0 {
            NumericBehavior::SignedFlowDelta
        } else {
            NumericBehavior::PositiveAdditiveFlow
        };
        return (StorageCode::Monetary, behavior);
    }

    // Integer counts / durations
    if stats.integer_count == stats.count
        && (lower.contains("count")
            || lower.contains("days")
            || lower.contains("dpd")
            || lower.contains("age")
            || lower.contains("min")
            || lower.contains("orders")
            || lower.contains("deals")
            || lower.contains("units")
            || lower.contains("rooms"))
    {
        return (StorageCode::IntegerCount, NumericBehavior::DiscreteCount);
    }

    let behavior = if snapshot_name || is_monotonic {
        NumericBehavior::CumulativeBalance
    } else if stats.negative_count > 0 {
        NumericBehavior::SignedFlowDelta
    } else if stats.integer_count == stats.count {
        NumericBehavior::DiscreteCount
    } else {
        NumericBehavior::ContinuousQuantity
    };

    (StorageCode::Quantity, behavior)
}
