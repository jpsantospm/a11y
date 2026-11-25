import './checkout.css';
// Seeded defect D2: .hint text is #aaa on white (contrast about 2.3:1).
// Seeded defect D3: "Pay now" is a div with an onClick, not a button.
export default function Checkout() {
  return (
    <main>
      <h1>Checkout</h1>
      <p className="hint">Delivery takes 3 to 5 days.</p>
      <div className="pay" onClick={() => window.alert('paid')}>Pay now</div>
    </main>
  );
}
