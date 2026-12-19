// Display-only: all amounts, dates and restrictions come from the eligibility
// preview. Do not derive eligibility or interpret the server's reason text here.
export default function ImmunotherapyFinancialReview({ review, ineligible }) {
  const groups = review.effectiveGroups || [];
  const approvalNote = review.refreshQuote
    ? 'Confirming saves this refreshed quote for Admin review.'
    : review.savingExisting
      ? 'Saving changes does not approve this order.'
      : 'Placement awaits explicit Admin approval.';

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
        {approvalNote} Stock is consumed only on approval.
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
                      <td>{item.name}</td>
                      <td className="is-num">{item.extract} ml</td>
                      <td className="is-num">{item.dilution} ml</td>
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
        Some items are not in stock. Delivery may take some time.
      </p>
    )}

    <p className="financial-review__footnote" role="note">
      {approvalNote} Stock is consumed only on approval.
    </p>
  </div>;
}

function Fact({ label, value, name }) {
  return <div className="financial-review__fact">
    <dt>{label}</dt>
    <dd data-testid={`financial-${name}`}>{value}</dd>
  </div>;
}
