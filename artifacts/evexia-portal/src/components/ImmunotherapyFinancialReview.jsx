// Display-only: all amounts, dates and restrictions come from the eligibility
// preview. Do not derive eligibility or interpret the server's reason text here.
export default function ImmunotherapyFinancialReview({ review, ineligible }) {
  const groups = review.effectiveGroups || [];
  const approvalNote = review.refreshQuote
    ? 'Confirming saves this refreshed quote for Admin review.'
    : review.savingExisting
      ? 'Saving changes does not approve this order.'
      : 'Placement awaits explicit Admin approval.';

  if (review.saveReview) {
    const saveReview = review.saveReview;
    const hasRates = saveReview.basis === 'allergen_rates';
    const hasSuborderQuantities = saveReview.basis === 'suborder_mrp_v1';
    return <div className="financial-review financial-review--save">
      <section className="financial-review__save-groups" aria-label="Values retained by this save">
        {saveReview.groups.map((group, index) => (
          <article className="financial-review__save-group" key={index}>
            <header className="financial-review__save-group-head">
              <h3>{group.label || (hasSuborderQuantities ? `SUB ${index + 1}` : `Saved group ${index + 1}`)}</h3>
              {!hasRates && <SaveValue label="MRP" value={group.mrp} money />}
            </header>
            <div className="financial-review__save-items">
              {group.items.map((item, child) => (
                <div className="financial-review__save-item" key={child}>
                  <strong className="financial-review__save-name">{safeAllergenName(item.name)}</strong>
                  <dl>
                    {hasRates && <SaveValue label="Allergen rate" value={item.rate} money />}
                    {hasSuborderQuantities && <>
                      <SaveValue label="Extract" value={item.extract} quantity />
                      <SaveValue label="Dilution" value={item.dilution} quantity />
                    </>}
                  </dl>
                </div>
              ))}
            </div>
          </article>
        ))}
      </section>

      {saveReview.historicalQuantities && (
        <p className="financial-review__historical-note" role="note">
          Historical Extract and Dilution quantities are unchanged; this save does not resubmit them.
        </p>
      )}

      {review.stockAdvice.length > 0 && (
        <section className="financial-review__stock-warning" role="note" aria-label="Advisory stock advice">
          <strong>Advisory stock advice</strong>
          <ul>{review.stockAdvice.map((message, index) => <li key={index}>{safeReviewText(message)}</li>)}</ul>
          <p>These warnings do not change save eligibility.</p>
        </section>
      )}

      <p className="financial-review__footnote" role="note">
        Saving does not approve the order or consume stock. Stock is consumed only on explicit approval.
      </p>
    </div>;
  }

  if (review.mrOnly) {
    return <div className="financial-review">
      {(review.reasons.length > 0 || ineligible) && (
        <section className={`financial-review__notice${ineligible ? ' financial-review__notice--blocked' : ''}`} aria-label="Eligibility">
          <h3>{ineligible ? 'Unable to place this order' : 'Eligibility information'}</h3>
          {ineligible && <p>Confirmation is disabled. Return to the order to review these restrictions.</p>}
          {review.reasons.length > 0 && <ul>{review.reasons.map((message, index) => <li key={index}>{message}</li>)}</ul>}
        </section>
      )}

      {review.stockAdvice.length > 0 && (
        <p className="financial-review__stock-warning" role="note" aria-label="Stock warning">
          Some items are not in stock. Delivery may take some time.
        </p>
      )}

      <p className="financial-review__footnote" role="note">
        {approvalNote} Saving does not consume stock; stock is consumed only on explicit approval.
      </p>
    </div>;
  }

  return <div className="financial-review">
    {(review.reasons.length > 0 || ineligible) && (
      <section className={`financial-review__notice${ineligible ? ' financial-review__notice--blocked' : ''}`} aria-label="Eligibility">
        <h3>{ineligible ? 'Unable to confirm this quote' : 'Eligibility information'}</h3>
        {ineligible && <p>Confirmation is disabled. Return to the order to review these restrictions.</p>}
        {review.reasons.length > 0 && <ul>{review.reasons.map((message, index) => <li key={index}>{message}</li>)}</ul>}
      </section>
    )}

    <section className="financial-review__summary" aria-label="Order total summary">
      <div className="financial-review__summary-main">
        <span className="financial-review__summary-label">Total MRP</span>
        <strong className="financial-review__summary-amount">{review.orderAmount}</strong>
      </div>
      <div className="financial-review__summary-meta">
        {groups.length > 0 && (
          <span className="financial-review__pill">{groups.length} suborder{groups.length === 1 ? '' : 's'}</span>
        )}
        <span className="financial-review__pill financial-review__pill--muted">Stock consumed on approval</span>
      </div>
    </section>

    {groups.length > 0 && (
      <section className="financial-review__suborders" aria-label="Effective order values">
        {groups.map((g, index) => {
          const isManual = g.standardAmount == null;
          const isOverridden = !isManual && g.standardAmount !== g.amount;
          return (
            <div key={index} className="financial-review__subcard">
              <div className="financial-review__subcard-head">
                <div className="financial-review__subcard-title">
                  <span className="financial-review__subbadge">SUB {index + 1}</span>
                  {isManual && <span className="financial-review__tag financial-review__tag--warn">Manual MRP</span>}
                  {isOverridden && <span className="financial-review__tag">Std ₹{g.standardAmount}</span>}
                </div>
                <strong className="financial-review__subcard-amount">₹{g.amount}</strong>
              </div>
              <table className="financial-review__table">
                <thead>
                  <tr>
                    <th>Allergen</th>
                    <th className="is-num">Extract</th>
                    <th className="is-num">Dilution</th>
                  </tr>
                </thead>
                <tbody>
                  {g.items.map((item, child) => (
                    <tr key={child}>
                      <td>{safeAllergenName(item.name)}</td>
                      <td className="is-num">{quantityValue(item.extract)}</td>
                      <td className="is-num">{quantityValue(item.dilution)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </section>
    )}

    <div className="financial-review__groups">
      <section aria-label="Order and MR balance">
        <h3>Order & MR balance</h3>
        <dl>
          <Fact label="Effective order date" value={review.orderDate} name="order-date" />
          <Fact label="MR unpaid balance" value={review.outstanding} name="unpaid-balance" />
          <Fact label="MR Payment Limit" value={review.paymentLimit} name="payment-limit" />
        </dl>
      </section>
      <section aria-label="Doctor and days limit">
        <h3>Doctor & days limit</h3>
        <dl>
          <Fact label="Doctor pending payment" value={review.doctorPending} name="doctor-pending" />
          <Fact label="Doctor days limit" value={review.doctorDaysLimit} name="days-limit" />
        </dl>
      </section>
    </div>

    {review.stockAdvice.length > 0 && (
      <p className="financial-review__stock-warning" role="note" aria-label="Stock warning">
        {review.immunotherapySave
          ? `Advisory stock advice: ${review.stockAdvice.map(safeReviewText).join(' ')}`
          : 'Some items are not in stock. Delivery may take some time.'}
      </p>
    )}

    <p className="financial-review__footnote" role="note">
      {approvalNote} Saving does not consume stock; stock is consumed only on explicit approval.
    </p>
  </div>;
}

function safeAllergenName(name) {
  return typeof name === 'string' && name.trim()
    && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(name.trim())
    ? name : 'Saved allergen';
}

function safeReviewText(value) {
  return String(value).replace(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    'Saved allergen',
  );
}

function quantityValue(value) {
  return value === '' ? 'Blank — not recorded' : value == null ? 'Not recorded' : `${value} ml`;
}

function SaveValue({ label, value, money = false, quantity = false }) {
  const display = value === ''
    ? 'Blank — not recorded'
    : value == null
      ? 'Not recorded'
      : `${money ? '₹' : ''}${value}${quantity ? ' ml' : ''}`;
  return <div>
    <dt>{label}</dt>
    <dd>{display}</dd>
  </div>;
}

function Fact({ label, value, name }) {
  return <div className="financial-review__fact">
    <dt>{label}</dt>
    <dd data-testid={`financial-${name}`}>{value}</dd>
  </div>;
}
