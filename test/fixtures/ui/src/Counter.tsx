import { useState } from 'react';

export function Counter({ step = 1 }: { step?: number }) {
  const [n, setN] = useState(0);
  return (
    <section aria-label="Counter">
      <p role="status">{n} in the basket</p>
      <button type="button" onClick={() => setN(n + step)}>
        Add one
      </button>
    </section>
  );
}
