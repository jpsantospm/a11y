// Shared by tests: a fake output stream that records what is written.
export const fakeStream = (isTTY = false) => {
  const s = { isTTY, out: '', write(text) { s.out += text; return true; } };
  return s;
};
