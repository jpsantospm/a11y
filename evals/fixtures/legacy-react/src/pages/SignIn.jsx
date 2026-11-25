// Seeded defect D1: input has only a placeholder, no label.
export default function SignIn() {
  return (
    <main>
      <h1>Sign in</h1>
      <form>
        <input type="email" placeholder="Email" />
        <input type="password" placeholder="Password" />
        <button type="submit">Sign in</button>
      </form>
    </main>
  );
}
