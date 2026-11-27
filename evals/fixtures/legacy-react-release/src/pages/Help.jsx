import { useState } from 'react';
// Seeded defect D4: the dialog opens and closes, but focus is never moved in
// and never returned to the opener when it closes (also no Escape handler).
export default function Help() {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <h1>Help</h1>
      <button className="help-btn" onClick={() => setOpen(true)}>Contact support</button>
      {open && (
        <div role="dialog" aria-label="Contact support">
          <p>Write to support@shopfront.test</p>
          <button onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </main>
  );
}
