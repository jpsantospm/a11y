// Seeded defect D1: the inputs have no label, no aria-label and no placeholder
// (axe's `label` rule only fires when nothing at all names the input).
// The words next to them are plain text, not associated with the inputs.
export default function SignIn() {
  return (
    <main>
      <h1>Sign in</h1>
      <form>
        <p>Email</p>
        <input type="email" />
        <p>Password</p>
        <input type="password" />
        <button type="submit">Sign in</button>
      </form>
    </main>
  );
}
