import { Fragment, useEffect, useMemo, useState } from 'react';
import { fetchSpendingData } from './sheets';
import { MONTHS, fyMonthsElapsed, fyWeeksElapsed, fyDaysElapsed, fyTotalDays, OVERALL_ANNUAL_TARGET, GROCERY_TOTAL_NAME, GROCERY_TOTAL_COMPONENTS } from './config';
import './App.css';

const money = (n) =>
  n.toLocaleString('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });

const moneyExact = (n) =>
  n.toLocaleString('en-AU', { style: 'currency', currency: 'AUD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

const CAL_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fyStartYearFor(date) {
  const y = date.getFullYear();
  return date.getMonth() >= 6 ? y : y - 1;
}

// Converts an FY month index (0 = Jul ... 11 = Jun) to the last calendar
// day of that month, e.g. "31 Aug" — used for monthly/lump-sum/quarterly
// cadences, where the expected-to-date figure represents a whole month.
function lastDayOfFyMonthLabel(fyIndex, date = new Date()) {
  const fyStartYear = fyStartYearFor(date);
  const calYear = fyIndex <= 5 ? fyStartYear : fyStartYear + 1;
  const calMonth = (fyIndex + 6) % 12;
  const lastDate = new Date(calYear, calMonth + 1, 0).getDate();
  return `${lastDate} ${CAL_MONTHS[calMonth]}`;
}

// The exact calendar date a given number of elapsed weeks reaches from the
// start of the financial year — used for "Weekly" cadence categories.
function weeklyAsOfLabel(weeksElapsed, date = new Date()) {
  const fyStartYear = fyStartYearFor(date);
  const fyStart = new Date(fyStartYear, 6, 1);
  const target = new Date(fyStart.getTime() + (weeksElapsed * 7 - 1) * 86400000);
  return `${target.getDate()} ${CAL_MONTHS[target.getMonth()]}`;
}

export default function App() {
  const [categories, setCategories] = useState(null);
  const [income, setIncome] = useState(null);
  const [taxPayments, setTaxPayments] = useState(null);
  const [dividendIncome, setDividendIncome] = useState(null);
  const [extraLoanRepayments, setExtraLoanRepayments] = useState(null);
    const [taxRefund, setTaxRefund] = useState(null);
    const [extraCosts, setExtraCosts] = useState(null);
  const [transactionsByCategory, setTransactionsByCategory] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchSpendingData()
      .then(({ categories, income, taxPayments, dividendIncome, extraLoanRepayments, taxRefund, extraCosts, transactionsByCategory }) => {
        setCategories(categories);
        setIncome(income);
        setTaxPayments(taxPayments);
        setDividendIncome(dividendIncome);
        setExtraLoanRepayments(extraLoanRepayments);
                setTaxRefund(taxRefund);
                setExtraCosts(extraCosts);
        setTransactionsByCategory(transactionsByCategory || {});
      })
      .catch((e) => setError(e.message));
  }, []);

  const monthsElapsed = fyMonthsElapsed();
  const weeksElapsed = fyWeeksElapsed();
  const dayFraction = fyDaysElapsed() / fyTotalDays();

  const rows = useMemo(() => {
    if (!categories) return [];
    return categories.map((c) => {
      const ytd = sum(c.monthly);
      let ytdTarget = null;
      let expectedAsOf = null;
      if (c.target != null) {
        if (c.targetMonths && c.targetMonths.length > 0) {
          const instalment = c.target / c.targetMonths.length;
          const currentMonthIndex = monthsElapsed - 1;
          const elapsedMonths = c.targetMonths.filter((m) => currentMonthIndex >= m);
          ytdTarget = elapsedMonths.length * instalment;
          expectedAsOf = elapsedMonths.length > 0
            ? lastDayOfFyMonthLabel(elapsedMonths[elapsedMonths.length - 1])
            : null;
        } else if (c.weeklyCadence) {
          ytdTarget = (c.target / 52) * weeksElapsed;
          expectedAsOf = weeklyAsOfLabel(weeksElapsed);
        } else {
          ytdTarget = (c.target / 12) * monthsElapsed;
          expectedAsOf = lastDayOfFyMonthLabel(monthsElapsed - 1);
        }
      }
      const status = ytdTarget == null ? 'neutral' : ytd > ytdTarget ? 'over' : 'under';
      // Yearly Expected / Yearly Tracking are full-year forecasts, distinct
      // from the cadence-specific "Expected to date" line above. They use a
      // smooth day-based pro-rata (days elapsed / days in FY) rather than
      // whole months or weeks, so the forecast doesn't jump sharply the
      // instant a new month or week begins with barely any of it elapsed.
      const yearlyExpected = c.target != null ? c.target : dayFraction > 0 ? ytd / dayFraction : 0;

      let yearlyTracking = null;
      let trackingVariance = null;
      if (c.target != null) {
        if (c.targetMonths && c.targetMonths.length > 0) {
          // Lump-sum or instalment category (e.g. a one-off annual payment,
          // or quarterly rates): each due instalment's ACTUAL cost is known
          // once it's paid — there's nothing more coming for that
          // instalment. Instalments not yet due are estimated at their
          // even share of the target. For a single annual payment, once
          // it's paid this collapses to exactly the actual amount.
          const instalmentCount = c.targetMonths.length;
          const instalmentAmount = c.target / instalmentCount;
          const currentMonthIndex = monthsElapsed - 1;
          const elapsedCount = c.targetMonths.filter((m) => currentMonthIndex >= m).length;
          const remainingCount = instalmentCount - elapsedCount;
          yearlyTracking = ytd + remainingCount * instalmentAmount;
        } else if (c.fixed) {
          // A fixed cost recurs at a known, unchanging rate throughout the
          // year (mortgage, regular transfers, etc) — Yearly Tracking
          // stays equal to Anticipated Costs unless the actual pace is
          // genuinely running ahead of it (e.g. extra payments), in which
          // case the higher, pace-based figure is shown instead.
          const paceExtrapolated = dayFraction > 0 ? ytd / dayFraction : 0;
          yearlyTracking = Math.max(c.target, paceExtrapolated);
        } else {
          yearlyTracking = dayFraction > 0 ? ytd / dayFraction : c.target;
        }
        trackingVariance = yearlyTracking - c.target;
      }

      return { ...c, ytd, ytdTarget, status, yearlyExpected, yearlyTracking, trackingVariance, expectedAsOf };
    });
  }, [categories, monthsElapsed, weeksElapsed, dayFraction]);

  const aggregatable = useMemo(() => rows.filter((r) => r.name !== GROCERY_TOTAL_NAME), [rows]);

  const totalYtd = useMemo(() => aggregatable.reduce((s, r) => s + r.ytd, 0), [aggregatable]);
  // Monthly average excludes the current, still-in-progress month — including
  // it would understate the true monthly rate early in a month (e.g. 2 days
  // into August would otherwise get treated as a "full" month of spend).
  const completedMonths = Math.max(monthsElapsed - 1, 0);
  const monthlyAvg = useMemo(() => {
    if (completedMonths === 0) return totalYtd; // first month: no completed month to average yet
    const completedExpenditure = aggregatable.reduce(
      (s, r) => s + r.monthly.slice(0, completedMonths).reduce((a, b) => a + b, 0),
      0
    );
    return completedExpenditure / completedMonths;
  }, [aggregatable, completedMonths, totalYtd]);
  const runRate = useMemo(
    () => aggregatable.reduce((s, r) => s + (r.target != null ? r.yearlyTracking : r.yearlyExpected), 0),
    [aggregatable]
  );
  const incomeYtd = useMemo(() => (income ? sum(income) : 0), [income]);
  const taxPaymentsYtd = useMemo(() => (taxPayments ? sum(taxPayments) : 0), [taxPayments]);
  const dividendIncomeYtd = useMemo(() => (dividendIncome ? sum(dividendIncome) : 0), [dividendIncome]);
    const extraLoanRepaymentsYtd = useMemo(
    () => (extraLoanRepayments ? sum(extraLoanRepayments) : 0),
    [extraLoanRepayments]
  );
  const targetVariance = runRate - OVERALL_ANNUAL_TARGET;
  const isOverTarget = targetVariance > 0;
    const taxRefundYtd = useMemo(() => (taxRefund ? sum(taxRefund) : 0), [taxRefund]);
    const extraCostsYtd = useMemo(() => (extraCosts ? sum(extraCosts) : 0), [extraCosts]);

  const monthlyTotals = useMemo(() => {
    return MONTHS.map((label, i) => {
      const expenditure = aggregatable.reduce((s, r) => s + (r.monthly[i] || 0), 0);
      const incomeVal = income ? income[i] || 0 : 0;
      return { month: label, income: incomeVal, expenditure, net: incomeVal - expenditure };
    });
  }, [aggregatable, income]);

  const [sortMode, setSortMode] = useState('sheet');
  const [filterMode, setFilterMode] = useState('all');
  const [groceriesExpanded, setGroceriesExpanded] = useState(false);
  // Which untargeted categories currently have their transaction list open.
  const [expandedCategories, setExpandedCategories] = useState({});

  const toggleCategory = (name) =>
    setExpandedCategories((prev) => ({ ...prev, [name]: !prev[name] }));

  const targeted = rows.filter((r) => r.target != null);
  const untargeted = rows.filter((r) => r.target == null).sort((a, b) => b.ytd - a.ytd);
  const untargetedTotal = untargeted.reduce((s, r) => s + r.ytd, 0);
  const untargetedScaleMax = 2500;
  const targetedMax = targeted.length ? Math.max(...targeted.map((r) => Math.max(r.ytd, r.ytdTarget))) : 0;

  // The individual grocery lines are folded under "Groceries (Total)" and
  // only shown when expanded, so the main list isn't dominated by 6-7
  // grocery rows. They're excluded from sort/filter — those apply to the
  // main visible list only.
  const groceryComponentRows = targeted.filter((r) => GROCERY_TOTAL_COMPONENTS.includes(r.name));
  let targetedMain = targeted.filter((r) => !GROCERY_TOTAL_COMPONENTS.includes(r.name));

  if (filterMode === 'over') targetedMain = targetedMain.filter((r) => r.status === 'over');
  if (filterMode === 'under') targetedMain = targetedMain.filter((r) => r.status === 'under');

  if (sortMode === 'amount') {
    targetedMain = [...targetedMain].sort((a, b) => b.ytd - a.ytd);
  } else if (sortMode === 'status') {
    const rank = (s) => (s === 'over' ? 0 : s === 'under' ? 1 : 2);
    targetedMain = [...targetedMain].sort((a, b) => rank(a.status) - rank(b.status));
  }
  // sortMode === 'sheet' — no re-sort, keeps the order already in `rows`.

  if (error) {
    return (
      <div className="ledger-page">
        <div className="ledger-error">
          <h1>Couldn't load the ledger</h1>
          <p>{error}</p>
          <p className="ledger-error__hint">
            Check that <code>VITE_GOOGLE_SHEETS_API_KEY</code> is set and that the sheet is shared so the API key
            can read it.
          </p>
        </div>
      </div>
    );
  }

  if (!categories) {
    return (
      <div className="ledger-page">
        <div className="ledger-loading">Opening the ledger…</div>
      </div>
    );
  }

  return (
    <div className="ledger-page">
      <header className="ledger-masthead">
        <div className="ledger-masthead__title">
          <span className="ledger-eyebrow">Household Ledger</span>
          <h1>FY2026/27 Spending</h1>
        </div>
        <div className="ledger-stamp">
          <div className="ledger-stamp__item ledger-stamp__item--highlight">
            <span className="ledger-stamp__label">Income to date</span>
            <span className="ledger-stamp__value">{money(incomeYtd)}</span>
          </div>
          <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Spent to date</span>
            <span className="ledger-stamp__value">{money(totalYtd)}</span>
          </div>
          <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Monthly average</span>
            <span className="ledger-stamp__value">{money(monthlyAvg)}</span>
          </div>
          <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Projected annual</span>
            <span className="ledger-stamp__value">{money(runRate)}</span>
          </div>
          <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Yearly target spend</span>
            <span className="ledger-stamp__value">{money(OVERALL_ANNUAL_TARGET)}</span>
          </div>
          <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Vs. target</span>
            <span className={`ledger-stamp__value ${isOverTarget ? 'ledger-stamp__value--over' : 'ledger-stamp__value--under'}`}>
              {money(Math.abs(targetVariance))} {isOverTarget ? 'over' : 'under'}
            </span>
          </div>
        </div>
        <p className="ledger-caption">
          {monthsElapsed} of 12 months into the financial year · figures update as you fill in the sheet
        </p>
      </header>

      <section className="ledger-body">
        <div className="ledger-list">
          <div className="ledger-list__title">Monthly overview</div>
          <div className="ledger-month-grid">
            {monthlyTotals.map((m) => (
              <div key={m.month} className="ledger-month-card">
                <div className="ledger-month-card__title">{m.month}</div>
                <div className="ledger-month-card__line">
                  <span>Income</span>
                  <strong>{money(m.income)}</strong>
                </div>
                <div className="ledger-month-card__line">
                  <span>Expenditure</span>
                  <strong>{money(m.expenditure)}</strong>
                </div>
                <div className={`ledger-month-card__net ${m.net >= 0 ? 'ledger-month-card__net--under' : 'ledger-month-card__net--over'}`}>
                  {m.net >= 0 ? '+' : '−'}{money(Math.abs(m.net))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="ledger-list ledger-list--spaced">
          <div className="ledger-list__title-row">
            <div className="ledger-list__title">Categories with a target</div>
            <div className="ledger-list__controls">
              <div className="ledger-toggle-group">
                <button className={sortMode === 'sheet' ? 'is-active' : ''} onClick={() => setSortMode('sheet')}>Sheet order</button>
                <button className={sortMode === 'amount' ? 'is-active' : ''} onClick={() => setSortMode('amount')}>Amount</button>
                <button className={sortMode === 'status' ? 'is-active' : ''} onClick={() => setSortMode('status')}>Status</button>
              </div>
              <div className="ledger-toggle-group">
                <button className={filterMode === 'all' ? 'is-active' : ''} onClick={() => setFilterMode('all')}>All</button>
                <button className={filterMode === 'over' ? 'is-active' : ''} onClick={() => setFilterMode('over')}>Over</button>
                <button className={filterMode === 'under' ? 'is-active' : ''} onClick={() => setFilterMode('under')}>Under</button>
              </div>
            </div>
          </div>
          <div className="ledger-list__head">
            <span>Category</span>
            <span></span>
            <span className="ledger-list__head-num">Year to date</span>
            <span className="ledger-list__head-num">Anticipated Costs</span>
            <span className="ledger-list__head-num">Yearly Tracking</span>
            <span className="ledger-list__head-num">Vs. Anticipated</span>
          </div>
          {targeted.length === 0 && (
            <p className="ledger-list__empty">No categories have an Annual Target set in column N yet.</p>
          )}
          {targeted.length > 0 && targetedMain.length === 0 && (
            <p className="ledger-list__empty">No categories match this filter.</p>
          )}
          {targetedMain.map((r) => (
            <Fragment key={r.name}>
              {renderRow(r, targetedMax, true, true, r.name === GROCERY_TOTAL_NAME)}
              {r.name === GROCERY_TOTAL_NAME && groceriesExpanded &&
                groceryComponentRows.map((g) => renderRow(g, targetedMax, true, true, false, true))}
            </Fragment>
          ))}
        </div>

        <div className="ledger-list ledger-list--spaced ledger-list--simple">
          <div className="ledger-list__title">All other categories</div>
          <div className="ledger-list__head">
            <span>Category</span>
            <span className="ledger-list__head-axis">
              <span>$0</span>
              <span>{money(untargetedScaleMax)}</span>
            </span>
            <span className="ledger-list__head-num">Year to date</span>
          </div>
          {untargeted.map((r) => {
            const txns = transactionsByCategory[r.name] || [];
            const isOpen = !!expandedCategories[r.name];
            return (
              <Fragment key={r.name}>
                {renderRow(r, untargetedScaleMax, false, false, false, false, txns.length > 0)}
                {isOpen && txns.length > 0 && (
                  <div className="ledger-txns">
                    {txns.map((t, i) => (
                      <div key={`${r.name}-${i}`} className="ledger-txn">
                        <span className="ledger-txn__date">{t.date}</span>
                        <span className="ledger-txn__desc" title={t.description}>{t.description}</span>
                        <span className="ledger-txn__amount">{moneyExact(t.amount)}</span>
                      </div>
                    ))}
                    <div className="ledger-txn ledger-txn--total">
                      <span className="ledger-txn__date"></span>
                      <span className="ledger-txn__desc">{txns.length} transaction{txns.length === 1 ? '' : 's'}</span>
                      <span className="ledger-txn__amount">{moneyExact(txns.reduce((s, t) => s + t.amount, 0))}</span>
                    </div>
                  </div>
                )}
              </Fragment>
            );
                    })}
          <div className="ledger-row ledger-row--simple ledger-row--total">
            <span className="ledger-row__name">Total — all other categories</span>
            <span></span>
            <span className="ledger-row__amount">{money(untargetedTotal)}</span>
          </div>
        </div>

        <div className="ledger-legend">
          <span className="ledger-legend__item"><i className="ledger-legend__swatch ledger-legend__swatch--over" /> over target to date</span>
          <span className="ledger-legend__item"><i className="ledger-legend__swatch ledger-legend__swatch--under" /> under target to date</span>
          <span className="ledger-legend__item"><i className="ledger-legend__swatch ledger-legend__swatch--neutral" /> no target set — bar shows relative size vs. your biggest untargeted category</span>
          <span className="ledger-legend__item">Anticipated Costs = your Annual Target from column N · Yearly Tracking = forecast full-year spend</span>
        </div>

        <div className="ledger-footer-stats">
          <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Tax payments to date</span>
            <span className="ledger-stamp__value">{money(taxPaymentsYtd)}</span>
          </div>
                    <div className="ledger-stamp__item ledger-stamp__item--highlight">
            <span className="ledger-stamp__label">Tax refund</span>
            <span className="ledger-stamp__value">{money(taxRefundYtd)}</span>
          </div>
          <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Extra loan repayments to date</span>
            <span className="ledger-stamp__value">{money(extraLoanRepaymentsYtd)}</span>
          </div>
          <div className="ledger-stamp__item ledger-stamp__item--highlight">
            <span className="ledger-stamp__label">Dividend income to date</span>
            <span className="ledger-stamp__value">{money(dividendIncomeYtd)}</span>
          </div>
                    <div className="ledger-stamp__item">
            <span className="ledger-stamp__label">Extra costs to date</span>
            <span className="ledger-stamp__value">{money(extraCostsYtd)}</span>
          </div>
        </div>
        <p className="ledger-caption">Tracked separately — discretionary or one-off, and excluded from Spent to date, Projected Annual, and Vs. target above.</p>
      </section>
    </div>
  );

  function renderRow(r, trackBasis, showExpected = true, showTracking = false, isGroceryToggle = false, isSubRow = false, hasTxns = false) {
    const barPct = trackBasis ? Math.min((r.ytd / trackBasis) * 100, 100) : 0;
    const targetPct = r.ytdTarget != null && trackBasis ? Math.min((r.ytdTarget / trackBasis) * 100, 100) : null;
    const varianceOver = showTracking && r.trackingVariance != null && r.trackingVariance > 0;
    const varianceSign = showTracking && r.trackingVariance != null ? (r.trackingVariance > 0 ? '+' : r.trackingVariance < 0 ? '−' : '') : '';
    const variancePct =
      showTracking && r.trackingVariance != null && r.target
        ? Math.round((Math.abs(r.trackingVariance) / r.target) * 100)
        : null;
    const isOpen = !!expandedCategories[r.name];
    return (
      <div
        key={r.name}
        className={`ledger-row ledger-row--${r.status} ${showTracking ? '' : 'ledger-row--simple'} ${isSubRow ? 'ledger-row--sub' : ''}`}
      >
        <span className="ledger-row__name">
          {isGroceryToggle && (
            <button
              type="button"
              className="ledger-row__toggle"
              onClick={() => setGroceriesExpanded((v) => !v)}
              aria-label={groceriesExpanded ? 'Hide grocery breakdown' : 'Show grocery breakdown'}
            >
              {groceriesExpanded ? '▾' : '▸'}
            </button>
          )}
          {hasTxns && (
            <button
              type="button"
              className="ledger-row__toggle"
              onClick={() => toggleCategory(r.name)}
              aria-label={isOpen ? `Hide ${r.name} transactions` : `Show ${r.name} transactions`}
            >
              {isOpen ? '▾' : '▸'}
            </button>
          )}
          {r.name}
        </span>
        <span className="ledger-row__bartrack">
          <span className="ledger-row__bar" style={{ width: `${barPct}%` }} />
          {targetPct != null && (
            <span className="ledger-row__target" style={{ left: `${targetPct}%` }}>
              <span className="ledger-row__target-tip">
                Expected to date ({r.expectedAsOf ?? 'not yet due'}): {money(r.ytdTarget)}
              </span>
            </span>
          )}
        </span>
        <span className="ledger-row__amount">{money(r.ytd)}</span>
        {showExpected && <span className="ledger-row__amount ledger-row__amount--muted">{money(r.yearlyExpected)}</span>}
        {showTracking && <span className="ledger-row__amount">{money(r.yearlyTracking)}</span>}
        {showTracking && (
          <span className={`ledger-row__amount ${varianceOver ? 'ledger-row__amount--over' : 'ledger-row__amount--under'}`}>
            {varianceSign}
            {money(Math.abs(r.trackingVariance))}
            {variancePct !== null && <span className="ledger-row__amount-pct"> ({variancePct}%)</span>}
          </span>
        )}
      </div>
    );
  }
}

function sum(arr) {
  return arr.reduce((a, b) => a + b, 0);
}
