// Display-only: all amounts, dates and restrictions come from the eligibility
// preview. Do not derive eligibility or interpret the server's reason text here.
export default function ImmunotherapyFinancialReview({ review, ineligible }) {
  return <div className="financial-review">
    <section aria-label="Effective order values"><h3>Order values to save</h3>
      <p className="financial-review__notice" role="note">{review.saveWarning}</p>
      <p>Total MRP: {review.orderAmount}. These quantities will be consumed only on approval.</p>
      {review.effectiveGroups?.map((g, index) => <div key={index}>
        <strong>SUB {index + 1}: ₹{g.amount}</strong>
        <p>{g.standardAmount == null ? 'Manual MRP; no matching standard.' : `Standard MRP: ₹${g.standardAmount}. Effective MRP: ₹${g.amount}.`}</p>
        <ul>{g.items.map((i, child) => <li key={child}>{i.name}: Extract {i.extract} ml; Dilution {i.dilution} ml.</li>)}</ul>
      </div>)}
    </section>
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
          <Fact label="Doctor pending payment amount" value={review.doctorPending} name="doctor-pending" />
          <Fact label="Configured MR Doctor Days Limit" value={review.doctorDaysLimit} name="days-limit" />
        </dl>
      </section>
    </div>
    {(review.reasons.length > 0 || ineligible) && <section className={`financial-review__notice${ineligible ? ' financial-review__notice--blocked' : ''}`} aria-label="Eligibility">
      <h3>{ineligible ? 'Unable to confirm this quote' : 'Eligibility information'}</h3>
      {ineligible && <p>Confirmation is disabled. Return to the order to review these restrictions.</p>}
      {review.reasons.length > 0 && <ul>{review.reasons.map((message, index) => <li key={index}>{message}</li>)}</ul>}
    </section>}
    {review.stockAdvice.length > 0 && <p className="financial-review__stock-warning" role="note" aria-label="Stock warning">
      Some items are not in stock. Delivery may take some time.
    </p>}
    <section className="financial-review__approval" aria-label="Approval and payment evidence">
      <h3>Approval & payment evidence</h3>
      <p>{review.refreshQuote
        ? 'Confirming saves this refreshed quote for explicit Admin review.'
        : review.savingExisting ? 'Saving changes does not approve this order.'
          : 'Placement awaits explicit Admin approval.'} Stock is consumed only on approval.</p>
    </section>
  </div>;
}

function Fact({ label, value, name }) {
  return <div className="financial-review__fact">
    <dt>{label}</dt>
    <dd data-testid={`financial-${name}`}>{value}</dd>
  </div>;
}
